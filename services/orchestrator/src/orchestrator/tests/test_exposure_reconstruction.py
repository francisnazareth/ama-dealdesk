from __future__ import annotations

import json
import shutil
from copy import deepcopy
from pathlib import Path

import pytest

from exposure_reconstruction import (
    CosmosTreatyDataRepository,
    ExposureReconstructionEngine,
    JsonFileTreatyDataRepository,
    ReconstructionResult,
    TreatyDataRepository,
    create_repository,
)
from exposure_reconstruction.repository import (
    DocumentNotFoundError,
    DocumentValidationError,
    RepositoryError,
)
from exposure_reconstruction.rules import (
    rule_r1_broker_vs_bound,
    rule_r2_exposure_delta,
    rule_r3_model_vs_schedule_tiv,
    rule_r4_modelled_loss_delta,
    rule_r6_layer_structure_change,
    rule_r7_loss_development,
)
from reconstruction_consumer import execute_local_reconstruction_if_configured

ROOT = Path(__file__).resolve().parents[5]
SEED = ROOT / "exposure-reconstruction-data-seed"
REQUEST_ID = "err-TR-2027-RMV-001-v1"


@pytest.fixture
def repository(tmp_path: Path) -> JsonFileTreatyDataRepository:
    return JsonFileTreatyDataRepository(
        SEED,
        tmp_path / "runs",
    )


@pytest.fixture
def result(
    repository: JsonFileTreatyDataRepository,
) -> ReconstructionResult:
    return ExposureReconstructionEngine(repository).reconstruct(
        REQUEST_ID
    )


def load(name: str) -> dict:
    return json.loads((SEED / name).read_text(encoding="utf-8"))


def test_golden_findings_are_exact(result: ReconstructionResult) -> None:
    expected = load("90_expected_findings.json")
    assert list(result.raw_findings) == expected["findings"]


def test_result_waits_for_review_and_audit_matches_contracts(
    result: ReconstructionResult,
) -> None:
    document = result.document
    assert document["schemaVersion"] == "1.9.0"
    assert document["status"] == "AWAITING_UNDERWRITER_REVIEW"
    assert document["resultId"] == document["id"]
    assert document["summary"] == {
        "currency": "EUR",
        "currentTiv": 434_000_000_000,
        "priorBoundTiv": 405_900_000_000,
        "brokerStatedPriorTiv": 409_400_000_000,
        "deltaPct": 0.0692,
        "findingCount": 27,
        "escalationCount": 13,
        "openEscalationCount": 13,
    }
    assert {finding["rule"] for finding in document["findings"]} == {
        f"R{number}" for number in range(1, 10)
    }
    assert all(
        set(event)
        <= {
            "eventId",
            "eventType",
            "occurredAt",
            "treatyId",
            "requestId",
            "findingId",
            "agent",
            "details",
        }
        for event in document["auditEvents"]
    )
    assert {
        event["eventType"] for event in document["auditEvents"]
    } >= {
        "er_request_received",
        "prior_resolved",
        "rule_evaluated",
        "action_taken",
        "escalation_created",
        "result_saved",
    }
    pricing = result.pricing_request
    assert pricing is None
    assert document["pricingHandoffRef"] is None


def test_findings_keep_source_comparisons_and_segment_metadata(result: ReconstructionResult) -> None:
    for raw, finding in zip(result.raw_findings, result.document["findings"], strict=True):
        assert finding["status"] == "OPEN"
        assert finding["regionCode"] == raw.get("regionCode")
        assert finding["lineOfBusiness"] == raw.get("lineOfBusiness")
        assert finding["metric"] == raw.get("metric")
        if finding["rule"] == "R1":
            assert finding["baseline"] == raw["bound"]
            assert finding["current"] == raw["brokerStated"]
        elif finding["rule"] == "R6":
            assert finding["baseline"] == raw["priorLimit"]
            assert finding["current"] == raw["currentLimit"]
            assert finding["currency"] == result.document["summary"]["currency"]


