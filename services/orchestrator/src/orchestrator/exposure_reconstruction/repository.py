from __future__ import annotations

import json
import os
from collections.abc import Callable, Iterable, Mapping
from copy import deepcopy
from pathlib import Path
from typing import Any, Protocol, runtime_checkable

from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry, Resource

Document = dict[str, Any]
DocumentValidator = Callable[[Mapping[str, Any]], None]


class RepositoryError(RuntimeError):
    """Raised when treaty data cannot be loaded or persisted safely."""


class DocumentNotFoundError(RepositoryError):
    pass


class DocumentValidationError(RepositoryError):
    pass


@runtime_checkable
class TreatyDataRepository(Protocol):
    def get_by_id(self, document_id: str) -> Document: ...

    def find_by_partition_and_doc_type(
        self, partition_key: str, doc_type: str
    ) -> list[Document]: ...

    def save(self, document: Mapping[str, Any]) -> Document: ...

    def getById(self, document_id: str) -> Document: ...

    def findByPartitionAndDocType(
        self, partition_key: str, doc_type: str
    ) -> list[Document]: ...

    def saveDocument(
        self,
        blob: Mapping[str, Any] | bytes,
        metadata: Mapping[str, Any] | None = None,
    ) -> Document: ...

    def getPricingAssumptions(self, version: str) -> Document: ...

    def getTechnicalPricingRequest(self, request_id: str) -> Document: ...

    def savePricingResult(self, result: Mapping[str, Any]) -> Document: ...

    def getClauseLibrary(self, version: str) -> Document: ...

    def getDraftingRules(self, version: str) -> Document: ...

    def getTermsDraftingRequest(self, request_id: str) -> Document: ...

    def saveTermsDraft(self, draft: Mapping[str, Any]) -> Document: ...

    def getGovernancePolicies(self, version: str) -> Document: ...

    def getApprovedRegister(self, version: str) -> Document: ...

    def getGovernanceAgentConfig(self) -> Document: ...

    def saveGovernanceState(self, state: Mapping[str, Any]) -> Document: ...


def _project_root() -> Path:
    return Path(__file__).resolve().parents[5]


