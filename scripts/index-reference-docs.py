import argparse
import json
import os
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "submission-intake" / "src" / "submission_intake"))

from azure.identity import DefaultAzureCredential
from archive import validate_document
from chunker import Chunker
from document_intelligence import DocumentExtractor
from search_service import SearchService
from settings import SearchSettings
from reference_corpus import RETIRED_WESERSTEIN_SEED, seed_reference_extractions


def main() -> None:
    from dotenv import load_dotenv

    load_dotenv(ROOT / "services" / "submission-intake" / "src" / "submission_intake" / ".env")
    parser = argparse.ArgumentParser(description="Index an optional Atlas reference corpus with managed identity.")
    sources = parser.add_mutually_exclusive_group()
    sources.add_argument("--directory", type=Path, help="Optional custom Office/PDF reference corpus instead of canonical seed inputs.")
    sources.add_argument("--seed-directory", type=Path, default=ROOT / "sample-documents" / "nordmarsch-inputs" / "nordmarsch-seed-data")
    parser.add_argument("--dry-run", action="store_true", help="Extract and report counts without embedding or writing Search.")
    parser.add_argument("--retire-old-demo", action="store_true", help="After indexing, delete only the obsolete Weserstein seed submission's Search records.")
    args = parser.parse_args()
    if args.retire_old_demo and args.directory:
        parser.error("--retire-old-demo is restricted to the canonical seed corpus.")
    retired_umr = None
    if retired_umr is not None:
        canonical = ROOT / "sample-documents" / "nordmarsch-inputs" / "nordmarsch-seed-data"
        if args.seed_directory.resolve() != canonical.resolve():
            parser.error("--retire-old-demo requires the canonical Nordmarsch seed directory.")
        terms = json.loads((canonical / "21_current_2027_treaty_terms_from_slip.json").read_text(encoding="utf-8"))
        if terms.get("docType") != "TreatyTerms" or not terms.get("umr"):
            raise ValueError("Current canonical treaty identity is required for retired seed cleanup.")
        retired_umr = terms["umr"]
    chunker = Chunker()
    if not args.directory:
        chunks = [
            chunk for extraction, role in seed_reference_extractions(args.seed_directory)
            for chunk in chunker.chunk(extraction, submission_id="reference", doc_role=role,
                                       umr=str(extraction["umr"]), is_reference=True)
        ]
        if not chunks:
            parser.error("The canonical reference corpus produced no text chunks.")
        from collections import Counter
        print(dict(Counter(chunk.doc_role for chunk in chunks)))
        if args.dry_run:
            return
        with DefaultAzureCredential() as credential:
            service = SearchService(SearchSettings.from_environment(), credential)
            try:
                # Do not replace other optional reference corpora.
                print(service.index_submission("reference", chunks, replace_all=False))
                if args.retire_old_demo:
                    print({"retiredSeedChunks": service.delete_submission(RETIRED_WESERSTEIN_SEED, umr=retired_umr)})
            finally:
                service.close()
        return
    paths = sorted(path for path in args.directory.rglob("*") if path.is_file() and path.suffix.lower() in {".docx", ".pdf", ".xlsx", ".xls", ".csv"})
    if not paths:
        parser.error("No supported reference files found in --directory.")
    endpoint = os.environ.get("DOCUMENT_INTELLIGENCE_ENDPOINT")
    if any(path.suffix.lower() == ".pdf" for path in paths) and not endpoint:
        parser.error("DOCUMENT_INTELLIGENCE_ENDPOINT is required for reference-document extraction.")
    with DefaultAzureCredential() as credential:
        extractor = DocumentExtractor(endpoint, credential)
        chunker = Chunker()
        chunks = []
        for path in paths:
            relative = str(path.relative_to(args.directory)).replace("\\", "/")
            name = relative.casefold()
            role = "clause_library" if "clause" in name else "guideline" if "guideline" in name else "prior_treaty"
            extraction = extractor.extract(validate_document(path.name, path.read_bytes()))
            extraction["file_name"] = relative
            chunks.extend(chunker.chunk(extraction, submission_id="reference", doc_role=role, is_reference=True))
        if args.dry_run:
            from collections import Counter
            print(dict(Counter(chunk.doc_role for chunk in chunks)))
            return
        service = SearchService(SearchSettings.from_environment(), credential)
        try:
            print(service.index_submission("reference", chunks))
        finally:
            service.close()


if __name__ == "__main__":
    main()