def test_exact_escalated_set_and_count(
    result: ReconstructionResult,
) -> None:
    raw_escalations = [
        finding for finding in result.raw_findings if finding["escalate"]
    ]
    escalated = {
        (
            finding["rule"],
            finding.get("level"),
            finding.get("regionCode"),
            finding.get("lineOfBusiness"),
            finding.get("vendor"),
            finding.get("metric"),
            finding.get("layer"),
            finding.get("event"),
        )
        for finding in raw_escalations
    }
    assert result.document["summary"]["escalationCount"] == 13
    assert len(escalated) == 13
    assert escalated == {
        ("broker_vs_bound", "programme", None, None, None, None, None, None),
        ("broker_vs_bound", "region", "DE-NW", None, None, None, None, None),
        ("broker_vs_bound", "region", "DE-BY", None, None, None, None, None),
        ("exposure_delta", "region", "DE-BY", None, None, None, None, None),
        (
            "exposure_delta",
            "lob",
            None,
            "agricultural",
            None,
            None,
            None,
            None,
        ),
        (
            "exposure_delta",
            "region_x_lob",
            "DE-BY",
            "agricultural",
            None,
            None,
            None,
            None,
        ),
        (
            "model_vs_schedule_tiv",
            None,
            None,
            None,
            "Vendor B",
            None,
            None,
            None,
        ),
        (
            "modelled_loss_delta",
            None,
            None,
            None,
            None,
            "OEP 1-in-100 blended",
            None,
            None,
        ),
        (
            "modelled_loss_delta",
            None,
            None,
            None,
            None,
            "AAL blended",
            None,
            None,
        ),
        (
            "model_version_change",
            None,
            None,
            None,
            "Vendor A",
            None,
            None,
            None,
        ),
        (
            "model_version_change",
            None,
            None,
            None,
            "Vendor B",
            None,
            None,
            None,
        ),
        (
            "layer_structure_change",
            None,
            None,
            None,
            None,
            None,
            "Layer 4",
            None,
        ),
        (
            "loss_development",
            None,
            None,
            None,
            None,
            None,
            None,
            "Flood, June 2024",
        ),
    }


def test_golden_spot_checks_and_missing_split_aggregation(
    result: ReconstructionResult,
) -> None:
    by_rule = result.raw_findings
    by_agriculture = next(
        finding
        for finding in by_rule
        if finding["rule"] == "exposure_delta"
        and finding.get("level") == "region_x_lob"
    )
    assert by_agriculture["current"] == 18_407_000_000
    assert by_agriculture["priorBound"] == 7_910_000_000
    assert by_agriculture["deltaPct"] == 1.3271
    assert next(
        finding
        for finding in by_rule
        if finding.get("vendor") == "Vendor B"
        and finding["rule"] == "model_vs_schedule_tiv"
    )["deltaPct"] == -0.0051
    assert next(
        finding
        for finding in by_rule
        if finding.get("metric") == "OEP 1-in-100 blended"
    )["deltaPct"] == 0.1478
    assert any(
        record["dataStatus"] == "missing_split"
        for record in load("20_current_2027_exposure_from_intake.json")[
            "records"
        ]
    )


def test_restatement_backfill_and_original_input_unchanged(
    repository: JsonFileTreatyDataRepository,
) -> None:
    original = repository.get_by_id(
        "losshistory-TR-2027-RMV-001-intake-v1"
    )
    result = ExposureReconstructionEngine(repository).reconstruct(REQUEST_ID)
    after = repository.get_by_id(
        "losshistory-TR-2027-RMV-001-intake-v1"
    )
    assert after == original
    source_2019 = next(
        row for row in original["incurredTriangle"]
        if row["accidentYear"] == 2019
    )
    output_2019 = next(
        row
        for row in result.reconstructed_loss_history["incurredTriangle"]
        if row["accidentYear"] == 2019
    )
    assert source_2019 == {
        "accidentYear": 2019,
        "cumulative": None,
        "status": "missing",
    }
    assert output_2019["cumulative"] == [38_760_000]
    assert output_2019["status"] == "imputed"
    assert result.raw_findings[-2]["rule"] == "backfill_missing_year"
    assert result.raw_findings[-2]["restated"] == 38_760_000


