from __future__ import annotations

import json
import re
from copy import deepcopy
from pathlib import Path
from typing import Any

import pytest

from exposure_reconstruction.repository import (
    CosmosTreatyDataRepository,
    JsonFileTreatyDataRepository,
)
from technical_pricing import (
    HandoffNotReadyError,
    PricingPreconditionError,
    TechnicalPricingEngine,
    build_narrative,
    build_terms_drafting_request,
    validate_preconditions,
)
from technical_pricing.core import calculate_price

ROOT = Path(__file__).resolve().parents[5]
EXPOSURE_SEED = ROOT / "exposure-reconstruction-data-seed"
PRICING_SEED = ROOT / "technical-pricing-seed"
REQUEST_ID = "tpr-TR-2027-RMV-001-v1"


def test_agravis_pricing_preserves_bi_adjustments_and_minimum_rol():
    directory = ROOT / "sample-documents" / "agravis" / "agravis-seed-data"
    def read(name):
        return json.loads((directory / name).read_text(encoding="utf-8"))
    request = read("50_technical_pricing_request.json")
    assumptions = read("51_pricing_assumptions.json")
    model = read("22_current_2027_cat_model_results_from_intake.json")
    terms = read("21_current_2027_treaty_terms_from_slip.json")
    loss = read("23_current_2027_loss_history_from_intake.json")
    validate_preconditions(request, assumptions, model)
    actual = calculate_price(request, terms, model, loss, assumptions)
    assert all(row["technicalRateOnLine"] >= .015 for row in actual["layers"])
    remote = actual["layers"][-1]
    assert remote["technicalRateOnLine"] == .015
    assert remote["technicalPremium"] == round(remote["limit"] * .015)
    assert next(event for event in actual["events"] if event["imputed"])["event"] == "Storm Sabine"
    bi = next(item for item in actual["adjustmentFactors"] if item["id"] == "ADJ-BI-B")
    assert bi["factor"] == round((64380000000 + 1450000000) / 64380000000, 4)
    missing_approval = deepcopy(request)
    missing_approval["adjustmentsFromExposureReconstruction"].pop("vendorBBiGrossUp")
    with pytest.raises(PricingPreconditionError, match="explicitly approved BI adjustment"):
        validate_preconditions(missing_approval, assumptions, model)
    before_bi = calculate_price(missing_approval, terms, model, loss, assumptions)
    assert actual["layers"][0]["exposure"]["elVendorB"] == pytest.approx(
        before_bi["layers"][0]["exposure"]["elVendorB"] * (1 + 1450000000 / 64380000000),
        abs=1,
    )


def test_peril_label_case_does_not_change_agravis_pricing():
    directory = ROOT / "sample-documents" / "agravis" / "agravis-seed-data"
    def read(name):
        return json.loads((directory / name).read_text(encoding="utf-8"))
    request = read("50_technical_pricing_request.json")
    request["adjustmentsFromExposureReconstruction"]["vendorBFloodReplacement"]["apply"] = True
    assumptions = read("51_pricing_assumptions.json")
    model = read("22_current_2027_cat_model_results_from_intake.json")
    terms = read("21_current_2027_treaty_terms_from_slip.json")
    loss = read("23_current_2027_loss_history_from_intake.json")
    expected = calculate_price(request, terms, model, loss, assumptions)
    for row in model["aalByPeril"]:
        row["peril"] = " River and flash flood " if row["peril"] == "flood" else f" {row['peril'].title()} "
    for run in model["runs"]:
        run["perilsModelled"] = [
            "river and flash flood" if peril == "flood" else peril.title()
            for peril in run["perilsModelled"]
        ]
    validate_preconditions(request, assumptions, model)
    actual = calculate_price(request, terms, model, loss, assumptions)
    assert actual == expected
    assert next(row for row in actual["adjustmentFactors"] if row["id"] == "ADJ-FLOOD-B")["factor"] == 1


