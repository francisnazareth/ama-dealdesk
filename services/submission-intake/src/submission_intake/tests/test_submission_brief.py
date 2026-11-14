import copy
import json
from pathlib import Path
from time import perf_counter
from unittest.mock import Mock

import pytest
import tiktoken

from archive import validate_document
from document_intelligence import DocumentExtractor
from normalization import normalize_documents
from submission_brief import build_submission_brief


@pytest.fixture(scope="module")
def real_submission():
    folder = Path(__file__).resolve().parents[5] / "sample-documents" / "nordmarsch-inputs"
    documents = [
        validate_document(path.name, path.read_bytes())
        for path in sorted(folder.iterdir())
        if path.suffix in {".docx", ".xlsx"}
    ]
    assert len(documents) == 5
    extractor = DocumentExtractor.__new__(DocumentExtractor)
    extractor._client = Mock()
    extractions = [extractor.extract(document) for document in documents]
    extractor._client.assert_not_called()
    assert not extractor._client.mock_calls
    normalized = normalize_documents(documents, submission_id="REAL-NMA", as_of_date="2026-11-10")
    return normalized, extractions


def test_real_slip_layers_and_expiring_comparison(real_submission):
    brief = build_submission_brief(*real_submission, submission_id="REAL-NMA")
    assert brief["umr"] == "B9999MRB2701401"
    assert len(brief["layers"]) == 4
    top = brief["layers"][3]
    assert (top["limit"], top["attachment"]) == (90_000_000, 120_000_000)
    assert (top["expiringLimit"], top["expiringAttachment"]) == (70_000_000, 120_000_000)
    assert top["expiringPremium"] == 2_030_000
    assert [r["expiringPremium"] for r in brief["layers"]] == [4_800_000, 4_200_000, 3_900_000, 2_030_000]
    assert brief["totals"]["depositPremium"] == 14_520_000
    assert brief["totals"]["expiringPremium"] == 14_930_000
    assert brief["totals"]["limit"] == 195_000_000
    assert brief["totals"]["expiringLimit"] == 175_000_000
    assert brief["totals"]["gnpi"] == 320_000_000
    assert brief["totals"]["priorGnpi"] == 296_000_000
    assert brief["terms"]["brokerage"] == 0.1
    assert "168 consecutive hours for flood" in brief["terms"]["hoursClauses"]
    assert "pro rata as to amount" in top["reinstatements"]
    assert brief["parties"]["broker"]["name"] == "Wharfside Re Brokers Ltd"
    assert "Weserstein Versicherung AG" in brief["parties"]["cedent"]
    assert brief["dates"] == {
        "submission": "2026-12-07", "quoteDeadline": "2026-12-11", "firmOrderDeadline": "2026-12-18",
        "inception": "2027-01-01", "expiry": "2027-12-31", "exposureAsAt": "2026-09-30",
        "lossValuation": "2025-12-31",
    }


def test_real_workbooks_precision_concentrations_and_triangle_gaps(real_submission):
    brief = build_submission_brief(*real_submission, submission_id="REAL-NMA")
    curves = {point["returnPeriod"]: point for point in brief["catModel"]["oep"]}
    assert curves[100]["blended"] == 86_500_000
    assert curves[250]["blended"] == 119_500_000
    exposure = brief["exposure"]
    assert exposure["tiv"] == 65_200_000_000
    assert exposure["priorTiv"] == 61_500_000_000
    assert exposure["byState"][0]["name"] == "Lower Saxony"
    nrw = next(r for r in exposure["byState"] if r["name"] == "North Rhine-Westphalia")
    assert nrw["tivChangePct"] == 8.9
    assert exposure["largestAccount"]["tivTotal"] == 6_080_000_000
    assert exposure["largestAccount"]["ungeocodedLocations"] == 38
    site = exposure["largestSite"]
    assert site["siteId"] == "NMA-001"
    assert (site["pdTiv"], site["biTiv"], site["tivTotal"]) == (560_000_000, 180_000_000, 740_000_000)
    assert "North Rhine-Westphalia" in site["location"]
    assert site["sourceRefs"][0]["locator"] == "sheet Key Account - Nordmarsch, row 16"
    assert brief["lossHistory"]["missingYears"] == [2020]
    for basis in ("incurred", "paid"):
        rows = {r["accidentYear"]: r for r in brief["lossHistory"]["triangles"][basis]["rows"]}
        assert rows[2020]["latest"] is None
        assert rows[2020]["missingDevelopmentMonths"] == [12, 24, 36, 48, 60, 72]
        assert rows[2025]["latestDevelopmentMonths"] == 12
        assert rows[2025]["missingDevelopmentMonths"] == []
        assert rows[2025]["futureDevelopmentMonths"] == [24, 36, 48, 60, 72, 84, 96, 108, 120]
        assert rows[2016]["projectedUltimate"] == 31_000_000
        assert rows[2016]["ibnr"] == 0  # Explicit, observed zero, not a missing-value fallback.
    incurred = brief["lossHistory"]["triangles"]["incurred"]["rows"]
    assert next(r for r in incurred if r["accidentYear"] == 2021)["latest"] == 112_000_000
    assert any(g["code"] == "ungeocoded_sites" and "38" in g["message"] for g in brief["dataGaps"])
    assert any(g["code"] == "missing_loss_year" and "2020" in g["message"] for g in brief["dataGaps"])
    assert any(g["code"] == "survey_subjectivities" for g in brief["dataGaps"])