class JsonFileTreatyDataRepository:
    """Read seed documents and persist generated run documents as JSON."""

    def __init__(
        self,
        data_seed_dir: str | Path | Iterable[str | Path] | None = None,
        data_runs_dir: str | Path | None = None,
        schema_dir: str | Path | None = None,
        *,
        validator: DocumentValidator | None = None,
    ) -> None:
        configured_seed = data_seed_dir or os.getenv("DATA_SEED_DIR")
        if configured_seed is None:
            seed_directories = [
                _project_root() / "exposure-reconstruction-data-seed",
                _project_root() / "technical-pricing-seed",
                _project_root() / "terms-drafting-seed",
                _project_root() / "model-governance-seed",
            ]
        elif isinstance(configured_seed, (str, Path)):
            seed_directories = [Path(configured_seed)]
        else:
            seed_directories = [Path(directory) for directory in configured_seed]
        self.data_seed_dirs = tuple(seed_directories)
        self.data_seed_dir = self.data_seed_dirs[0]
        self.data_runs_dir = Path(
            data_runs_dir
            or os.getenv("DATA_RUNS_DIR")
            or _project_root() / "data" / "runs"
        )
        self.schema_dir = Path(
            schema_dir
            or os.getenv("EXPOSURE_RECONSTRUCTION_SCHEMA_DIR")
            or _project_root() / "contracts" / "schemas" / "v1.1.0"
        )
        self._validator = validator or self._build_schema_validator()
        self._by_id: dict[str, Document] = {}
        self._by_partition_doc_type: dict[tuple[str, str], list[str]] = {}
        for directory in self.data_seed_dirs:
            self._load_directory(directory, required=True)
        self._load_directory(self.data_runs_dir, required=False)

    def _build_schema_validator(self) -> DocumentValidator:
        if not self.schema_dir.is_dir():
            raise DocumentValidationError(
                f"Schema directory does not exist: {self.schema_dir}"
            )
        schema_paths = sorted(self.schema_dir.glob("*.schema.json"))
        if not schema_paths:
            raise DocumentValidationError(
                f"No JSON Schemas found in {self.schema_dir}"
            )
        try:
            schemas = [
                json.loads(path.read_text(encoding="utf-8"))
                for path in schema_paths
            ]
            for schema in schemas:
                Draft202012Validator.check_schema(schema)
            identified = [
                schema for schema in schemas if isinstance(schema.get("$id"), str)
            ]
            registry = Registry().with_resources(
                (
                    schema["$id"],
                    Resource.from_contents(schema),
                )
                for schema in identified
            )
        except (OSError, KeyError, json.JSONDecodeError, Exception) as error:
            if isinstance(error, DocumentValidationError):
                raise
            raise DocumentValidationError(
                f"Invalid JSON Schema set in {self.schema_dir}: {error}"
            ) from error

        validators: dict[str, Draft202012Validator] = {}
        for path, schema in zip(schema_paths, schemas, strict=True):
            doc_type = (
                schema.get("properties", {})
                .get("docType", {})
                .get("const")
            )
            if isinstance(doc_type, str):
                if doc_type in validators:
                    raise DocumentValidationError(
                        f"Multiple schemas registered for docType {doc_type!r}"
                    )
                validators[doc_type] = Draft202012Validator(
                    schema,
                    registry=registry,
                    format_checker=FormatChecker(),
                )
        if not validators:
            raise DocumentValidationError(
                "Schemas must identify their document type with "
                "properties.docType.const"
            )

        def validate(document: Mapping[str, Any]) -> None:
            doc_type = document.get("docType")
            pricing_only = {
                "TechnicalPricingRequest",
                "PricingAssumptions",
                "TechnicalPricingResult",
                "TermsDraftingRequest",
                "ClauseLibrary",
                "DraftingRules",
                "TermsDraft",
                "GovernancePolicies",
                "ApprovedRegister",
                "GovernanceState",
                "GovernanceRecord",
            }
            is_pricing_auxiliary = (
                doc_type == "AgentConfig"
                and document.get("agentName")
                in {
                    "technical-pricing",
                    "terms-drafting",
                    "model-governance",
                }
            ) or (
                doc_type == "TestExpectations"
                and str(document.get("id", "")).startswith(
                    ("expected-pricing-", "expected-governance-")
                )
            )
            if doc_type in pricing_only or is_pricing_auxiliary:
                _validate_pricing_document(document)
                return
            validator = validators.get(doc_type) if isinstance(doc_type, str) else None
            if validator is None:
                raise DocumentValidationError(
                    f"No JSON Schema registered for docType {doc_type!r}"
                )
            errors = sorted(
                validator.iter_errors(document),
                key=lambda item: list(item.absolute_path),
            )
            if errors:
                details = "; ".join(
                    f"{'.'.join(map(str, error.absolute_path)) or '$'}: "
                    f"{error.message}"
                    for error in errors
                )
                raise DocumentValidationError(
                    f"{doc_type} failed JSON Schema validation: {details}"
                )

        return validate

    def _load_directory(self, directory: Path, *, required: bool) -> None:
        if not directory.exists():
            if required:
                raise RepositoryError(f"Data directory does not exist: {directory}")
            return
        if not directory.is_dir():
            raise RepositoryError(f"Data path is not a directory: {directory}")
        for path in sorted(directory.glob("*.json")):
            if path.name.endswith("_expected_terms_draft.json"):
                continue
            try:
                document = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError) as error:
                raise RepositoryError(f"Invalid JSON file {path}: {error}") from error
            if not isinstance(document, dict):
                raise RepositoryError(f"Root JSON value must be an object: {path}")
            try:
                self._validator(document)
                self._index(document)
            except (RepositoryError, DocumentValidationError):
                raise
            except Exception as error:
                raise DocumentValidationError(
                    f"Validation failed for {path}: {error}"
                ) from error

    def _index(self, document: Mapping[str, Any]) -> None:
        document_id = document.get("id")
        partition_key = document.get("partitionKey")
        doc_type = document.get("docType")
        if not all(
            isinstance(value, str) and value
            for value in (document_id, partition_key, doc_type)
        ):
            raise RepositoryError(
                "Every document requires non-empty id, partitionKey, and docType"
            )
        if document_id in self._by_id:
            raise RepositoryError(f"Duplicate document id: {document_id}")
        stored = deepcopy(dict(document))
        self._by_id[document_id] = stored
        self._by_partition_doc_type.setdefault(
            (partition_key, doc_type), []
        ).append(document_id)

    def get_by_id(self, document_id: str) -> Document:
        try:
            return deepcopy(self._by_id[document_id])
        except KeyError as error:
            raise DocumentNotFoundError(
                f"Document not found: {document_id}"
            ) from error

    def find_by_partition_and_doc_type(
        self, partition_key: str, doc_type: str
    ) -> list[Document]:
        return [
            deepcopy(self._by_id[document_id])
            for document_id in self._by_partition_doc_type.get(
                (partition_key, doc_type), []
            )
        ]

    def save(self, document: Mapping[str, Any]) -> Document:
        candidate = deepcopy(dict(document))
        self._validator(candidate)
        document_id = candidate.get("id")
        if not isinstance(document_id, str) or not document_id:
            raise RepositoryError("Saved document requires a non-empty id")
        existing = self._by_id.get(document_id)
        if existing is not None and existing != candidate:
            raise RepositoryError(
                f"Refusing to overwrite non-identical document: {document_id}"
            )
        if existing is None:
            self.data_runs_dir.mkdir(parents=True, exist_ok=True)
            target = self.data_runs_dir / f"{_safe_filename(document_id)}.json"
            temporary = target.with_suffix(".json.new")
            serialized = json.dumps(
                candidate,
                ensure_ascii=False,
                indent=2,
                sort_keys=True,
            )
            temporary.write_text(serialized + "\n", encoding="utf-8")
            temporary.replace(target)
            self._index(candidate)
        return deepcopy(candidate)

    def getById(self, document_id: str) -> Document:
        return self.get_by_id(document_id)

    def findByPartitionAndDocType(
        self, partition_key: str, doc_type: str
    ) -> list[Document]:
        return self.find_by_partition_and_doc_type(partition_key, doc_type)

    def saveDocument(
        self,
        blob: Mapping[str, Any] | bytes,
        metadata: Mapping[str, Any] | None = None,
    ) -> Document:
        if isinstance(blob, Mapping):
            if metadata is not None:
                raise DocumentValidationError(
                    "JSON document metadata must be part of the document"
                )
            return self.save(blob)
        if metadata is None:
            raise DocumentValidationError("Binary document requires metadata")
        document = deepcopy(dict(metadata))
        document_id = document.get("id")
        file_name = document.get("fileName")
        if not isinstance(document_id, str) or not document_id:
            raise DocumentValidationError(
                "Binary document metadata requires a non-empty id"
            )
        if not isinstance(file_name, str) or not file_name:
            raise DocumentValidationError(
                "Binary document metadata requires a non-empty fileName"
            )
        from hashlib import sha256

        digest = f"sha256:{sha256(blob).hexdigest()}"
        if document.get("contentHash") not in (None, digest):
            raise DocumentValidationError("Binary document hash mismatch")
        self.data_runs_dir.mkdir(parents=True, exist_ok=True)
        if Path(file_name).name != file_name:
            raise DocumentValidationError(
                "Binary document fileName must not contain a path"
            )
        target = self.data_runs_dir / file_name
        temporary = target.with_suffix(target.suffix + ".new")
        if target.exists() and target.read_bytes() != blob:
            raise RepositoryError(
                f"Refusing to overwrite non-identical binary document: "
                f"{document_id}"
            )
        temporary.write_bytes(blob)
        temporary.replace(target)
        document.update(
            contentHash=digest,
            sizeBytes=len(blob),
            path=str(target),
        )
        return document

    def getPricingAssumptions(self, version: str) -> Document:
        matches = [
            document
            for document in self._by_id.values()
            if document.get("docType") == "PricingAssumptions"
            and document.get("version") == version
        ]
        if len(matches) != 1:
            raise DocumentNotFoundError(
                f"Expected one PricingAssumptions version {version!r}, "
                f"found {len(matches)}"
            )
        return deepcopy(matches[0])

    def getTechnicalPricingRequest(self, request_id: str) -> Document:
        document = self.get_by_id(request_id)
        if document.get("docType") != "TechnicalPricingRequest":
            raise DocumentNotFoundError(
                f"{request_id} is not a TechnicalPricingRequest"
            )
        return document

    def savePricingResult(self, result: Mapping[str, Any]) -> Document:
        if result.get("docType") != "TechnicalPricingResult":
            raise DocumentValidationError(
                "savePricingResult requires a TechnicalPricingResult"
            )
        return self.save(result)

    def getClauseLibrary(self, version: str) -> Document:
        return self._get_versioned("ClauseLibrary", version)

    def getDraftingRules(self, version: str) -> Document:
        return self._get_versioned("DraftingRules", version)

    def getTermsDraftingRequest(self, request_id: str) -> Document:
        document = self.get_by_id(request_id)
        if document.get("docType") != "TermsDraftingRequest":
            raise DocumentNotFoundError(
                f"{request_id} is not a TermsDraftingRequest"
            )
        return document

    def saveTermsDraft(self, draft: Mapping[str, Any]) -> Document:
        if draft.get("docType") != "TermsDraft":
            raise DocumentValidationError(
                "saveTermsDraft requires a TermsDraft"
            )
        return self.save(draft)

    def getGovernancePolicies(self, version: str) -> Document:
        return self._get_versioned("GovernancePolicies", version)

    def getApprovedRegister(self, version: str) -> Document:
        return self._get_versioned("ApprovedRegister", version)

    def getGovernanceAgentConfig(self) -> Document:
        matches = [
            document
            for document in self._by_id.values()
            if document.get("docType") == "AgentConfig"
            and document.get("agentName") == "model-governance"
        ]
        if len(matches) != 1:
            raise DocumentNotFoundError(
                "Expected one model-governance AgentConfig, "
                f"found {len(matches)}"
            )
        return deepcopy(matches[0])

    def saveGovernanceState(self, state: Mapping[str, Any]) -> Document:
        if state.get("docType") not in {"GovernanceState", "GovernanceRecord"}:
            raise DocumentValidationError(
                "saveGovernanceState requires GovernanceState or GovernanceRecord"
            )
        return self.save(state)

    def _get_versioned(self, doc_type: str, version: str) -> Document:
        matches = [
            document
            for document in self._by_id.values()
            if document.get("docType") == doc_type
            and document.get("version") == version
        ]
        if len(matches) != 1:
            raise DocumentNotFoundError(
                f"Expected one {doc_type} version {version!r}, "
                f"found {len(matches)}"
            )
        return deepcopy(matches[0])


