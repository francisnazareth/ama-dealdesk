import hashlib
import json
from pathlib import Path

import pytest

from exposure_reconstruction.engine import (
    ExposureReconstructionEngine,
    _result_id,
)
from exposure_reconstruction.repository import JsonFileTreatyDataRepository
from reconstruction_consumer import (
    ReconstructionRequestError,
    _materialize_json_handoff,
    execute_local_reconstruction_if_configured,
    persist_reconstruction_result,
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


def test_service_bus_state_remains_pending_without_explicit_local_provider(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("TREATY_DATA_PROVIDER", raising=False)
    monkeypatch.delenv("DATA_PROVIDER", raising=False)
    state = {"requestId": "REQ-1", "state": "pending_implementation"}

    assert execute_local_reconstruction_if_configured(state) is state


class FakeRepository:
    def __init__(self) -> None:
        self.saved: list[dict[str, object]] = []

    def get_by_id(self, document_id: str) -> dict[str, object]:
        assert document_id == "err-TR-2027-RMV-001-v1"
        return {
            "id": document_id,
            "requestId": document_id,
            "submissionId": "SEED-SUBMISSION",
            "treatyId": "TR-2027-RMV-001",
            "partitionKey": "rheinland-mutual",
            "intakeResultId": "SEED-INTAKE",
            "intakeResultVersion": 1,
            "correlationId": "SEED-CORRELATION",
            "createdAt": "2026-01-01T00:00:00Z",
            "issuesCarriedForward": [],
        }

    def save(self, document: dict[str, object]) -> dict[str, object]:
        self.saved.append(document)
        return document


def test_materialized_handoffs_use_submission_specific_identity() -> None:
    repository = FakeRepository()
    first_handoff = {
        "requestId": "REQ-NEW",
        "submissionId": "SUB-NEW",
        "treatyId": "SUB-NEW",
        "intakeResultId": "INTAKE-NEW",
        "intakeResultVersion": 3,
        "correlationId": "SUB-NEW:exposure-reconstruction:3",
        "requestedAt": "2026-11-08T21:40:00Z",
        "issuesCarriedForward": [],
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
    second_handoff = {
        **first_handoff,
        "requestId": "REQ-OTHER",
        "submissionId": "SUB-OTHER",
        "treatyId": "SUB-OTHER",
        "intakeResultId": "INTAKE-OTHER",
        "correlationId": "SUB-OTHER:exposure-reconstruction:3",
    }

    first_request_id = _materialize_json_handoff(repository, first_handoff)
    second_request_id = _materialize_json_handoff(repository, second_handoff)

    assert first_request_id == "REQ-NEW"
    assert second_request_id == "REQ-OTHER"
    assert repository.saved[0]["treatyId"] == "TR-2027-RMV-001"
    assert repository.saved[0]["partitionKey"] == "rheinland-mutual"
    assert repository.saved[0]["submissionId"] == "SUB-NEW"
    assert repository.saved[1]["treatyId"] == "TR-2027-RMV-001"
    assert repository.saved[1]["partitionKey"] == "rheinland-mutual"
    assert repository.saved[1]["submissionId"] == "SUB-OTHER"
    assert _result_id(repository.saved[0]) == "reconstruction-SUB-NEW-intake-v3"
    assert _result_id(repository.saved[1]) == "reconstruction-SUB-OTHER-intake-v3"


def test_materialized_handoff_preserves_prior_lineage_with_unique_result(
    tmp_path: Path,
) -> None:
    root = Path(__file__).resolve().parents[5]
    repository = JsonFileTreatyDataRepository(
        data_seed_dir=root / "exposure-reconstruction-data-seed",
        data_runs_dir=tmp_path,
    )
    handoff = {
        "requestId": "REQ-E2E",
        "submissionId": "SUB-E2E",
        "treatyId": "SUB-E2E",
        "intakeResultId": "INTAKE-E2E",
        "intakeResultVersion": 6,
        "correlationId": "SUB-E2E:exposure-reconstruction:6",
        "requestedAt": "2026-11-08T22:00:00Z",
        "issuesCarriedForward": [],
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

    request_id = _materialize_json_handoff(repository, handoff)
    result = ExposureReconstructionEngine(repository).reconstruct(request_id)

    assert result.document["resultId"] == "reconstruction-SUB-E2E-intake-v6"
    assert result.document["submissionId"] == "SUB-E2E"
    assert result.document["treatyId"] == "TR-2027-RMV-001"
    assert result.document["status"] == "AWAITING_UNDERWRITER_REVIEW"
    assert result.document["summary"]["priorBoundTiv"] > 0


class FakeBlob:
    def __init__(self, name: str, uploads: dict[str, tuple[str, bool]]) -> None:
        self.name = name
        self.uploads = uploads

    def upload_blob(
        self,
        value: str,
        *,
        overwrite: bool,
        content_settings: object,
    ) -> None:
        del content_settings
        self.uploads[self.name] = (value, overwrite)


class FakeContainer:
    def __init__(self) -> None:
        self.uploads: dict[str, tuple[str, bool]] = {}

    def get_blob_client(self, name: str) -> FakeBlob:
        return FakeBlob(name, self.uploads)


def test_persists_result_and_latest_pointers_at_api_convention() -> None:
    container = FakeContainer()
    result = {
        "resultId": "reconstruction-TR-1-intake-v3",
        "resultVersion": 3,
        "treatyId": "TR-1",
        "submissionId": "SUB-1",
        "createdAt": "2026-11-08T06:00:00Z",
        "completedAt": "2026-11-08T06:01:00Z",
    }

    names = persist_reconstruction_result(container, result)

    blob_name = (
        "exposure-reconstruction/TR-1/results/"
        "3-reconstruction-TR-1-intake-v3.json"
    )
    treaty_latest = "exposure-reconstruction/TR-1/latest.json"
    submission_latest = "exposure-reconstruction/SUB-1/latest.json"
    assert names == [blob_name, treaty_latest, submission_latest]
    assert container.uploads[blob_name][1] is False
    pointer = {
        "resultId": "reconstruction-TR-1-intake-v3",
        "resultVersion": 3,
        "blobName": blob_name,
        "updatedAt": "2026-11-08T06:01:00Z",
    }
    assert json.loads(container.uploads[treaty_latest][0]) == pointer
    assert json.loads(container.uploads[submission_latest][0]) == pointer
    assert container.uploads[treaty_latest][1] is True
