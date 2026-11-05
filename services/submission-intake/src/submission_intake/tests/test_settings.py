import os
import unittest
from unittest.mock import patch

from settings import Settings


VALID_ENVIRONMENT = {
    "FOUNDRY_PROJECT_ENDPOINT": (
        "https://example.services.ai.azure.com/api/projects/atlas"
    ),
    "FOUNDRY_MODEL_DEPLOYMENT_NAME": "gpt-test",
    "SERVICE_BUS_NAMESPACE_FQDN": "atlas.servicebus.windows.net",
    "SERVICE_BUS_INPUT_QUEUE_NAME": "submission-intake",
    "SERVICE_BUS_OUTPUT_QUEUE_NAME": "agent-results",
    "STORAGE_BLOB_ENDPOINT": "https://storage.blob.core.windows.net",
    "INTAKE_OUTPUT_CONTAINER_NAME": "intake-results",
    "DOCUMENT_INTELLIGENCE_ENDPOINT": (
        "https://documents.cognitiveservices.azure.com"
    ),
}


class SettingsTests(unittest.TestCase):
    def test_loads_confirmed_limits(self) -> None:
        environment = {
            **VALID_ENVIRONMENT,
            "INTAKE_MAX_COMPRESSED_MB": "100",
            "INTAKE_MAX_EXPANDED_MB": "200",
            "INTAKE_MAX_FILES": "10",
        }

        with patch.dict(os.environ, environment, clear=True):
            settings = Settings.from_environment()

        self.assertEqual(settings.max_compressed_bytes, 100 * 1024 * 1024)
        self.assertEqual(settings.max_expanded_bytes, 200 * 1024 * 1024)
        self.assertEqual(settings.max_files, 10)

    def test_rejects_service_bus_url_instead_of_fqdn(self) -> None:
        environment = {
            **VALID_ENVIRONMENT,
            "SERVICE_BUS_NAMESPACE_FQDN": (
                "https://atlas.servicebus.windows.net"
            ),
        }

        with patch.dict(os.environ, environment, clear=True):
            with self.assertRaisesRegex(RuntimeError, "bare Service Bus"):
                Settings.from_environment()

    def test_rejects_non_positive_limits(self) -> None:
        environment = {**VALID_ENVIRONMENT, "INTAKE_MAX_FILES": "0"}

        with patch.dict(os.environ, environment, clear=True):
            with self.assertRaisesRegex(RuntimeError, "greater than zero"):
                Settings.from_environment()


if __name__ == "__main__":
    unittest.main()