class CosmosTreatyDataRepository:
    """Interface-compatible placeholder for the future Cosmos implementation."""

    def __init__(self, *_: object, **__: object) -> None:
        pass

    def get_by_id(self, document_id: str) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")

    def find_by_partition_and_doc_type(
        self, partition_key: str, doc_type: str
    ) -> list[Document]:
        raise NotImplementedError("Cosmos repository is not implemented")

    def save(self, document: Mapping[str, Any]) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")

    def getById(self, document_id: str) -> Document:
        return self.get_by_id(document_id)

    def findByPartitionAndDocType(
        self, partition_key: str, doc_type: str
    ) -> list[Document]:
        return self.find_by_partition_and_doc_type(partition_key, doc_type)

    def saveDocument(
        self,
        blob: Mapping[str, Any] | bytes,
        metadata: Mapping[str, Any] | None = None,
    ) -> Document:
        if isinstance(blob, Mapping) and metadata is None:
            return self.save(blob)
        raise NotImplementedError("Cosmos repository is not implemented")

    def getPricingAssumptions(self, version: str) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")

    def getTechnicalPricingRequest(self, request_id: str) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")

    def savePricingResult(self, result: Mapping[str, Any]) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")

    def getClauseLibrary(self, version: str) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")

    def getDraftingRules(self, version: str) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")

    def getTermsDraftingRequest(self, request_id: str) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")

    def saveTermsDraft(self, draft: Mapping[str, Any]) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")

    def getGovernancePolicies(self, version: str) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")

    def getApprovedRegister(self, version: str) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")

    def getGovernanceAgentConfig(self) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")

    def saveGovernanceState(self, state: Mapping[str, Any]) -> Document:
        raise NotImplementedError("Cosmos repository is not implemented")