def test_engine_is_idempotent(repository: JsonFileTreatyDataRepository) -> None:
    engine = ExposureReconstructionEngine(repository)
    first = engine.reconstruct(REQUEST_ID)
    second = engine.reconstruct(REQUEST_ID)
    assert not first.idempotent_replay
    assert second.idempotent_replay
    assert first.to_dict() == second.to_dict()


def test_new_intake_version_supersedes_prior_result_with_audit(
    repository: JsonFileTreatyDataRepository,
) -> None:
    engine = ExposureReconstructionEngine(repository)
    first = engine.reconstruct(REQUEST_ID).to_dict()
    request = repository.get_by_id(REQUEST_ID)
    request.update(
        {
            "id": "err-TR-2027-RMV-001-v2",
            "requestId": "err-TR-2027-RMV-001-v2",
            "intakeResultVersion": 4,
        }
    )
    repository.save(request)

    second = engine.reconstruct(request["id"]).to_dict()

    assert second["supersedesResultId"] == first["id"]
    assert second["id"] != first["id"]
    assert any(
        event["eventType"] == "prior_resolved"
        for event in second["auditEvents"]
    )
    assert [action["actionType"] for action in second["actions"]] == [
        "RESTATED",
        "IMPUTED",
        "RECONCILED",
        "COMPUTED",
    ]


def test_consumer_invokes_engine_for_injected_local_repository(
    repository: JsonFileTreatyDataRepository,
) -> None:
    state = {
        "requestId": REQUEST_ID,
        "state": "pending_implementation",
    }

    completed = execute_local_reconstruction_if_configured(
        state, repository
    )

    assert completed["state"] == "AWAITING_UNDERWRITER_REVIEW"
    assert completed["escalationCount"] == 13
    assert completed["resultId"].startswith("reconstruction-")
    assert state == {
        "requestId": REQUEST_ID,
        "state": "pending_implementation",
    }


def test_threshold_boundaries_are_strictly_greater() -> None:
    config = load("40_agent_config.json")
    current = load("20_current_2027_exposure_from_intake.json")
    prior = load("11_prior_2026_bound_exposure.json")

    r1_current = deepcopy(current)
    r1_current["totals"]["priorTivTotalBrokerStated"] = (
        prior["totals"]["tivTotal"] * 1.005
    )
    r1_current["records"] = deepcopy(prior["records"])
    for record in r1_current["records"]:
        record["priorPeriodTivTotal"] = record["tivTotal"]
    assert rule_r1_broker_vs_bound(r1_current, prior, config) == []

    r2_current = deepcopy(prior)
    r2_current["totals"]["priorTivTotalBrokerStated"] = prior["totals"][
        "tivTotal"
    ]
    r2_current["totals"]["tivTotal"] *= 1.1
    for record in r2_current["records"]:
        record["priorPeriodTivTotal"] = record["tivTotal"]
    programme = rule_r2_exposure_delta(r2_current, prior, config)[0]
    assert programme["deltaPct"] == 0.1
    assert not programme["escalate"]

    model = {"runs": [{"vendor": "V", "tivModelled": 997_500}]}
    schedule = {"totals": {"tivTotal": 1_000_000}}
    assert not rule_r3_model_vs_schedule_tiv(model, schedule, config)[0][
        "escalate"
    ]

    current_model = {
        "oep": [{"returnPeriod": 100, "blended": 110}],
        "aalTotal": {"blended": 110},
    }
    prior_model = {
        "oep": [{"returnPeriod": 100, "blended": 100}],
        "aalTotal": {"blended": 100},
    }
    assert not any(
        item["escalate"]
        for item in rule_r4_modelled_loss_delta(
            current_model, prior_model, 0.0, config
        )
    )

    prior_loss = {
        "events": [
            {
                "accidentYear": 2020,
                "event": "Event",
                "grossIncurredIndexed": 100,
            }
        ]
    }
    current_loss = {
        "events": [
            {
                "accidentYear": 2020,
                "event": "Event",
                "grossIncurredIndexed": 112.2,
            }
        ]
    }
    assert not rule_r7_loss_development(
        current_loss, prior_loss, config
    )[0]["escalate"]

    terms = {
        "programmeTop": 100,
        "layers": [
            {
                "name": "L",
                "limit": 10,
                "attachment": 0,
                "exhaustion": 10,
            }
        ],
    }
    assert rule_r6_layer_structure_change(
        terms, deepcopy(terms), config
    ) == []