def test_real_summary_is_deterministic_json_safe_and_fast(real_submission):
    before = copy.deepcopy(real_submission)
    started = perf_counter()
    first = build_submission_brief(*real_submission, submission_id="REAL-NMA")
    elapsed = perf_counter() - started
    second = build_submission_brief(*real_submission, submission_id="REAL-NMA")
    assert elapsed < 1
    assert first == second
    assert real_submission == before
    json.dumps(first, allow_nan=False)
    text = first["text"]
    for fact in ("EUR 14.52m", "EUR 14.93m", "EUR 195.00m", "EUR 175.00m",
                 "EUR 86.50m", "EUR 119.50m", "+8.9%", "2020", "38 sites not geocoded",
                 "Layer 4: 90.00 xs 120.00", "Expiring: 70.00 xs 120.00",
                 "Wharfside Re Brokers Ltd", "Weserstein Versicherung AG",
                 "2026-12-07", "2026-12-11", "2026-12-18", "2027-01-01", "2027-12-31"):
        assert fact in text
    assert len(tiktoken.get_encoding("cl100k_base").encode(text)) <= 2_000
    expected_refs = [(x["file_name"], b.get("locator")) for x in real_submission[1] for b in x["blocks"]]
    assert [(r["fileName"], r["locator"]) for r in first["sourceRefs"]] == expected_refs


def test_empty_generic_submission_has_unknowns_not_seeded_defaults():
    brief = build_submission_brief({}, [], submission_id="GENERIC")
    assert brief["umr"] is None
    assert brief["currency"] is None
    assert all(value is None for value in brief["dates"].values())
    assert all(value is None for value in brief["totals"].values())
    assert brief["exposure"]["tiv"] is None
    assert brief["exposure"]["locationCount"] is None
    assert brief["layers"] == []
    assert brief["catModel"]["oep"] == []
    assert brief["lossHistory"]["triangles"] == {}
    assert brief["terms"]["brokerage"] is None
    assert brief["dataGaps"]
    assert "B9999" not in brief["text"]
    assert "EUR" not in brief["text"]
    assert "not supplied" in brief["text"]


def test_partial_layers_do_not_assume_expiring_limits_or_invent_totals():
    normalized = {"treatyTerms": {"currency": "GBP", "layers": [
        {"name": "Layer 1", "limit": 10_000_000, "attachment": 5_000_000, "expiringRateOnLine": 0.1},
        {"name": "Layer 2", "limit": None, "attachment": 15_000_000, "depositPremium": 0},
    ]}}
    brief = build_submission_brief(normalized, [], submission_id="GENERIC")
    assert brief["layers"][0]["expiringLimit"] is None
    assert brief["layers"][0]["expiringPremium"] is None
    assert brief["layers"][0]["depositPremium"] is None
    assert brief["layers"][1]["depositPremium"] == 0
    assert brief["totals"]["limit"] is None
    assert brief["totals"]["depositPremium"] is None
    assert brief["totals"]["expiringPremium"] is None
    assert any(g["field"] == "layers.0.expiringLimit" for g in brief["dataGaps"])


def test_actual_prior_year_reference_overrides_comparison_basis():
    normalized = {"treatyTerms": {"layers": [
        {"name": "Layer 1", "limit": 10_000_000, "attachment": 5_000_000, "depositPremium": 600_000},
    ]}}
    metadata = {"priorYearReference": {"treatyTerms": {"depositPremium": 700_000, "layers": [
        {"name": "Layer 1", "limit": 8_000_000, "attachment": 4_000_000, "rateOnLine": 0.0875,
         "sourceRefs": [{"fileName": "actual-prior-slip.docx", "locator": "table 2"}]},
    ]}}}
    brief = build_submission_brief(normalized, [], submission_id="GENERIC", metadata=metadata)
    assert brief["totals"]["expiringLimit"] == 8_000_000
    assert brief["totals"]["expiringPremium"] == 700_000
    assert brief["layers"][0]["expiringAttachment"] == 4_000_000
    assert brief["layers"][0]["sourceRefs"][0]["fileName"] == "actual-prior-slip.docx"


def test_interior_development_gaps_are_distinct_from_future_and_zero():
    normalized = {"lossHistory": {"valuationDate": "2023-12-31", "triangles": {"incurred": {
        "accidentYears": [2021, 2023], "developmentAges": [12, 24, 36, 48],
        "values": [[0, None, 50_000, None], [None, None, None, None]],
    }}}}
    brief = build_submission_brief(normalized, [], submission_id="GENERIC")
    first, second = brief["lossHistory"]["triangles"]["incurred"]["rows"]
    assert first["development"][0]["value"] == 0
    assert first["latest"] == 50_000
    assert first["missingDevelopmentMonths"] == [24]
    assert first["futureDevelopmentMonths"] == [48]
    assert second["latest"] is None
    assert second["missingDevelopmentMonths"] == [12]
    assert brief["lossHistory"]["missingYears"] == [2023]
