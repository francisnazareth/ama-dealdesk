import hashlib
import json
import logging
import os
import threading
from copy import deepcopy
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from azure.core.exceptions import ResourceExistsError
from azure.identity import DefaultAzureCredential
from azure.servicebus import NEXT_AVAILABLE_SESSION, ServiceBusClient
from azure.servicebus.exceptions import ServiceBusError
from azure.storage.blob import BlobClient, BlobServiceClient, ContentSettings
from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry, Resource

from exposure_reconstruction import (
    DocumentNotFoundError,
    ExposureReconstructionEngine,
    ReconstructionResult,
    TreatyDataRepository,
    create_repository,
)
from settings import Settings


class ReconstructionRequestError(ValueError):
    pass


class ReconstructionConsumer:
    def __init__(
        self,
        settings: Settings,
        credential: DefaultAzureCredential,
        stop_event: threading.Event,
        logger: logging.Logger,
    ) -> None:
        self._settings = settings
        self._credential = credential
        self._stop_event = stop_event
        self._logger = logger
        self._output = BlobServiceClient(
            account_url=settings.storage_blob_endpoint,
            credential=credential,
        ).get_container_client(settings.intake_results_container_name)

    def run(self) -> None:
        self._logger.info(
            "Treaty orchestrator listening on %s",
            self._settings.orchestration_queue_name,
        )
        while not self._stop_event.is_set():
            try:
                self._receive_session()
            except ServiceBusError:
                self._logger.exception("Orchestration receive loop failed")
                self._stop_event.wait(5)
            except Exception:
                self._logger.exception("Unexpected orchestration worker failure")
                self._stop_event.wait(5)

    def close(self) -> None:
        return None

    def _receive_session(self) -> None:
        with ServiceBusClient(
            fully_qualified_namespace=self._settings.service_bus_namespace_fqdn,
            credential=self._credential,
        ) as client:
            with client.get_queue_receiver(
                queue_name=self._settings.orchestration_queue_name,
                session_id=NEXT_AVAILABLE_SESSION,
                max_wait_time=30,
            ) as receiver:
                while not self._stop_event.is_set():
                    messages = receiver.receive_messages(
                        max_message_count=1,
                        max_wait_time=5,
                    )
                    if not messages:
                        return
                    message = messages[0]
                    try:
                        payload = json.loads(str(message))
                        if payload.get("message_type") == "submission.intake.result":
                            receiver.complete_message(message)
                            continue
                        state = self._process(payload)
                        receiver.complete_message(message)
                        self._logger.info(
                            "Accepted exposure reconstruction request %s",
                            state["requestId"],
                        )
                    except (
                        ReconstructionRequestError,
                        json.JSONDecodeError,
                    ) as error:
                        receiver.dead_letter_message(
                            message,
                            reason=type(error).__name__,
                            error_description=str(error)[:4096],
                        )
                        self._logger.warning(
                            "Rejected orchestration message: %s",
                            error,
                        )
                    except Exception:
                        receiver.abandon_message(message)
                        self._logger.exception(
                            "Orchestration message processing failed"
                        )

    def _process(self, envelope: dict[str, Any]) -> dict[str, Any]:
        _validate_contract("agent-message-envelope", envelope)
        state_blob_name = (
            f"orchestration/{_path_component(envelope['payload']['submissionId'])}/"
            f"{_path_component(envelope['messageId'])}.json"
        )
        state_blob = self._output.get_blob_client(state_blob_name)
        if state_blob.exists():
            return json.loads(state_blob.download_blob().readall())

        reference = envelope["payload"]["request"]
        request_url = reference["uri"]
        if (
            urlparse(request_url).netloc.casefold()
            != urlparse(self._settings.storage_blob_endpoint).netloc.casefold()
        ):
            raise ReconstructionRequestError(
                "Handoff reference must use the configured storage account"
            )
        request_bytes = BlobClient.from_blob_url(
            request_url,
            credential=self._credential,
        ).download_blob(max_concurrency=1).readall()
        state = validate_and_build_pending_state(envelope, request_bytes)
        handoff = json.loads(request_bytes)
        provider = (
            os.getenv("DATA_PROVIDER")
            or os.getenv("TREATY_DATA_PROVIDER")
            or ""
        ).casefold()
        if provider in {"json", "local", "file"}:
            try:
                repository = create_repository(provider)
                request_id = _materialize_json_handoff(repository, handoff)
                reconstruction = ExposureReconstructionEngine(
                    repository
                ).reconstruct(request_id)
            except DocumentNotFoundError:
                state["reason"] = (
                    "The validated handoff is not yet materialized in the "
                    "configured treaty data repository."
                )
            else:
                persist_reconstruction_result(
                    self._output, reconstruction.document
                )
                state = _completed_reconstruction_state(state, reconstruction)
        state_blob.upload_blob(
            json.dumps(state, separators=(",", ":"), sort_keys=True),
            overwrite=False,
            content_settings=ContentSettings(
                content_type="application/json"
            ),
        )
        return state


