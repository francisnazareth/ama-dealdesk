from __future__ import annotations

import json
import os
from collections.abc import Callable, Mapping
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

    def saveDocument(self, document: Mapping[str, Any]) -> Document: ...


def _project_root() -> Path:
    return Path(__file__).resolve().parents[5]


class JsonFileTreatyDataRepository:
    """Read seed documents and persist generated run documents as JSON."""

    def __init__(
        self,
        data_seed_dir: str | Path | None = None,
        data_runs_dir: str | Path | None = None,
        schema_dir: str | Path | None = None,
        *,
        validator: DocumentValidator | None = None,
    ) -> None:
        self.data_seed_dir = Path(
            data_seed_dir
            or os.getenv("DATA_SEED_DIR")
            or _project_root() / "exposure-reconstruction-data-seed"
        )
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
        self._load_directory(self.data_seed_dir, required=True)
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

    def saveDocument(self, document: Mapping[str, Any]) -> Document:
        return self.save(document)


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

    def saveDocument(self, document: Mapping[str, Any]) -> Document:
        return self.save(document)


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
