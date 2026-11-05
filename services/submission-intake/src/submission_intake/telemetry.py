import logging
import os

from agent_framework.observability import configure_otel_providers
from azure.monitor.opentelemetry import configure_azure_monitor

LOGGER_NAME = "atlas.submission_intake"


def configure_telemetry() -> logging.Logger:
    if os.getenv("APPLICATIONINSIGHTS_CONNECTION_STRING"):
        configure_azure_monitor(logger_name=LOGGER_NAME)
    elif os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT"):
        configure_otel_providers(
            vs_code_extension_port=4317,
            enable_sensitive_data=False,
        )

    logger = logging.getLogger(LOGGER_NAME)
    logger.setLevel(logging.INFO)
    return logger
