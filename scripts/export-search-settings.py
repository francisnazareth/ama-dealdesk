"""Export only non-secret Search settings from Azure CLI JSON to GitHub Actions."""

import json
import os
from pathlib import Path
import sys

sys.path.insert(
    0,
    str(Path(__file__).resolve().parents[1] / "services" / "submission-intake" / "src" / "submission_intake"),
)

from settings import SearchSettings


def validated_settings(records: object) -> dict[str, str]:
    allowed = {
        "AZURE_SEARCH_ENDPOINT", "AZURE_SEARCH_INDEX", "AZURE_OPENAI_ENDPOINT",
        "AZURE_OPENAI_EMBEDDING_DEPLOYMENT", "EMBEDDING_DIMENSIONS",
    }
    if not isinstance(records, list):
        raise RuntimeError("Expected the filtered Azure App Service settings array.")
    values: dict[str, str] = {}
    for record in records:
        if not isinstance(record, dict) or record.get("name") not in allowed:
            raise RuntimeError("Refusing to export an unapproved App Service setting.")
        name = record["name"]
        value = record.get("value")
        if not isinstance(value, str) or "\r" in value or "\n" in value or name in values:
            raise RuntimeError(f"Invalid or duplicate {name} setting.")
        values[name] = value
    settings = SearchSettings.from_environment(values)
    return {
        "AZURE_SEARCH_ENDPOINT": settings.endpoint,
        "AZURE_SEARCH_INDEX": settings.index_name,
        "AZURE_OPENAI_ENDPOINT": settings.openai_endpoint,
        "AZURE_OPENAI_EMBEDDING_DEPLOYMENT": settings.embedding_deployment,
        "EMBEDDING_DIMENSIONS": str(settings.embedding_dimensions),
    }


def main() -> None:
    settings = validated_settings(json.load(sys.stdin))
    output = os.environ.get("GITHUB_ENV")
    if not output:
        raise RuntimeError("GITHUB_ENV must be set to export validated worker settings.")
    with Path(output).open("a", encoding="utf-8") as stream:
        for name, value in settings.items():
            stream.write(f"{name}={value}\n")
    print("Validated five non-secret Search/OpenAI settings for the intake worker.")


if __name__ == "__main__":
    main()
