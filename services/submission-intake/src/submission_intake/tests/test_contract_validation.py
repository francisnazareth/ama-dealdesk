from pathlib import Path
from archive import InMemoryDocument, validate_document
from contract_validation import validate_normalized_artifacts
from normalization import normalize_documents


SOURCES = (
    Path(__file__).resolve().parents[5]
    / "sample-documents"
    / "nordmarsch-inputs"
)


def demo_documents() -> list[InMemoryDocument]:
    return [
        validate_document(path.name, path.read_bytes())
        for path in sorted(SOURCES.iterdir())
        if path.suffix in {".docx", ".xlsx"} and "Risk Survey" not in path.name
    ]


def test_nordmarsch_normalized_outputs_match_public_contracts() -> None:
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
