import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(
    0, str(ROOT / "services" / "submission-intake" / "src" / "submission_intake")
)

from archive import validate_document  # noqa: E402
from supporting_evidence import normalize_supporting_evidence  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Parse readable supporting documents without accessing Cosmos."
    )
    parser.add_argument("--source", type=Path, action="append", required=True)
    parser.add_argument(
        "--as-of-date",
        default=datetime.now(timezone.utc).date().isoformat(),
    )
    arguments = parser.parse_args()
    documents = [
        validate_document(path.name, path.read_bytes())
        for folder in arguments.source
        for path in sorted(folder.iterdir())
        if path.is_file() and path.suffix.lower() in {".csv", ".docx", ".xlsx"}
    ]
    evidence = normalize_supporting_evidence(
        documents,
        submission_id="supporting-evidence-import",
        as_of_date=arguments.as_of_date,
    )
    if evidence is None:
        raise ValueError("No supporting evidence was recognized in the source folder.")
    print(json.dumps(evidence, ensure_ascii=False, allow_nan=False))


if __name__ == "__main__":
    main()
