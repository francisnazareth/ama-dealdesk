import json
from unittest.mock import Mock

import pytest

import reconstruction_consumer as consumer


def test_normalized_schema_selection_is_versioned(tmp_path, monkeypatch):
    monkeypatch.setenv("ATLAS_CONTRACTS_DIR", str(tmp_path))
    for version in ("1.0.0", "1.6.0"):
        directory = tmp_path / "schemas" / f"v{version}"
        directory.mkdir(parents=True)
        schema = {
            "$schema": "https://json-schema.org/draft/2020-12/schema",
            "$id": f"https://test/{version}/canonical-exposure.schema.json",
            "type": "object",
            "properties": {"schemaVersion": {"const": version}},
            "required": ["schemaVersion"],
            "additionalProperties": False,
        }
        (directory / "canonical-exposure.schema.json").write_text(json.dumps(schema))
        consumer._validate_contract(
            "canonical-exposure", {"schemaVersion": version}, schema_version=version
        )
    with pytest.raises(consumer.ReconstructionRequestError, match="failed contract"):
        consumer._validate_contract(
            "canonical-exposure", {"schemaVersion": "1.0.0"}, schema_version="1.6.0"
        )
    with pytest.raises(consumer.ReconstructionRequestError, match="Unsupported"):
        consumer._validate_contract("canonical-exposure", {}, schema_version="9.0.0")


def test_mismatching_artifact_version_is_rejected_before_repository_access(monkeypatch):
    monkeypatch.setattr(consumer, "validate_and_build_pending_state", lambda *_: {})
    monkeypatch.setattr(consumer, "_validate_contract", lambda *_, **__: None)
    repository = Mock(side_effect=AssertionError("Repository must not be accessed"))
    monkeypatch.setattr(consumer, "create_repository", repository)
    reference = {
        "artifactId": "request", "schemaName": "exposure-reconstruction-request",
        "schemaVersion": "1.0.0", "sha256": "a" * 64,
    }
    inputs = {
        key: {"artifactId": key, "schemaName": name, "schemaVersion": "1.6.0"}
        for key, name in {
            "treatyTerms": "treaty-terms", "exposure": "canonical-exposure",
            "lossHistory": "loss-history", "catModelResults": "cat-model-results",
        }.items()
    }
    request = {
        "requestId": "request", "submissionId": "submission",
        "treatyId": "treaty", "correlationId": "correlation", "inputs": inputs,
    }
    worker = object.__new__(consumer.ReconstructionConsumer)
    worker._output = Mock()
    worker._output.get_blob_client.return_value.exists.return_value = False
    worker._download = lambda item: json.dumps(
        request if item is reference else {
            "submissionId": "submission", "schemaVersion": "1.0.0",
        }
    ).encode()
    envelope = {
        "messageId": "message", "messageType": "exposure.reconstruction.requested",
        "sentAt": "2026-11-09T12:00:00Z", "correlationId": "correlation",
        "payload": {
            "submissionId": "submission", "treatyId": "treaty",
            "nextAgent": "exposure-reconstruction", "request": reference,
        },
    }
    with pytest.raises(consumer.ReconstructionRequestError, match="reference contract mismatch"):
        worker._process_cosmos(envelope)
    repository.assert_not_called()