def test_confirmed_exposure_weights_and_finding_loadings_reach_pricing():
    directory = ROOT / "sample-documents" / "agravis" / "agravis-seed-data"
    def read(name):
        return json.loads((directory / name).read_text(encoding="utf-8"))
    request = read("50_technical_pricing_request.json")
    assumptions = read("51_pricing_assumptions.json")
    model = read("22_current_2027_cat_model_results_from_intake.json")
    terms = read("21_current_2027_treaty_terms_from_slip.json")
    loss = read("23_current_2027_loss_history_from_intake.json")
    baseline = calculate_price(request, terms, model, loss, assumptions)
    request["exposureBasis"] = {
        "baseline": "BOUND_RECORDS", "baselineTiv": request["exposureSummary"]["tivPriorBound"],
        "modelWeights": {"modelA": 75, "modelB": 25},
        "loadings": [{"findingId": "growth", "percentage": 3}, {"findingId": "other", "percentage": None}],
    }
    for resolution in request["escalationResolutions"]:
        if resolution["rule"] == "model_version_change":
            resolution["underwriterAction"] = "NOTED"
    validate_preconditions(request, assumptions, model)
    legacy = {key: value for key, value in request.items() if key != "exposureBasis"}
    with pytest.raises(PricingPreconditionError, match="Model versions"):
        validate_preconditions(legacy, assumptions, model)
    actual = calculate_price(request, terms, model, loss, assumptions)
    for before, after in zip(baseline["layers"], actual["layers"], strict=True):
        assert after["calculation"]["blendWeightVendorA"] == .75
        expected_load = before["exposure"]["dataQualityLoadPct"] + .03
        assert after["exposure"]["dataQualityLoadPct"] == pytest.approx(expected_load)
        expected_loss = (.75 * after["exposure"]["elVendorA"] + .25 * after["exposure"]["elVendorB"]) * (1 + expected_load)
        assert after["exposure"]["elBlendedAdjusted"] == pytest.approx(expected_loss, abs=1)
    sensitivity = calculate_price(request, terms, model, loss, assumptions, {"exposure.blendWeightVendorA": 1})
    assert sensitivity["layers"][0]["calculation"]["blendWeightVendorA"] == 1
    request["exposureBasis"]["modelWeights"]["modelB"] = 50
    with pytest.raises(ValueError, match="sum to 100"):
        calculate_price(request, terms, model, loss, assumptions)


@pytest.mark.parametrize("failure", ["missing_flood", "duplicate_peril", "zero_total"])
def test_flood_replacement_invalid_aal_is_an_explicit_precondition(failure):
    directory = ROOT / "sample-documents" / "agravis" / "agravis-seed-data"
    request = json.loads((directory / "50_technical_pricing_request.json").read_text())
    request["adjustmentsFromExposureReconstruction"]["vendorBFloodReplacement"]["apply"] = True
    assumptions = json.loads((directory / "51_pricing_assumptions.json").read_text())
    model = json.loads((directory / "22_current_2027_cat_model_results_from_intake.json").read_text())
    for run in model["runs"]:
        if run["vendor"] == "Vendor B":
            run["perilsModelled"] = [peril for peril in run["perilsModelled"] if peril != "flood"]
    if failure == "missing_flood":
        model["aalByPeril"] = [row for row in model["aalByPeril"] if row["peril"] != "flood"]
    elif failure == "duplicate_peril":
        model["aalByPeril"].append({**model["aalByPeril"][0], "peril": model["aalByPeril"][0]["peril"].upper()})
    else:
        for row in model["aalByPeril"]:
            row["vendorB"] = 0
    with pytest.raises(PricingPreconditionError, match="AAL|peril"):
        validate_preconditions(request, assumptions, model)


@pytest.fixture
def repository(tmp_path: Path) -> JsonFileTreatyDataRepository:
    return JsonFileTreatyDataRepository(
        [EXPOSURE_SEED, PRICING_SEED], tmp_path / "runs"
    )


@pytest.fixture
def priced(repository: JsonFileTreatyDataRepository) -> dict[str, Any]:
    return TechnicalPricingEngine(repository).price(REQUEST_ID).to_dict()


def _expected() -> dict[str, Any]:
    return json.loads(
        (PRICING_SEED / "95_expected_pricing_result.json").read_text(
            encoding="utf-8"
        )
    )


def _assert_numeric(
    actual: Any, expected: Any, path: str = "$"
) -> None:
    if isinstance(expected, bool) or expected is None:
        return
    if isinstance(expected, (int, float)):
        tolerance = (
            0.0001
            if isinstance(expected, float) and abs(expected) < 10
            else 1
        )
        assert actual == pytest.approx(expected, abs=tolerance), path
        return
    if isinstance(expected, dict):
        for key, value in expected.items():
            actual_key = "flags" if key == "expectedFlags" else key
            assert actual_key in actual, f"{path}.{key}"
            _assert_numeric(actual[actual_key], value, f"{path}.{key}")
        return
    if isinstance(expected, list):
        assert len(actual) == len(expected), path
        for index, value in enumerate(expected):
            _assert_numeric(actual[index], value, f"{path}[{index}]")


