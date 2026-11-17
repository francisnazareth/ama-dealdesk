from __future__ import annotations

from copy import deepcopy
import json
from pathlib import Path
from typing import Any, Callable

import pytest

from model_governance import (
    EventConflictError,
    Governor,
    canonical_hash,
    canonical_json,
    load_events,
    load_json,
    replay_seed,
    restore_checkpoint,
    save_checkpoint,
)
from model_governance.cli import main


ROOT = Path(__file__).resolve().parents[5]
SEED = ROOT / "model-governance-seed"


def _register() -> dict[str, Any]:
    return load_json(SEED / "86_approved_register.json")


def _policies() -> dict[str, Any]:
    return load_json(SEED / "85_governance_policies.json")


def _events() -> list[dict[str, Any]]:
    return load_events(SEED / "87_event_stream.jsonl")


def _event(number: int) -> dict[str, Any]:
    return deepcopy(_events()[number - 1])


def _policy_ids(governor: Governor) -> set[str]:
    return {finding["policyId"] for finding in governor.findings}


@pytest.mark.parametrize(
    ("user_id", "reason", "valid"),
    [
        ("uw.charlotte.waltson", "Separate BI exposure verified.", True),
        ("unknown", "Separate BI exposure verified.", False),
        ("mrm.lukas.huber", "Separate BI exposure verified.", False),
        ("uw.charlotte.waltson", "", False),
    ],
)
def test_bi_adjustment_requires_named_underwriter_and_rationale(
    user_id: str, reason: str, valid: bool,
) -> None:
    governor = Governor(_register(), _policies())
    governor.process({
        "eventId": "bi-approval-test", "seq": 1,
        "timestamp": "2026-11-09T19:00:00Z",
        "treatyId": "TR-2027-RMV-001", "correlationId": "bi-test",
        "type": "PricingBiAdjustmentApproved",
        "actor": {"type": "user", "userId": user_id}, "agent": None,
        "payload": {"reason": reason, "requiredRole": "Underwriter"},
    })
    assert ("GOV-007" not in _policy_ids(governor)) is valid


def test_golden_replay_exactly_matches_reference_result() -> None:
    expected = load_json(SEED / "99_expected_governance_result.json")
    governor = replay_seed(SEED)

    assert governor.result() == expected
    assert governor.status == "GREEN"
    assert [item["findingId"] for item in governor.dora_incidents] == [
        "F-GOV-010-evt-002"
    ]


def test_duplicate_replay_is_idempotent_and_conflicts_are_rejected() -> None:
    events = _events()
    governor = Governor(_register(), _policies()).replay(events)
    original = governor.result()

    governor.replay(events)
    assert governor.result() == original
    assert governor.governance_record()["eventsProcessed"] == 30

    changed = deepcopy(events[0])
    changed["payload"]["documents"] = 99
    with pytest.raises(EventConflictError, match="different content"):
        governor.process(changed)


def test_checkpoint_round_trip_resumes_without_duplicate_effects(
    tmp_path: Path,
) -> None:
    events = _events()
    governor = Governor(_register(), _policies()).replay(events[:18])
    checkpoint = tmp_path / "governance-state.json"
    state = save_checkpoint(governor, checkpoint)

    assert state["stateHash"] == canonical_hash(
        {key: value for key, value in state.items() if key != "stateHash"}
    )
    restored = restore_checkpoint(checkpoint)
    restored.replay(events)
    assert restored.result() == replay_seed(SEED).result()

    tampered = json.loads(checkpoint.read_text(encoding="utf-8"))
    tampered["status"] = "RED"
    checkpoint.write_text(json.dumps(tampered), encoding="utf-8")
    with pytest.raises(ValueError, match="state hash"):
        restore_checkpoint(checkpoint)


def test_canonical_json_and_hash_are_order_independent_and_stable() -> None:
    first = {"z": [1, {"é": True}], "a": None}
    second = {"a": None, "z": [1, {"é": True}]}

    assert canonical_json(first) == canonical_json(second)
    assert canonical_hash(first) == canonical_hash(second)
    assert canonical_hash(first).startswith("sha256:")
    assert len(canonical_hash(first)) == 71


