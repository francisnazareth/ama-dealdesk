import os
from dataclasses import dataclass
from urllib.parse import urlparse


@dataclass(frozen=True)
class Settings:
    project_endpoint: str
    model_deployment_name: str

    @classmethod
    def from_environment(cls) -> "Settings":
        project_endpoint = _required_environment_variable("FOUNDRY_PROJECT_ENDPOINT")
        model_deployment_name = _required_environment_variable(
            "FOUNDRY_MODEL_DEPLOYMENT_NAME"
        )
        _validate_project_endpoint(project_endpoint)
        return cls(
            project_endpoint=project_endpoint.rstrip("/"),
            model_deployment_name=model_deployment_name,
        )


def _required_environment_variable(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"{name} must be set to a non-empty value.")
    return value


def _validate_project_endpoint(endpoint: str) -> None:
    parsed = urlparse(endpoint)
    if parsed.scheme != "https" or not parsed.netloc:
        raise RuntimeError(
            "FOUNDRY_PROJECT_ENDPOINT must be an absolute HTTPS endpoint."
        )
    if "/api/projects/" not in parsed.path:
        raise RuntimeError(
            "FOUNDRY_PROJECT_ENDPOINT must identify a Microsoft Foundry project."
        )