def test_golden_all_numeric_fields_and_headlines(
    priced: dict[str, Any],
) -> None:
    expected = _expected()
    numeric_sections = {
        key: expected[key]
        for key in (
            "development",
            "eventsUsed",
            "exposureAdjustments",
            "layers",
            "programme",
            "rateChangeVsPrior",
            "sensitivities",
            "expectedFlags",
        )
    }
    _assert_numeric(priced, numeric_sections)
    assert priced["status"] == "PRICED"
    assert priced["underwriterDecision"] is None
    assert priced["correlationId"] == "corr-7d2a1c94"
    for actual, golden in zip(
        priced["layers"], expected["layers"], strict=True
    ):
        assert actual["limit"] == golden["limit"]
        assert actual["attachment"] == golden["attachment"]
        assert actual["proposedRateOnLine"] == golden["proposedRateOnLine"]
        assert actual["proposedPremium"] == golden["proposedPremium"]


@pytest.mark.parametrize(
    ("credit_reinstatement", "minimum_rol"),
    [(False, 0), (True, 0), (True, 0.9)],
)
def test_calculation_trace_reconciles_to_actual_premium(
    repository: JsonFileTreatyDataRepository,
    credit_reinstatement: bool,
    minimum_rol: float,
) -> None:
    request = repository.getTechnicalPricingRequest(REQUEST_ID)
    assumptions = repository.getPricingAssumptions("2027.1")
    assumptions["loadings"]["creditReinstatementPremium"] = credit_reinstatement
    assumptions["loadings"]["minimumRateOnLine"] = minimum_rol
    assumptions["exposure"]["shock"] = 1.1
    terms = repository.get_by_id(request["treatyTermsRef"])
    terms["currency"] = "GBP"
    actual = calculate_price(
        request, terms,
        repository.get_by_id(request["catModelResultsRef"]),
        repository.get_by_id(request["lossHistoryRef"]), assumptions,
    )
    for layer in actual["layers"]:
        trace = layer["calculation"]
        assert trace["currency"] == "GBP"
        assert trace["exposureShock"] == 1.1
        assert trace["blendWeightVendorA"] == assumptions["exposure"]["blendWeightVendorA"]
        assert trace["exposureBase"] + trace["dataQualityUplift"] == pytest.approx(
            layer["exposure"]["elBlendedAdjusted"], abs=1,
        )
        assert trace["netRequiredPremium"] == pytest.approx(
            layer["expectedLoss"] + layer["riskLoad"], abs=1,
        )
        assert trace["expenseGrossedPremium"] == pytest.approx(
            trace["netRequiredPremium"] / (1 - trace["brokerage"] - trace["internalExpense"]),
            abs=1,
        )
        assert trace["indicatedPremium"] == pytest.approx(
            trace["expenseGrossedPremium"] / trace["reinstatementCreditFactor"], abs=1,
        )
        assert trace["minimumPremium"] == round(layer["limit"] * minimum_rol)
        assert trace["minimumApplied"] is (minimum_rol == 0.9)
        assert layer["technicalPremium"] == max(trace["indicatedPremium"], trace["minimumPremium"])
        if credit_reinstatement:
            assert trace["reinstatementCreditFactor"] == pytest.approx(
                1 + layer["expectedLoss"] / layer["limit"] * trace["reinstatementPremiumPct"],
                abs=1e-6,
            )
        else:
            assert trace["reinstatementCreditFactor"] == 1


def test_is_deterministic_idempotent_and_immutable(
    repository: JsonFileTreatyDataRepository,
) -> None:
    engine = TechnicalPricingEngine(repository)
    first = engine.price(REQUEST_ID)
    second = engine.price(REQUEST_ID)
    assert first.to_dict() == second.to_dict()
    assert second.idempotent_replay
    changed = first.to_dict()
    changed["layers"][0]["technicalPremium"] = 0
    assert second.document["layers"][0]["technicalPremium"] == 11_983_684
    assert len(
        repository.find_by_partition_and_doc_type(
            "RMV-PROPCAT-XOL", "TechnicalPricingResult"
        )
    ) == 1


