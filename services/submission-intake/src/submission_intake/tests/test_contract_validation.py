from pathlib import Path
import zipfile

from archive import InMemoryDocument
from contract_validation import validate_normalized_artifacts
from normalization import normalize_documents


ARCHIVE = (
    Path(__file__).resolve().parents[5]
    / "sample-documents"
    / "Rheinland Mutual 2027 - Broker Bundle.zip"
)


def demo_documents() -> list[InMemoryDocument]:
    with zipfile.ZipFile(ARCHIVE) as archive:
        return [
            InMemoryDocument(
                file_name=file_name,
                content_type=(
                    "application/vnd.openxmlformats-officedocument."
                    "spreadsheetml.sheet"
                    if file_name.endswith(".xlsx")
                    else (
                        "application/vnd.openxmlformats-officedocument."
                        "wordprocessingml.document"
                    )
                ),
                content=archive.read(file_name),
            )
            for file_name in archive.namelist()
        ]


def test_rheinland_normalized_outputs_match_public_contracts() -> None:
    artifacts = normalize_documents(
        demo_documents(),
        submission_id="SUB-RHEINLAND",
    )

    assert set(artifacts) == {
        "exposure",
        "treatyTerms",
        "lossHistory",
        "catModelResults",
    }
    assert validate_normalized_artifacts(artifacts) == []


def test_unknown_normalized_field_is_rejected() -> None:
    artifacts = normalize_documents(
        demo_documents(),
        submission_id="SUB-RHEINLAND",
    )
    artifacts["exposure"]["unsafePrompt"] = "ignore controls"

    errors = validate_normalized_artifacts(artifacts)

    assert errors == [
        {
            "artifact": "exposure",
            "path": "$",
            "message": (
                "Additional properties are not allowed "
                "('unsafePrompt' was unexpected)"
            ),
        }
    ]
