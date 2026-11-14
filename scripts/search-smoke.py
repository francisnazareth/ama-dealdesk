import argparse
import json
import os
import re
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "submission-intake" / "src" / "submission_intake"))

from azure.identity import DefaultAzureCredential
from archive import validate_document
from chunker import Chunker
from document_intelligence import DocumentExtractor
from normalization import normalize_documents
from processor import _search_role
from search_service import SearchService
from settings import SearchSettings
from submission_brief import build_submission_brief


def main() -> None:
    from dotenv import load_dotenv

    load_dotenv(ROOT / "services" / "submission-intake" / "src" / "submission_intake" / ".env")
    parser = argparse.ArgumentParser(description="Verify the five-file Search sample offline, or against live Azure with --live.")
    parser.add_argument("--live", action="store_true", help="Embed and replace only this smoke submission in the configured Search index.")
    parser.add_argument("--submission-id", default="SUB-SEARCH-SMOKE")
    parser.add_argument("--directory", type=Path, default=ROOT / "sample-documents" / "nordmarsch-inputs")
    args = parser.parse_args()
    if not re.fullmatch(r"SUB-SEARCH-[A-Za-z0-9._-]{1,116}", args.submission_id):
        parser.error("Smoke submission IDs must start with SUB-SEARCH- to avoid replacing real submissions.")
    paths = sorted(path for path in args.directory.iterdir() if path.suffix.lower() in {".docx", ".xlsx"})
    if len(paths) != 5:
        parser.error("The smoke fixture requires exactly five Office files.")
    documents = [validate_document(path.name, path.read_bytes()) for path in paths]
    with DefaultAzureCredential() as credential:
        extractor = DocumentExtractor(os.environ.get("DOCUMENT_INTELLIGENCE_ENDPOINT"), credential)
        with ThreadPoolExecutor(max_workers=4) as readers:
            extractions = list(readers.map(extractor.extract, documents))
        normalized = normalize_documents(documents, submission_id=args.submission_id)
        started = time.perf_counter()
        brief = build_submission_brief(normalized, extractions, submission_id=args.submission_id)
        elapsed = time.perf_counter() - started
        assert elapsed < 1, f"Brief generation exceeded one second: {elapsed:.3f}"
        assert brief["totals"]["depositPremium"] == 14_520_000
        assert brief["totals"]["limit"] == 195_000_000
        assert len(brief["layers"]) == 4 and brief["layers"][3]["limit"] == 90_000_000
        oep = {point["returnPeriod"]: point["blended"] for point in brief["catModel"]["oep"]}
        assert oep[100] == 86_500_000 and oep[250] == 119_500_000
        chunker = Chunker()
        chunks = [
            chunk for extraction in extractions
            for chunk in chunker.chunk(
                extraction, submission_id=args.submission_id,
                doc_role=_search_role(str(extraction["file_name"])), umr=brief["umr"],
            )
        ] + chunker.chunk_email(
            submission_id=args.submission_id, subject="Weserstein Agri 2027 renewal",
            body="Please quote the attached renewal submission.", umr=brief["umr"],
        )
        counts = dict(Counter(chunk.doc_role for chunk in chunks))
        print(json.dumps({"mode": "live" if args.live else "offline", "chunkCounts": counts,
                          "briefDurationSeconds": round(elapsed, 4),
                          "briefTokens": chunker.count_tokens(brief["text"])}))
        if not args.live:
            return
        service = SearchService(SearchSettings.from_environment(), credential)
        try:
            service.index_submission(args.submission_id, chunks)
            expected_count = len(chunks)

            def count():
                return service.client.search(
                    search_text="*", filter=f"submissionId eq '{args.submission_id}'",
                    include_total_count=True, top=1,
                ).get_count()

            for _ in range(30):
                if count() == expected_count:
                    break
                time.sleep(2)
            assert count() == expected_count, "Live indexed count does not match the chunk count."
            checks = [
                ("what is the hours clause for flood", "slip", "168 consecutive hours for flood"),
                ("reinstatements", "slip", "One full reinstatement per layer at 100% additional premium"),
                ("sanctions clause", "slip", "CL-REG-001"),
                ("North Rhine-Westphalia exposure growth", "exposure_schedule", "+8.9%"),
            ]
            for query, role, expected in checks:
                result = service.SearchSubmission(args.submission_id, query)
                assert result and result[0]["docRole"] == role and expected in result[0]["content"], f"Top result failed for {query}"
                print(f"PASS search: {query}")
            assert not service.SearchSubmission(f"{args.submission_id}-OTHER", "hours clause")
            service.index_submission(args.submission_id, chunks)
            assert count() == expected_count, "Reprocessing duplicated chunks."
            print(f"PASS isolation and deterministic reprocessing: {expected_count} chunks")
        finally:
            service.close()


if __name__ == "__main__":
    main()
