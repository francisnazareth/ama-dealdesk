import os
import re
from collections.abc import Mapping
from dataclasses import dataclass
from urllib.parse import urlparse


@dataclass(frozen=True)
class SearchSettings:
    endpoint: str
    index_name: str
    openai_endpoint: str
    embedding_deployment: str
    embedding_dimensions: int

    @classmethod
    def from_environment(cls, environment: Mapping[str, str] | None = None) -> "SearchSettings":
        source = os.environ if environment is None else environment
        endpoint = _required("AZURE_SEARCH_ENDPOINT", source).rstrip("/")
        openai_endpoint = _required("AZURE_OPENAI_ENDPOINT", source).rstrip("/")
        _validate_https_url("AZURE_SEARCH_ENDPOINT", endpoint)
        _validate_https_url("AZURE_OPENAI_ENDPOINT", openai_endpoint)
        parsed_openai = urlparse(openai_endpoint)
        if parsed_openai.path not in {"", "/openai", "/openai/v1"} or parsed_openai.query or parsed_openai.fragment:
            raise RuntimeError(
                "AZURE_OPENAI_ENDPOINT must be the resource root or its /openai/v1 endpoint, without a query or fragment."
            )
        openai_endpoint = parsed_openai._replace(path="").geturl()
        index_name = source.get("AZURE_SEARCH_INDEX", "atlas-submissions").strip()
        if "--" in index_name or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,126}[a-z0-9]|[a-z0-9]", index_name):
            raise RuntimeError("AZURE_SEARCH_INDEX must be a valid lowercase Search index name.")
        return cls(
            endpoint=endpoint,
            index_name=index_name,
            openai_endpoint=openai_endpoint,
            embedding_deployment=_required("AZURE_OPENAI_EMBEDDING_DEPLOYMENT", source),
            embedding_dimensions=_positive_int("EMBEDDING_DIMENSIONS", 1536, source),
        )


@dataclass(frozen=True)
class Settings:
    project_endpoint: str
    model_deployment_name: str
    service_bus_namespace_fqdn: str
    input_queue_name: str
    output_queue_name: str
    storage_blob_endpoint: str
    output_container_name: str
    document_intelligence_endpoint: str
    max_compressed_bytes: int
    max_expanded_bytes: int
    max_files: int
    model_max_characters: int
    port: int

    @classmethod
    def from_environment(cls) -> "Settings":
        project_endpoint = _required("FOUNDRY_PROJECT_ENDPOINT").rstrip("/")
        storage_blob_endpoint = _required("STORAGE_BLOB_ENDPOINT").rstrip("/")
        document_intelligence_endpoint = _required(
            "DOCUMENT_INTELLIGENCE_ENDPOINT"
        ).rstrip("/")
        service_bus_namespace_fqdn = _required(
            "SERVICE_BUS_NAMESPACE_FQDN"
        ).lower()

        _validate_https_url("FOUNDRY_PROJECT_ENDPOINT", project_endpoint)
        if "/api/projects/" not in urlparse(project_endpoint).path:
            raise RuntimeError(
                "FOUNDRY_PROJECT_ENDPOINT must identify a Microsoft Foundry project."
            )
        _validate_https_url("STORAGE_BLOB_ENDPOINT", storage_blob_endpoint)
        _validate_https_url(
            "DOCUMENT_INTELLIGENCE_ENDPOINT", document_intelligence_endpoint
        )
        if (
            "://" in service_bus_namespace_fqdn
            or not service_bus_namespace_fqdn.endswith(".servicebus.windows.net")
        ):
            raise RuntimeError(
                "SERVICE_BUS_NAMESPACE_FQDN must be a bare Service Bus namespace FQDN."
            )

        return cls(
            project_endpoint=project_endpoint,
            model_deployment_name=_required("FOUNDRY_MODEL_DEPLOYMENT_NAME"),
            service_bus_namespace_fqdn=service_bus_namespace_fqdn,
            input_queue_name=_required("SERVICE_BUS_INPUT_QUEUE_NAME"),
            output_queue_name=_required("SERVICE_BUS_OUTPUT_QUEUE_NAME"),
            storage_blob_endpoint=storage_blob_endpoint,
            output_container_name=_required("INTAKE_OUTPUT_CONTAINER_NAME"),
            document_intelligence_endpoint=document_intelligence_endpoint,
            max_compressed_bytes=_positive_int("INTAKE_MAX_COMPRESSED_MB", 100)
            * 1024
            * 1024,
            max_expanded_bytes=_positive_int("INTAKE_MAX_EXPANDED_MB", 200)
            * 1024
            * 1024,
            max_files=_positive_int("INTAKE_MAX_FILES", 10),
            model_max_characters=_positive_int(
                "INTAKE_MODEL_MAX_CHARACTERS", 150_000
            ),
            port=_positive_int("PORT", 8089),
        )


def _required(name: str, environment: Mapping[str, str] | None = None) -> str:
    source = os.environ if environment is None else environment
    value = source.get(name, "").strip()
    if not value:
        raise RuntimeError(f"{name} must be set to a non-empty value.")
    return value


def _positive_int(name: str, default: int, environment: Mapping[str, str] | None = None) -> int:
    source = os.environ if environment is None else environment
    raw_value = source.get(name, str(default)).strip()
    try:
        value = int(raw_value)
    except ValueError as error:
        raise RuntimeError(f"{name} must be an integer.") from error
    if value <= 0:
        raise RuntimeError(f"{name} must be greater than zero.")
    return value


def _validate_https_url(name: str, value: str) -> None:
    parsed = urlparse(value)
    if parsed.scheme != "https" or not parsed.netloc:
        raise RuntimeError(f"{name} must be an absolute HTTPS endpoint.")
