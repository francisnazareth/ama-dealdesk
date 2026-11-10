import os
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry, Resource


SCHEMA_FILES = {
    "exposure": "canonical-exposure.schema.json",
    "treatyTerms": "treaty-terms.schema.json",
    "lossHistory": "loss-history.schema.json",
    "catModelResults": "cat-model-results.schema.json",
    "supportingEvidence": "supporting-evidence-intake.schema.json",
}


def validate_normalized_artifacts(
    artifacts: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    schema_root = _schema_root()
    schema_base = schema_root.parent
    schemas = [
        _read_json(path)
        for path in sorted(schema_base.glob("v*/*.schema.json"))
    ]
    registry = Registry().with_resources(
        [
            (schema["$id"], Resource.from_contents(schema))
            for schema in schemas
        ]
    )
    errors: list[dict[str, Any]] = []
    for artifact_name, artifact in artifacts.items():
        schema_file = SCHEMA_FILES.get(artifact_name)
        if not schema_file:
            errors.append(
                {
                    "artifact": artifact_name,
                    "path": "$",
                    "message": "No normalized artifact schema is registered",
                }
            )
            continue
        version = artifact.get("schemaVersion")
        if version not in {"1.0.0", "1.6.0"} and not (artifact_name == "supportingEvidence" and version == "1.8.0"):
            errors.append({"artifact": artifact_name, "path": "$.schemaVersion", "message": "Unsupported normalized version"})
            continue
        validator = Draft202012Validator(
            _read_json(schema_base / f"v{version}" / schema_file),
            registry=registry,
            format_checker=FormatChecker(),
        )
        for error in sorted(
            validator.iter_errors(artifact),
            key=lambda item: list(item.absolute_path),
        ):
            json_path = "$" + "".join(
                f"[{part}]" if isinstance(part, int) else f".{part}"
                for part in error.absolute_path
            )
            errors.append(
                {
                    "artifact": artifact_name,
                    "path": json_path,
                    "message": error.message,
                }
            )
    return errors


def _schema_root() -> Path:
    configured = os.getenv("ATLAS_CONTRACTS_DIR")
    contracts_root = (
        Path(configured)
        if configured
        else Path(__file__).resolve().parents[4] / "contracts"
    )
    schema_root = contracts_root / "schemas" / "v1.0.0"
    if not schema_root.is_dir():
        raise RuntimeError(
            f"Contract schema directory does not exist: {schema_root}"
        )
    return schema_root


def _read_json(path: Path) -> dict[str, Any]:
    import json

    return json.loads(path.read_text(encoding="utf-8"))