def _materialize_json_handoff(
    repository: TreatyDataRepository,
    handoff: dict[str, Any],
) -> str:
    template = deepcopy(
        repository.get_by_id("err-TR-2027-RMV-001-v1")
    )
    request_id = handoff["requestId"]
    template.update(
        {
            "id": request_id,
            "requestId": request_id,
            "submissionId": handoff["submissionId"],
            "treatyId": handoff["treatyId"],
            "partitionKey": handoff["treatyId"],
            "intakeResultId": handoff["intakeResultId"],
            "intakeResultVersion": handoff["intakeResultVersion"],
            "correlationId": handoff["correlationId"],
            "createdAt": handoff["requestedAt"],
            "issuesCarriedForward": [
                issue["id"]
                for issue in handoff.get("issuesCarriedForward", [])
            ],
            "confidence": handoff["confidence"],
            "provenance": handoff["provenance"],
        }
    )
    repository.save(template)
    return request_id


def validate_and_build_pending_state(
    envelope: dict[str, Any],
    request_bytes: bytes,
) -> dict[str, Any]:
    _validate_contract("agent-message-envelope", envelope)
    reference = envelope["payload"]["request"]
    actual_hash = hashlib.sha256(request_bytes).hexdigest()
    if actual_hash != reference["sha256"]:
        raise ReconstructionRequestError(
            "Exposure reconstruction request failed SHA-256 verification"
        )
    try:
        request = json.loads(request_bytes)
    except json.JSONDecodeError as error:
        raise ReconstructionRequestError(
            "Exposure reconstruction request is not valid JSON"
        ) from error
    _validate_contract("exposure-reconstruction-request", request)
    declared_request_hash = request["sha256"]
    hash_input = {key: value for key, value in request.items() if key != "sha256"}
    canonical_hash = hashlib.sha256(
        json.dumps(
            hash_input,
            ensure_ascii=False,
            separators=(",", ":"),
            sort_keys=True,
        ).encode()
    ).hexdigest()
    if canonical_hash != declared_request_hash:
        raise ReconstructionRequestError(
            "Exposure reconstruction request canonical hash is invalid"
        )
    if request["requestId"] != reference["artifactId"]:
        raise ReconstructionRequestError(
            "Envelope artifact ID does not match the reconstruction request"
        )
    if request["submissionId"] != envelope["payload"]["submissionId"]:
        raise ReconstructionRequestError(
            "Envelope submission ID does not match the reconstruction request"
        )
    return {
        "schemaVersion": "1.0.0",
        "orchestrationId": envelope["messageId"],
        "submissionId": request["submissionId"],
        "treatyId": request["treatyId"],
        "requestId": request["requestId"],
        "state": "pending_implementation",
        "nextAgent": "exposure-reconstruction",
        "receivedAt": envelope["sentAt"],
        "reason": (
            "Exposure Reconstruction Agent implementation is pending; "
            "the validated handoff has been retained without fabricated output."
        ),
    }


def execute_local_reconstruction_if_configured(
    state: dict[str, Any],
    repository: TreatyDataRepository | None = None,
) -> dict[str, Any]:
    """Run the deterministic engine only for an explicitly selected local provider.

    The deployed Service Bus path retains its existing pending state unless
    ``TREATY_DATA_PROVIDER`` is explicitly set to a local JSON provider.
    """

    provider = (
        os.getenv("DATA_PROVIDER")
        or os.getenv("TREATY_DATA_PROVIDER")
        or ""
    ).casefold()
    if repository is None and provider not in {"json", "local", "file"}:
        return state
    selected_repository = repository or create_repository(provider)
    result = ExposureReconstructionEngine(selected_repository).reconstruct(
        state["requestId"]
    )
    return _completed_reconstruction_state(state, result)


