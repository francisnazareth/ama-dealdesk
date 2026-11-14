import importlib
import json
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import pytest
from pydantic import ValidationError

from archive import validate_document
from contract_validation import validate_normalized_artifacts
from normalization import normalize_documents
from supporting_evidence import normalize_supporting_evidence


ROOT = Path(__file__).resolve().parents[5]


def sources():
    return [
        validate_document(path.name, path.read_bytes())
        for folder in ("nordmarsch-inputs", "nordmarsch-broker-follow-up")
        for path in (ROOT / "sample-documents" / folder).iterdir()
        if path.suffix in {".docx", ".xlsx", ".csv"}
    ]


def test_real_primaries_and_followups_are_valid_and_keep_original_facts():
    normalized = normalize_documents(sources(), submission_id="LIVE-NMA", as_of_date="2026-11-10")
    assert validate_normalized_artifacts(normalized) == []
    assert normalized["treatyTerms"]["umr"] == "B9999MRB2701401"
    assert normalized["treatyTerms"]["broker"] == {
        "name": "Wharfside Re Brokers Ltd",
        "city": "London",
    }
    assert normalized["exposure"]["totals"]["tivTotal"] == 65_200_000_000
    account = normalized["exposure"]["keyAccounts"][0]
    assert account["accountId"] == "KA-NORDMARSCH"
    assert account["tivTotal"] == 6_080_000_000
    assert len(account["topSites"]) == 12
    assert account["topSites"][0]["floodZone"] == "ZUERS 3"
    evidence = normalized["supportingEvidence"]
    assert evidence["schemaVersion"] == "1.8.0"
    assert evidence["umr"] == "B9999MRB2701401"
    assert len(evidence["sourceFiles"]) == 4
    assert evidence["siteGeocodes"][0]["flood_zone_zuers"] == "ZUERS 4"
    sabine = evidence["lossConfirmation"]["events"][0]
    assert sabine["key_account_id"] == "KA-NORDMARSCH"
    assert sabine["of_which_key_account_indexed_eur_m"] == 1.9
    assert sabine["gross_incurred_2027_indexed_eur_m"] == 17.43
    assert "flood_zone_conflict" in {row["code"] for row in evidence["issues"]}
    assert evidence["riskSurveys"][0]["siteId"] == "NMA-007"


def test_broker_bundle_from_current_primaries_matches_seed_identity():
    folder = ROOT / "sample-documents" / "nordmarsch-inputs"
    primaries = {
        path.name: path.read_bytes()
        for path in folder.iterdir()
        if path.suffix in {".docx", ".xlsx"} and "Risk Survey" not in path.name
    }
    archive = BytesIO()
    with ZipFile(archive, "w") as bundle:
        for name, content in primaries.items():
            bundle.writestr(name, content)
    archive.seek(0)
    with ZipFile(archive) as bundle:
        assert len(bundle.namelist()) == 4
        assert set(bundle.namelist()) == set(primaries)
        assert all(bundle.read(name) == content for name, content in primaries.items())
        normalized = normalize_documents(
            [validate_document(name, bundle.read(name)) for name in bundle.namelist()],
            submission_id="LIVE-NMA-BROKER",
            as_of_date="2026-11-10",
        )
    assert validate_normalized_artifacts(normalized) == []
    for filename in (
        "10_prior_2026_bound_treaty_terms.json",
        "21_current_2027_treaty_terms_from_slip.json",
    ):
        seed = json.loads((folder / "nordmarsch-seed-data" / filename).read_text())
        assert seed["broker"] == normalized["treatyTerms"]["broker"] == {
            "name": "Wharfside Re Brokers Ltd",
            "city": "London",
        }


def test_generated_evidence_model_accepts_both_versions_and_rejects_mixed_account_columns(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "contracts" / "generated"))
    model = importlib.import_module("python.v1_8_0.supporting_evidence_intake").NormalizedSupportingEvidence
    evidence = normalize_supporting_evidence(sources(), submission_id="LIVE-NMA", as_of_date="2026-11-10")
    model.model_validate_json(json.dumps(evidence))
    event = evidence["lossConfirmation"]["events"][0]
    event["of_which_agravis_indexed_eur_m"] = 1.9
    with pytest.raises(ValidationError):
        model.model_validate_json(json.dumps(evidence))
    assert validate_normalized_artifacts({"supportingEvidence": evidence})
    legacy_sources = [
        validate_document(path.name, path.read_bytes())
        for path in (ROOT / "sample-documents" / "agravis").iterdir()
        if path.suffix in {".docx", ".csv"}
    ]
    legacy = normalize_supporting_evidence(legacy_sources, submission_id="LIVE-AGR", as_of_date="2026-11-10")
    model.model_validate_json(json.dumps(legacy))