def test_repository_indexes_seed_documents_and_returns_copies(
    repository: JsonFileTreatyDataRepository,
) -> None:
    assert isinstance(repository, TreatyDataRepository)
    found = repository.find_by_partition_and_doc_type(
        "RMV-PROPCAT-XOL", "CatModelResults"
    )
    assert {item["underwritingYear"] for item in found} == {2026, 2027}
    request = repository.get_by_id(REQUEST_ID)
    request["submissionId"] = "changed"
    assert repository.get_by_id(REQUEST_ID)["submissionId"] != "changed"


def test_repository_fails_fast_when_schemas_are_missing(
    tmp_path: Path,
) -> None:
    with pytest.raises(DocumentValidationError, match="Schema directory"):
        JsonFileTreatyDataRepository(
            SEED,
            tmp_path / "runs",
            schema_dir=tmp_path / "missing",
        )


def test_repository_rejects_invalid_json_file(tmp_path: Path) -> None:
    seed = tmp_path / "seed"
    seed.mkdir()
    (seed / "bad.json").write_text("{", encoding="utf-8")
    with pytest.raises(RepositoryError, match="Invalid JSON file"):
        JsonFileTreatyDataRepository(
            seed, tmp_path / "runs", validator=lambda document: None
        )


def test_repository_rejects_schema_invalid_file(tmp_path: Path) -> None:
    seed = tmp_path / "seed"
    seed.mkdir()
    shutil.copy(SEED / "00_treaty_lineage.json", seed / "lineage.json")

    def reject(document: dict) -> None:
        raise ValueError("schema says no")

    with pytest.raises(DocumentValidationError, match="schema says no"):
        JsonFileTreatyDataRepository(
            seed, tmp_path / "runs", validator=reject
        )


def test_unscoped_cosmos_satisfies_protocol_but_refuses_data_access() -> None:
    repository = create_repository("cosmos")
    assert isinstance(repository, CosmosTreatyDataRepository)
    assert isinstance(repository, TreatyDataRepository)
    with pytest.raises(DocumentNotFoundError, match="no default programme"):
        repository.get_by_id("anything")
    with pytest.raises(DocumentNotFoundError, match="no default programme"):
        repository.find_by_partition_and_doc_type("p", "d")
    with pytest.raises(DocumentNotFoundError, match="no default programme"):
        repository.save({"id": "anything"})


def test_missing_prior_data_blocks_but_runs_independent_checks(
    tmp_path: Path,
) -> None:
    seed = tmp_path / "seed"
    shutil.copytree(SEED, seed)
    (seed / "10_prior_2026_bound_treaty_terms.json").unlink()
    repository = JsonFileTreatyDataRepository(seed, tmp_path / "runs")

    result = ExposureReconstructionEngine(repository).reconstruct(REQUEST_ID)

    assert result.document["status"] == "BLOCKED_MISSING_PRIOR_DATA"
    assert "Expected one prior BoundTreatyTerms" in result.document["blockedReason"]
    assert {finding["rule"] for finding in result.document["findings"]} == {"R3"}
    assert any(
        event["eventType"] == "rule_evaluated"
        and event["details"].get("skippedReason") == "missing prior data"
        for event in result.document["auditEvents"]
    )