def test_contract_metadata_hashes_provenance_and_canonical_audit(
    priced: dict[str, Any],
) -> None:
    CosmosTreatyDataRepository().validate_document(priced)
    assert priced["status"] == "PRICED"
    assert priced["underwriterDecision"] is None
    for reference in priced["inputRefs"].values():
        assert set(reference) == {"id", "contentHash"}
        assert re.fullmatch(r"sha256:[0-9a-f]{64}", reference["contentHash"])
    assert priced["provenance"] == {
        "agentVersion": "1.0.0",
        "engineVersion": "1.0.0",
        "assumptionsVersion": "2027.1",
        "narrative": {
            "llmDeployment": "gpt-4.1-pricing-swn",
            "promptVersion": "pricing-narrative-v1",
        },
        "timestamps": {
            "requestedAt": "2026-11-08T08:40:00Z",
            "completedAt": "2026-11-08T08:40:00Z",
        },
    }
    assert [event["eventType"] for event in priced["auditEvents"]] == [
        "PricingRequested",
        "PricingCompleted",
        "PricingNarrativeGenerated",
    ]
    assert all(
        event["correlationId"] == "corr-7d2a1c94"
        and event["agentVersion"] == "1.0.0"
        and event["engineVersion"] == "1.0.0"
        and event["assumptionsVersion"] == "2027.1"
        for event in priced["auditEvents"]
    )


def test_preconditions_reject_blocking_and_unapproved_inputs(
    repository: JsonFileTreatyDataRepository,
) -> None:
    request = repository.getTechnicalPricingRequest(REQUEST_ID)
    assumptions = repository.getPricingAssumptions("2027.1")
    cat_model = repository.get_by_id(request["catModelResultsRef"])
    validate_preconditions(request, assumptions, cat_model)
    request["blockingIssues"] = ["unresolved"]
    assumptions["approvedBy"] = ""
    with pytest.raises(PricingPreconditionError) as caught:
        validate_preconditions(request, assumptions, cat_model)
    assert len(caught.value.failures) == 2


def test_blocked_precondition_result_is_persisted(
    repository: JsonFileTreatyDataRepository,
) -> None:
    repository._by_id[REQUEST_ID]["blockingIssues"] = ["unresolved"]  # noqa: SLF001
    result = TechnicalPricingEngine(repository).price(REQUEST_ID).to_dict()
    assert result["status"] == "BLOCKED_PRECONDITION"
    assert result["underwriterDecision"] is None
    assert result["correlationId"] == "corr-7d2a1c94"
    assert result["preconditionFailures"] == [
        "TechnicalPricingRequest.blockingIssues must be empty"
    ]
    assert result["reasons"] == result["preconditionFailures"]
    assert result["blockedReasons"] == result["preconditionFailures"]
    CosmosTreatyDataRepository().validate_document(result)
    assert [event["eventType"] for event in result["auditEvents"]] == [
        "PricingRequested",
        "PricingPreconditionFailed",
    ]
    assert repository.get_by_id(result["id"]) == result


def test_processing_failure_returns_and_persists_error(
    repository: JsonFileTreatyDataRepository,
) -> None:
    terms_id = repository.getTechnicalPricingRequest(REQUEST_ID)[
        "treatyTermsRef"
    ]
    del repository._by_id[terms_id]["layers"]  # noqa: SLF001
    result = TechnicalPricingEngine(repository).price(REQUEST_ID).to_dict()
    assert result["status"] == "ERROR"
    assert result["underwriterDecision"] is None
    assert result["correlationId"] == "corr-7d2a1c94"
    assert result["processingErrors"]
    assert result["blockedReasons"] == result["processingErrors"]
    CosmosTreatyDataRepository().validate_document(result)
    assert [event["eventType"] for event in result["auditEvents"]] == [
        "PricingRequested",
        "PricingProcessingError",
    ]
    assert repository.get_by_id(result["id"]) == result


def test_wrong_narrative_number_uses_deterministic_fallback(
    priced: dict[str, Any],
) -> None:
    narrative, rejected = build_narrative(
        priced, lambda _: "Technical premium is EUR 999999999."
    )
    assert rejected
    assert "999999999" not in narrative
    assert narrative == build_narrative(priced)[0]


def test_l2_handoff_requires_every_underwriter_decision(
    priced: dict[str, Any],
) -> None:
    with pytest.raises(HandoffNotReadyError):
        build_terms_drafting_request(
            priced,
            [{"layer": "Layer 1", "decision": "ACCEPT"}],
            decided_by="uw.test",
            decided_at="2026-11-08T09:00:00Z",
        )
    decisions = [
        {"layer": layer["layer"], "decision": "ACCEPT"}
        for layer in priced["layers"]
    ]
    handoff = build_terms_drafting_request(
        priced,
        decisions,
        decided_by="uw.test",
        decided_at="2026-11-08T09:00:00Z",
    )
    assert handoff["status"] == "READY_FOR_TERMS_DRAFTING"
    assert handoff["pricingResultId"] == priced["resultId"]
