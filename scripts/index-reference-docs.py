import argparse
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


def main() -> None:
    from dotenv import load_dotenv

    load_dotenv(ROOT / "services" / "submission-intake" / "src" / "submission_intake" / ".env")
    parser = argparse.ArgumentParser(description="Index an optional Atlas reference corpus with managed identity.")
    parser.add_argument("--directory", type=Path, default=ROOT / "samples" / "reference")
    parser.add_argument("--dry-run", action="store_true", help="Extract and report counts without embedding or writing Search.")
    args = parser.parse_args()
    paths = sorted(path for path in args.directory.rglob("*") if path.is_file() and path.suffix.lower() in {".docx", ".pdf", ".xlsx", ".xls", ".csv"})
    if not paths:
        parser.error("No supported reference files found. Supply --directory or populate samples/reference.")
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
