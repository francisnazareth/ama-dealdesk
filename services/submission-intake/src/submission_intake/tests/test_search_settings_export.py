import io
from pathlib import Path
import runpy
from unittest.mock import patch

import pytest


SCRIPT = Path(__file__).resolve().parents[5] / "scripts" / "export-search-settings.py"
EXPORTER = runpy.run_path(str(SCRIPT))


def records() -> list[dict[str, str]]:
    return [
        {"name": "AZURE_SEARCH_ENDPOINT", "value": "https://atlas.search.windows.net"},
        {"name": "AZURE_OPENAI_ENDPOINT", "value": "https://atlas.openai.azure.com/openai/v1"},
        {"name": "AZURE_OPENAI_EMBEDDING_DEPLOYMENT", "value": "text-embedding-3-small"},
    ]


def test_exports_defaults_and_normalizes_v1_without_environment_fallback() -> None:
    result = EXPORTER["validated_settings"](records())
    assert result["AZURE_OPENAI_ENDPOINT"] == "https://atlas.openai.azure.com"
    assert result["AZURE_SEARCH_INDEX"] == "atlas-submissions"
    assert result["EMBEDDING_DIMENSIONS"] == "1536"
    with pytest.raises(RuntimeError, match="AZURE_SEARCH_ENDPOINT"):
        EXPORTER["validated_settings"](records()[1:])


@pytest.mark.parametrize("extra", [
    {"name": "ATLAS_INTAKE_KEY", "value": "test-only-not-a-secret"},
    {"name": "AZURE_SEARCH_ENDPOINT", "value": "https://duplicate.search.windows.net"},
    {"name": "EMBEDDING_DIMENSIONS", "value": "1536\nUNAPPROVED=bad"},
])
def test_rejects_unapproved_duplicate_or_newline_settings(extra: dict[str, str]) -> None:
    with pytest.raises(RuntimeError):
        EXPORTER["validated_settings"]([*records(), extra])


def test_cli_appends_only_validated_public_settings(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import json

    destination = tmp_path / "github-env"
    destination.write_text("EXISTING=value\n", encoding="utf-8")
    monkeypatch.setenv("GITHUB_ENV", str(destination))
    with patch("sys.stdin", io.StringIO(json.dumps(records()))):
        EXPORTER["main"]()
    result = destination.read_text(encoding="utf-8")
    assert result.startswith("EXISTING=value\n")
    assert "AZURE_OPENAI_ENDPOINT=https://atlas.openai.azure.com\n" in result
    assert len(result.splitlines()) == 6