Mutation = Callable[[dict[str, Any]], None]


def _set_bad_prompt(event: dict[str, Any]) -> None:
    event["llm"]["promptVersion"] = "unapproved"


def _set_bad_agent(event: dict[str, Any]) -> None:
    event["actor"]["autonomyLevel"] = "L5"


def _set_bad_rules(event: dict[str, Any]) -> None:
    event["versions"]["PricingEngine"] = "9.9.9"


def _set_bad_cat(event: dict[str, Any]) -> None:
    event["catModels"][0]["version"] = "0.0.0"


def _set_llm_numbers(event: dict[str, Any]) -> None:
    event["payload"]["llmNumericOutput"] = True


def _set_llm_wording(event: dict[str, Any]) -> None:
    event["payload"]["llmClauseWordingChanged"] = True


def _remove_reason(event: dict[str, Any]) -> None:
    event["payload"]["reason"] = None


def _set_bad_input(event: dict[str, Any]) -> None:
    event["inputs"][0]["hash"] = "sha256:wrong"


def _set_low_confidence(event: dict[str, Any]) -> None:
    event["payload"]["confidence"]["byComponent"]["exposure"] = 0.89


def _escalate_incident(event: dict[str, Any]) -> None:
    event["payload"]["retries"] = 4


@pytest.mark.parametrize(
    ("policy_id", "event_number", "mutation"),
    [
        ("GOV-001", 17, lambda event: None),
        ("GOV-002", 18, _set_bad_prompt),
        ("GOV-003", 18, _set_bad_agent),
        ("GOV-004", 16, _set_bad_rules),
        ("GOV-005", 16, _set_bad_cat),
        ("GOV-006", 16, _set_llm_numbers),
        ("GOV-006", 24, _set_llm_wording),
        ("GOV-007", 28, _remove_reason),
        ("GOV-008", 4, _set_bad_input),
        ("GOV-009", 3, _set_low_confidence),
        ("GOV-010", 2, _escalate_incident),
        ("GOV-011", 30, lambda event: None),
    ],
)
def test_requested_event_mutations_cover_every_governance_policy(
    policy_id: str,
    event_number: int,
    mutation: Mutation,
) -> None:
    event = _event(event_number)
    mutation(event)
    event.pop("inputs", None)
    if policy_id == "GOV-008":
        event = _event(event_number)
        mutation(event)

    governor = Governor(_register(), _policies())
    governor.process(event)

    assert policy_id in _policy_ids(governor)
    if policy_id == "GOV-010":
        finding = governor.findings[-1]
        assert finding["severity"] == "AMBER"
        assert governor.status == "AMBER"


def test_release_request_with_own_finding_is_blocked() -> None:
    event = _event(29)
    event["inputs"][0]["hash"] = "sha256:tampered"
    governor = Governor(_register(), _policies())

    governor.process(event)

    assert governor.release_gate == [
        {
            "eventId": "evt-029",
            "timestamp": "2026-11-08T12:10:00Z",
            "statusAtRequest": "GREEN",
            "decision": "BLOCKED",
            "blockingFindings": [],
        }
    ]
    assert _policy_ids(governor) == {"GOV-008", "GOV-011"}
    assert governor.status == "RED"


def test_cli_writes_golden_output_and_persistent_checkpoint(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    output = tmp_path / "out"
    checkpoint = tmp_path / "checkpoint.json"

    assert main(
        [str(SEED), str(output), "--checkpoint", str(checkpoint)]
    ) == 0
    assert load_json(output / "governance_result.json") == load_json(
        SEED / "99_expected_governance_result.json"
    )
    assert checkpoint.is_file()
    assert "Final status: GREEN" in capsys.readouterr().out

    assert main(
        [str(SEED), str(output), "--checkpoint", str(checkpoint)]
    ) == 0
    assert restore_checkpoint(checkpoint).governance_record()[
        "eventsProcessed"
    ] == 30
