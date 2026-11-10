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
from exposure_reconstruction.live import materialize_handoff
from exposure_reconstruction.engine import ReconstructionError
from exposure_reconstruction.repository import (
    DocumentValidationError,
)
from technical_pricing.engine import PricingPreconditionError, TechnicalPricingEngine
from terms_drafting.engine import (
    DraftingPreconditionError,
    TermsDraftingEngine,
    render_docx_bytes,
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
        provider = (
            os.getenv("DATA_PROVIDER") or os.getenv("TREATY_DATA_PROVIDER") or ""
        ).casefold()
        if provider == "cosmos":
            return self._process_cosmos(envelope)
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

    def _download(self, reference: dict[str, Any]) -> bytes:
        parsed = urlparse(reference["uri"])
        configured = urlparse(self._settings.storage_blob_endpoint)
        if (
            parsed.scheme != "https"
            or parsed.netloc.casefold() != configured.netloc.casefold()
            or parsed.username or parsed.password or parsed.fragment
            or not parsed.path.startswith(configured.path.rstrip("/") + "/")
        ):
            raise ReconstructionRequestError(
                "Artifact reference must use the configured HTTPS Blob endpoint"
            )
        content = BlobClient.from_blob_url(
            reference["uri"], credential=self._credential,
        ).download_blob(max_concurrency=1).readall()
        if hashlib.sha256(content).hexdigest() != reference["sha256"]:
            raise ReconstructionRequestError("Artifact failed exact SHA-256 verification")
        return content

    def _process_cosmos(self, envelope: dict[str, Any]) -> dict[str, Any]:
        payload = envelope["payload"]
        reference = payload["request"]
        agent = payload["nextAgent"]
        expected = {
            "exposure-reconstruction": (
                "treaty.orchestration.started", "exposure-reconstruction-request",
                "ExposureReconstructionRequest",
            ),
            "technical-pricing": (
                "technical.pricing.requested", "technical-pricing-request",
                "TechnicalPricingRequest",
            ),
            "terms-drafting": (
                "terms.drafting.requested", "terms-drafting-request",
                "TermsDraftingRequest",
            ),
        }.get(agent)
        if (
            expected is None or (
                envelope["messageType"] != expected[0]
                and not (agent == "exposure-reconstruction"
                         and envelope["messageType"] == "exposure.reconstruction.requested")
            )
            or reference["schemaName"] != expected[1]
            or reference["schemaVersion"] != "1.0.0"
        ):
            raise ReconstructionRequestError("Message type, agent, and request contract disagree")
        content = self._download(reference)
        request = json.loads(content)
        if not isinstance(request, dict):
            raise ReconstructionRequestError("Request JSON must be an object")
        request_id = request.get("requestId")
        if (
            request_id != reference["artifactId"]
            or request.get("submissionId") != payload["submissionId"]
            or request.get("treatyId") != payload["treatyId"]
            or request.get("correlationId") != envelope["correlationId"]
        ):
            raise ReconstructionRequestError("Envelope and request identities disagree")
        state = {
            "schemaVersion": "1.0.0", "orchestrationId": envelope["messageId"],
            "submissionId": payload["submissionId"], "treatyId": payload["treatyId"],
            "requestId": request_id, "nextAgent": agent,
            "receivedAt": envelope["sentAt"], "requestSha256": reference["sha256"],
        }
        state_name = (
            f"orchestration/{_path_component(payload['submissionId'])}/"
            f"{_path_component(envelope['messageId'])}.json"
        )
        state_blob = self._output.get_blob_client(state_name)
        if state_blob.exists():
            previous = json.loads(state_blob.download_blob().readall())
            if previous.get("requestSha256") != reference["sha256"]:
                raise ReconstructionRequestError("Orchestration identity reused for a different request")
            if previous.get("executionComplete"):
                return previous
        artifacts: dict[str, dict[str, Any]] = {}
        if agent == "exposure-reconstruction":
            validated = validate_and_build_pending_state(envelope, content)
            state.update({key: value for key, value in validated.items()
                          if key not in {"state", "reason"}})
            contracts = {
                "treatyTerms": "treaty-terms", "exposure": "canonical-exposure",
                "lossHistory": "loss-history", "catModelResults": "cat-model-results",
            }
            if "supportingEvidence" in request["inputs"]:
                contracts["supportingEvidence"] = "supporting-evidence"
            # Verify every live artifact before consulting any source data.
            downloaded = {
                key: self._download(request["inputs"][key]) for key in contracts
            }
            for key, name in contracts.items():
                artifact_reference = request["inputs"][key]
                document = json.loads(downloaded[key])
                schema_version = artifact_reference["schemaVersion"]
                supported_versions = (
                    {"1.6.0", "1.8.0"} if key == "supportingEvidence" else {"1.0.0", "1.6.0"}
                )
                if (
                    artifact_reference["schemaName"] != name
                    or schema_version not in supported_versions
                    or document.get("schemaVersion") != schema_version
                ):
                    raise ReconstructionRequestError(f"{key} reference contract mismatch")
                _validate_contract(name, document, schema_version=schema_version)
                if document["submissionId"] != request["submissionId"]:
                    raise ReconstructionRequestError(f"{key} submissionId mismatch")
                artifacts[key] = document
        try:
            context = request.get("referenceContext", {})
            if context.get("treatyId", request["treatyId"]) != request["treatyId"]:
                raise DocumentValidationError("referenceContext treatyId disagrees with request")
            repository = create_repository(
                "cosmos", credential=self._credential,
                scenario_id=context.get("scenarioId"),
                treaty_lineage_id=context.get("treatyLineageId") or request.get("treatyLineageId"),
                treaty_id=request["treatyId"],
            )
            if agent == "exposure-reconstruction":
                materialize_handoff(repository, request, artifacts)
                reconstruction = ExposureReconstructionEngine(repository).reconstruct(request_id)
                persist_reconstruction_result(self._output, reconstruction.document)
                state = _completed_reconstruction_state(state, reconstruction)
                result = reconstruction.document
            else:
                if request.get("docType") != expected[2] or request.get("id") != request_id:
                    raise ReconstructionRequestError("Request domain type or id mismatch")
                repository.validate_document(request)
                if repository.get_runtime_by_id(request_id) != request:
                    raise ReconstructionRequestError(
                        "Uploaded request differs from immutable Cosmos runtime request"
                    )
                if agent == "technical-pricing":
                    result = TechnicalPricingEngine(
                        repository, strict_errors=True,
                    ).price(request_id).document
                else:
                    result = TermsDraftingEngine(
                        repository, live_identity=True,
                    ).draft(request_id).document
                persist_stage_result(
                    self._output, agent, result, request, repository,
                )
                state.update(state=result["status"], resultId=result["id"])
            state.update(
                reason="Deterministic workflow executed against verified live Cosmos inputs.",
                executionComplete=not result["status"].startswith(("BLOCKED", "ERROR")),
            )
            if result["status"].startswith("BLOCKED"):
                state.update(
                    state="blocked",
                    reason="; ".join(result.get("preconditionFailures") or result.get("reasons") or [
                        result["status"]
                    ]),
                )
        except (
            DocumentNotFoundError, DocumentValidationError, ReconstructionError,
            PricingPreconditionError, DraftingPreconditionError,
        ) as error:
            self._logger.warning("Cosmos %s blocked: %s", agent, error)
            state.update(state="blocked", reason=str(error), executionComplete=False)
        except Exception as error:
            state.update(
                state="failed", reason=f"{agent} execution failed: {type(error).__name__}: {error}",
                executionComplete=False,
            )
            self._persist_cosmos_state(state_blob, state_name, state)
            raise
        self._persist_cosmos_state(state_blob, state_name, state)
        return state

    def _persist_cosmos_state(
        self, latest: Any, state_name: str, state: dict[str, Any],
    ) -> None:
        serialized = json.dumps(state, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        digest = hashlib.sha256(serialized.encode()).hexdigest()
        _upload_immutable_json(
            self._output.get_blob_client(f"{state_name[:-5]}/snapshots/{digest}.json"),
            serialized,
        )
        latest.upload_blob(
            serialized, overwrite=True,
            content_settings=ContentSettings(content_type="application/json"),
        )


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
    *,
    credential: Any = None,
) -> dict[str, Any]:
    """Run a materialized request for an explicitly configured provider."""

    provider = (
        os.getenv("DATA_PROVIDER")
        or os.getenv("TREATY_DATA_PROVIDER")
        or ""
    ).casefold()
    if repository is None and provider not in {"json", "local", "file", "cosmos"}:
        return state
    options: dict[str, Any] = {}
    if provider == "cosmos":
        context = state.get("referenceContext", {})
        options = {
            "credential": credential,
            "scenario_id": context.get("scenarioId"),
            "treaty_lineage_id": context.get("treatyLineageId") or state.get("treatyLineageId"),
            "treaty_id": state.get("treatyId"),
        }
    selected_repository = repository or create_repository(provider, **options)
    result = ExposureReconstructionEngine(selected_repository).reconstruct(
        state["requestId"]
    )
    completed = _completed_reconstruction_state(state, result)
    if provider == "cosmos":
        completed["reason"] = "Deterministic exposure reconstruction executed against Cosmos inputs."
    return completed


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


def persist_stage_result(
    container: Any,
    agent: str,
    result: dict[str, Any],
    request: dict[str, Any],
    repository: TreatyDataRepository,
) -> list[str]:
    treaty = _path_component(result["treatyId"])
    result_id = _path_component(result["id"])
    if agent == "technical-pricing":
        version = result["resultVersion"]
        blob_name = f"technical-pricing/{treaty}/results/{version}-{result_id}.json"
        pointer = {"resultId": result["id"], "resultVersion": version}
    else:
        version = result["draftVersion"]
        blob_name = (
            f"terms-drafting/{treaty}/drafts/"
            f"{_path_component(version.replace('.', '-'))}-{result_id}.json"
        )
        pointer = {"draftId": result["id"], "draftVersion": version}
        if result.get("documentId") and result.get("document"):
            terms = repository.get_by_id(request["treatyTermsRef"])
            content = render_docx_bytes(result, terms)
            if f"sha256:{hashlib.sha256(content).hexdigest()}" != result["documentHash"]:
                raise ReconstructionRequestError("DOCX bytes differ from immutable draft hash")
            document_blob = container.get_blob_client(
                f"terms-drafting/{treaty}/documents/"
                f"{_path_component(result['documentId'])}.docx"
            )
            try:
                document_blob.upload_blob(
                    content, overwrite=False,
                    content_settings=ContentSettings(
                        content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    ),
                )
            except ResourceExistsError:
                if document_blob.download_blob().readall() != content:
                    raise ReconstructionRequestError("Existing DOCX differs from immutable draft")
    serialized = json.dumps(result, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    _upload_immutable_json(container.get_blob_client(blob_name), serialized)
    pointer.update(
        blobName=blob_name,
        updatedAt=result.get("completedAt") or result.get("createdAt") or request["createdAt"],
    )
    serialized_pointer = json.dumps(pointer, separators=(",", ":"), sort_keys=True)
    paths = [blob_name]
    for reference_id in dict.fromkeys((
        result["treatyId"], request["submissionId"], request["requestId"], result["id"],
    )):
        path = f"{agent}/{_path_component(reference_id)}/latest.json"
        container.get_blob_client(path).upload_blob(
            serialized_pointer, overwrite=True,
            content_settings=ContentSettings(content_type="application/json"),
        )
        paths.append(path)
    if agent == "terms-drafting" and result.get("documentId"):
        repository.discard_transient_document(
            result["documentId"], result["document"]["fileName"],
        )
    return paths


def _validate_contract(
    contract_name: str, value: object, *, schema_version: str = "1.0.0",
) -> None:
    if schema_version not in {"1.0.0", "1.6.0"} and not (
        contract_name == "supporting-evidence" and schema_version == "1.8.0"
    ):
        raise ReconstructionRequestError(
            f"Unsupported normalized contract version: {schema_version}"
        )
    schema_root = _schema_root(schema_version)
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
    schema_file = (
        "supporting-evidence-intake"
        if contract_name == "supporting-evidence" else contract_name
    )
    schema = next(
        (schema for schema in schemas
         if schema["$id"].endswith(f"/{schema_file}.schema.json")),
        None,
    )
    if schema is None:
        raise ReconstructionRequestError(
            f"Missing normalized contract schema: {contract_name}/{schema_version}"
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


def _schema_root(schema_version: str = "1.0.0") -> Path:
    configured = os.getenv("ATLAS_CONTRACTS_DIR")
    contracts_root = (
        Path(configured)
        if configured
        else Path(__file__).resolve().parents[4] / "contracts"
    )
    return contracts_root / "schemas" / f"v{schema_version}"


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