def _completed_reconstruction_state(
    state: dict[str, Any],
    result: ReconstructionResult,
) -> dict[str, Any]:
    completed = dict(state)
    completed.update(
        {
            "state": result.document["status"],
            "resultId": result.document["id"],
            "escalationCount": result.document["summary"][
                "escalationCount"
            ],
            "reason": (
                "Deterministic exposure reconstruction completed using the "
                "local JSON provider."
            ),
        }
    )
    return completed


def persist_reconstruction_result(
    container: Any,
    result: dict[str, Any],
) -> list[str]:
    """Persist an immutable result and mutable latest pointers for API reads."""

    treaty_id = _path_component(result["treatyId"])
    result_id = _path_component(result["resultId"])
    result_version = result["resultVersion"]
    blob_name = (
        f"exposure-reconstruction/{treaty_id}/results/"
        f"{result_version}-{result_id}.json"
    )
    serialized_result = json.dumps(
        result,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    )
    _upload_immutable_json(
        container.get_blob_client(blob_name), serialized_result
    )
    pointer = {
        "resultId": result["resultId"],
        "resultVersion": result_version,
        "blobName": blob_name,
        "updatedAt": result.get("completedAt") or result["createdAt"],
    }
    serialized_pointer = json.dumps(
        pointer,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    )
    pointer_names = [
        f"exposure-reconstruction/{treaty_id}/latest.json"
    ]
    submission_id = result.get("submissionId")
    if submission_id:
        submission_pointer = (
            "exposure-reconstruction/"
            f"{_path_component(submission_id)}/latest.json"
        )
        if submission_pointer not in pointer_names:
            pointer_names.append(submission_pointer)
    for pointer_name in pointer_names:
        container.get_blob_client(pointer_name).upload_blob(
            serialized_pointer,
            overwrite=True,
            content_settings=ContentSettings(
                content_type="application/json"
            ),
        )
    return [blob_name, *pointer_names]


def _upload_immutable_json(blob: Any, serialized: str) -> None:
    try:
        blob.upload_blob(
            serialized,
            overwrite=False,
            content_settings=ContentSettings(
                content_type="application/json"
            ),
        )
    except ResourceExistsError:
        existing = blob.download_blob().readall()
        existing_bytes = (
            existing.encode("utf-8")
            if isinstance(existing, str)
            else existing
        )
        if existing_bytes != serialized.encode("utf-8"):
            raise ReconstructionRequestError(
                "Existing reconstruction result differs from deterministic output"
            )


def _validate_contract(contract_name: str, value: object) -> None:
    schema_root = _schema_root()
    schemas = [
        json.loads(path.read_text(encoding="utf-8"))
        for path in sorted(schema_root.glob("*.schema.json"))
    ]
    registry = Registry().with_resources(
        [
            (schema["$id"], Resource.from_contents(schema))
            for schema in schemas
        ]
    )
    schema = next(
        schema
        for schema in schemas
        if schema["$id"].endswith(f"/{contract_name}.schema.json")
    )
    validator = Draft202012Validator(
        schema,
        registry=registry,
        format_checker=FormatChecker(),
    )
    errors = sorted(
        validator.iter_errors(value),
        key=lambda item: list(item.absolute_path),
    )
    if errors:
        details = "; ".join(
            f"{'.'.join(map(str, error.absolute_path)) or '$'}: {error.message}"
            for error in errors
        )
        raise ReconstructionRequestError(
            f"{contract_name} failed contract validation: {details}"
        )


def _schema_root() -> Path:
    configured = os.getenv("ATLAS_CONTRACTS_DIR")
    contracts_root = (
        Path(configured)
        if configured
        else Path(__file__).resolve().parents[4] / "contracts"
    )
    return contracts_root / "schemas" / "v1.0.0"


def _path_component(value: str) -> str:
    normalized = "".join(
        character
        if character.isalnum() or character in "._-"
        else "-"
        for character in value
    ).strip(".-")
    if not normalized:
        raise ReconstructionRequestError(
            "Identifier cannot be normalized for artifact storage"
        )
    return normalized[:128]
