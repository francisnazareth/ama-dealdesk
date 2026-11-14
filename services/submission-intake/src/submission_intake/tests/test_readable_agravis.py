import io
from pathlib import Path
import zipfile
import json
import importlib

import pytest
from pydantic import ValidationError

from archive import expand_zip_archive, validate_document
from contract_validation import validate_normalized_artifacts
from normalization import normalize_documents
from supporting_evidence import normalize_supporting_evidence
from readable_primaries import enrich_terms


ROOT = Path(__file__).resolve().parents[5]
SOURCES = ROOT / "sample-documents" / "agravis"


@pytest.mark.parametrize(("wording", "expiry"), [
    ("12 months at 1 April 2027, both days inclusive", "2028-03-31"),
    ("1 April 2027 to 30 September 2027", "2027-09-30"),
])
def test_treaty_period_uses_the_slip_dates_instead_of_january(wording, expiry):
    result = {"period": {"basis": "losses_occurring"}}
    enrich_terms(result, ["Period", wording])
    assert result["period"] == {"basis": "losses_occurring", "start": "2027-04-01", "end": expiry}


def test_treaty_period_without_dates_fails_explicitly():
    with pytest.raises(ValueError, match="must include an inception date"):
        enrich_terms({"period": {}}, ["Period", "Dates to be agreed"])


def documents(*, supporting=False):
    return [
        validate_document(path.name, path.read_bytes())
        for path in SOURCES.iterdir()
        if path.suffix in {".xlsx", ".docx", ".csv"}
        and (supporting or "Survey" not in path.name and path.suffix != ".csv")
    ]


def test_original_four_file_zip_needs_no_support_or_review_prerequisite():
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as bundle:
        for document in documents():
            bundle.writestr(document.file_name, document.content)
    extracted = expand_zip_archive(
        archive.getvalue(), max_compressed_bytes=50_000_000,
        max_expanded_bytes=200_000_000, max_files=10,
    )
    normalized = normalize_documents(extracted, submission_id="LIVE-AGR")
    assert set(normalized) == {"treatyTerms", "exposure", "lossHistory", "catModelResults"}
    assert validate_normalized_artifacts(normalized) == []
    assert normalized["exposure"]["totals"]["tivTotal"] == 65_200_000_000
    assert normalized["exposure"]["gnpi"]["total"] == 320_000_000
    assert normalized["treatyTerms"]["gnpiEstimate"] == 320_000_000
    assert normalized["treatyTerms"]["depositPremium"] == 14_520_000
    assert normalized["lossHistory"]["missingYears"] == [2020]
    assert normalized["lossHistory"]["eventThreshold"] == 10_000_000
    assert normalized["lossHistory"]["indexBasisYear"] == 2027
    assert normalized["catModelResults"]["runs"][1]["businessInterruptionModelled"] is False
    assert len(normalized["catModelResults"]["aalByPeril"]) == 6
    assert sum(row["blended"] for row in normalized["catModelResults"]["aalByPeril"]) == 11_500_000
    assert normalized["exposure"]["keyAccounts"][0]["topSites"][0]["floodZone"] == "ZUERS 3"
    site = normalized["exposure"]["keyAccounts"][0]["topSites"][0]
    assert site["pdTiv"] == 560_000_000
    assert site["biTiv"] == 180_000_000
    assert normalized["catModelResults"]["runs"][1]["tivDropped"] == 820_000_000
    assert normalized["catModelResults"]["runs"][1]["biTivExcluded"] == 1_450_000_000


def test_optional_evidence_preserves_facts_and_deduplicates_content():
    normalized = normalize_documents(
        documents(supporting=True), submission_id="LIVE-AGR", as_of_date="2026-11-09",
    )
    assert validate_normalized_artifacts(normalized) == []
    evidence = normalized["supportingEvidence"]
    assert evidence["umr"] == "B9999MRB2701301"
    assert len(evidence["sourceFiles"]) == 4
    assert not any("Broker" in row["fileName"] for row in evidence["sourceFiles"])
    assert len(evidence["siteGeocodes"]) == 40
    site = next(row for row in evidence["siteGeocodes"] if row["site_id"] == "AGX-001")
    assert site["pd_tiv_eur_m"] == 560
    assert site["bi_tiv_eur_m"] == 180
    assert len(evidence["hailResistance"]) == 48
    assert len(evidence["lossConfirmation"]["events"]) == 4
    assert len(evidence["lossConfirmation"]["development"]) == 6
    assert evidence["lossConfirmation"]["events"][0]["gross_incurred_2027_indexed_eur_m"] == 17.43
    codes = [row["code"] for row in evidence["issues"]]
    assert codes.count("unknown_hail_class") == 4
    assert "future_dated_survey" in codes and "flood_zone_conflict" in codes
    assert evidence["riskSurveys"][0]["reviewStatus"] == "pending_review"
    assert len(evidence["riskSurveys"][0]["recommendations"]) == 5
    assert normalize_supporting_evidence(
        documents(), submission_id="LIVE-AGR", as_of_date="2026-11-09",
    ) is None


def test_import_helper_accepts_slip_plus_four_supports():
    selected = [row for row in documents(supporting=True)
                if "Broker" in row.file_name or "Survey" in row.file_name
                or row.file_name.endswith(".csv") and "(1)" not in row.file_name]
    assert len(selected) == 5
    evidence = normalize_supporting_evidence(
        selected, submission_id="agravis-evidence-import", as_of_date="2026-11-09",
    )
    assert validate_normalized_artifacts({"supportingEvidence": evidence}) == []
    assert len(evidence["sourceFiles"]) == 4


def test_generated_v16_models_validate_real_artifacts_and_reject_nested_extras(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "contracts" / "generated"))
    normalized = normalize_documents(
        documents(supporting=True), submission_id="LIVE-AGR", as_of_date="2026-11-09",
    )
    for key, module, title in (
        ("exposure", "canonical_exposure", "CanonicalExposure"),
        ("treatyTerms", "treaty_terms", "TreatyTerms"),
        ("lossHistory", "loss_history", "LossHistory"),
        ("catModelResults", "cat_model_results", "CatModelResults"),
        ("supportingEvidence", "supporting_evidence_intake", "NormalizedSupportingEvidence"),
    ):
        model = getattr(importlib.import_module(f"python.v1_6_0.{module}"), title)
        model.model_validate_json(json.dumps(normalized[key]))
    model = importlib.import_module("python.v1_6_0.supporting_evidence_intake").NormalizedSupportingEvidence
    normalized["supportingEvidence"]["siteGeocodes"][0]["unapproved"] = True
    with pytest.raises(ValidationError):
        model.model_validate_json(json.dumps(normalized["supportingEvidence"]))


def test_optional_evidence_summary_and_reference_remain_nonblocking():
    from contracts import NormalizedArtifactReference
    from processor import _artifact_summary

    evidence = normalize_supporting_evidence(
        documents(supporting=True), submission_id="LIVE-AGR", as_of_date="2026-11-09",
    )
    reference = NormalizedArtifactReference(
        artifactId="evidence-proof", schemaName=evidence["schemaName"],
        schemaVersion=evidence["schemaVersion"], uri="https://storage.example/evidence.json",
        sha256="a" * 64,
    )
    assert reference.schemaVersion == "1.6.0"
    summary = _artifact_summary(evidence)
    assert summary["reviewStatus"] == "pending_review"
    assert len(summary["issues"]) >= 8
    assert all(not row["blocking"] for row in summary["issues"])
