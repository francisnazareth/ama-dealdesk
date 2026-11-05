import hashlib
import json

import pytest

from reconstruction_consumer import (
    ReconstructionRequestError,
    validate_and_build_pending_state,
)


def artifact(name: str) -> dict[str, object]:
    return {
        "artifactId": f"{name}-1",
        "schemaName": name,
        "schemaVersion": "1.0.0",
        "uri": f"https://storage.example/{name}.json",
        "sha256": "a" * 64,
    }


def request_and_envelope() -> tuple[bytes, dict[str, object]]:
    request = {
        "schemaName": "exposure-reconstruction-request",
        "schemaVersion": "1.0.0",
        "requestId": "REQ-1",
        "submissionId": "SUB-1",
        "treatyId": "SUB-1",
        "intakeResultId": "INTAKE-1",
        "intakeResultVersion": 2,
        "correlationId": "SUB-1:exposure-reconstruction:2",
        "idempotencyKey": "SUB-1:2",
        "requestedAt": "2026-11-05T12:00:00Z",
        "inputs": {
            "treatyTerms": artifact("treaty-terms"),
            "exposure": artifact("canonical-exposure"),
            "lossHistory": artifact("loss-history"),
            "catModelResults": artifact("cat-model-results"),
        },
        "exposureSummary": {
            "totals": {
                "tivTotal": 434_000_000_000,
                "reconciledToSourceTotal": True,
            }
        },
        "priorYear": {
            "treatyId": None,
            "exposureDatasetId": None,
        },
        "issuesCarriedForward": [],
        "escalationThresholds": {"exposureDeltaPct": 0.1},
        "confidence": {
            "overall": 0.98,
            "byComponent": {
                "treatyTerms": 1,
                "exposure": 1,
                "lossHistory": 1,
                "catModel": 1,
            },
        },
        "provenance": {
            "agentName": "submission-intake",
            "agentVersion": "intake-3.0",
            "modelDeployments": ["test-model"],
            "promptVersions": ["submission-intake-v2"],
            "parserVersions": ["deterministic-normalizers-v1.0.0"],
        },
    }
    request["sha256"] = hashlib.sha256(
        json.dumps(
            request,
            ensure_ascii=False,
            separators=(",", ":"),
            sort_keys=True,
        ).encode()
    ).hexdigest()
    request_bytes = json.dumps(request, separators=(",", ":")).encode()
    envelope = {
        "schemaName": "agent-message-envelope",
        "schemaVersion": "1.0.0",
        "messageId": "ORCHESTRATION-1",
        "messageType": "treaty.orchestration.started",
        "correlationId": request["correlationId"],
        "causationId": "INTAKE-1",
        "idempotencyKey": "SUB-1:2",
        "sentAt": "2026-11-05T12:00:00Z",
        "sender": {
            "agentName": "submission-intake",
            "agentVersion": "intake-3.0",
        },
        "payload": {
            "submissionId": "SUB-1",
            "treatyId": "SUB-1",
            "nextAgent": "exposure-reconstruction",
            "request": {
                "artifactId": "REQ-1",
                "schemaName": "exposure-reconstruction-request",
                "schemaVersion": "1.0.0",
                "uri": "https://storage.example/handoff.json",
                "sha256": hashlib.sha256(request_bytes).hexdigest(),
            },
        },
    }
    return request_bytes, envelope


def test_validated_handoff_becomes_pending_implementation() -> None:
    request_bytes, envelope = request_and_envelope()

    state = validate_and_build_pending_state(envelope, request_bytes)

    assert state["state"] == "pending_implementation"
    assert state["nextAgent"] == "exposure-reconstruction"
    assert state["requestId"] == "REQ-1"


def test_rejects_tampered_handoff() -> None:
    request_bytes, envelope = request_and_envelope()

    with pytest.raises(
        ReconstructionRequestError,
        match="SHA-256 verification",
    ):
        validate_and_build_pending_state(
            envelope,
            request_bytes + b" ",
        )
