import logging
import os

from azure.monitor.opentelemetry import configure_azure_monitor

LOGGER_NAME = "atlas.orchestrator"


def configure_telemetry() -> logging.Logger:
    if os.getenv("APPLICATIONINSIGHTS_CONNECTION_STRING"):
        configure_azure_monitor(logger_name=LOGGER_NAME)

    logger = logging.getLogger(LOGGER_NAME)
    logger.setLevel(logging.INFO)
    return logger