def create_repository(
    provider: str | None = None, **kwargs: Any
) -> TreatyDataRepository:
    selected = (
        provider
        or os.getenv("DATA_PROVIDER")
        or os.getenv("TREATY_DATA_PROVIDER")
        or "json"
    ).casefold()
    if selected in {"json", "local", "file"}:
        return JsonFileTreatyDataRepository(**kwargs)
    if selected == "cosmos":
        return CosmosTreatyDataRepository(**kwargs)
    raise RepositoryError(f"Unsupported treaty data provider: {selected}")


def _safe_filename(value: str) -> str:
    safe = "".join(
        character if character.isalnum() or character in "._-" else "-"
        for character in value
    ).strip(".-")
    if not safe:
        raise RepositoryError("Document id cannot be used as a filename")
    return safe[:180]


def _validate_pricing_document(document: Mapping[str, Any]) -> None:
    required = {"id", "docType", "partitionKey"}
    missing = required - set(document)
    if missing:
        raise DocumentValidationError(
            f"{document.get('docType')} missing required fields: {sorted(missing)}"
        )
    doc_type = document["docType"]
    type_required = {
        "TechnicalPricingRequest": {
            "requestId", "treatyId", "createdAt", "pricingAssumptionsRef",
        },
        "PricingAssumptions": {"version", "approvedBy", "effectiveFrom"},
        "TechnicalPricingResult": {
            "resultId", "resultVersion", "requestId", "status",
        },
    }.get(str(doc_type), set())
    missing = type_required - set(document)
    if missing:
        raise DocumentValidationError(
            f"{doc_type} missing required fields: {sorted(missing)}"
        )
