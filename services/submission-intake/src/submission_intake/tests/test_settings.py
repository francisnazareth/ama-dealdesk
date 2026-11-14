import os
import unittest
from unittest.mock import patch

from settings import SearchSettings, Settings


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


class SearchSettingsTests(unittest.TestCase):
    environment = {
        "AZURE_SEARCH_ENDPOINT": "https://atlas.search.windows.net/",
        "AZURE_OPENAI_ENDPOINT": "https://atlas.openai.azure.com/",
        "AZURE_OPENAI_EMBEDDING_DEPLOYMENT": "embed-3-small",
    }

    def test_defaults_and_custom_dimensions(self) -> None:
        with patch.dict(os.environ, self.environment, clear=True):
            result = SearchSettings.from_environment()
        self.assertEqual(result.index_name, "atlas-submissions")
        self.assertEqual(result.embedding_dimensions, 1536)
        self.assertEqual(result.endpoint, "https://atlas.search.windows.net")
        with patch.dict(os.environ, {**self.environment, "EMBEDDING_DIMENSIONS": "3072"}, clear=True):
            self.assertEqual(SearchSettings.from_environment().embedding_dimensions, 3072)

    def test_missing_settings_name_the_missing_setting(self) -> None:
        for name in self.environment:
            with self.subTest(name=name):
                env = {key: value for key, value in self.environment.items() if key != name}
                with patch.dict(os.environ, env, clear=True):
                    with self.assertRaisesRegex(RuntimeError, name):
                        SearchSettings.from_environment()

    def test_normalizes_the_configured_openai_v1_endpoint_for_the_azure_sdk(self) -> None:
        for suffix in ["", "/", "/openai", "/openai/v1/"]:
            settings = SearchSettings.from_environment({
                **self.environment,
                "AZURE_OPENAI_ENDPOINT": "https://atlas.openai.azure.com" + suffix,
            })
            self.assertEqual(settings.openai_endpoint, "https://atlas.openai.azure.com")

    def test_invalid_endpoints_index_and_dimensions(self) -> None:
        for name, value in [
            ("AZURE_SEARCH_ENDPOINT", "http://atlas.search.windows.net"),
            ("AZURE_OPENAI_ENDPOINT", "not-a-url"),
            ("AZURE_OPENAI_ENDPOINT", "https://atlas.openai.azure.com/openai/v1/embeddings"),
            ("AZURE_OPENAI_ENDPOINT", "https://atlas.openai.azure.com/?api-version=bad"),
            ("AZURE_SEARCH_INDEX", ""),
            ("AZURE_SEARCH_INDEX", "Invalid Index"),
            ("AZURE_SEARCH_INDEX", "double--dash"),
            ("EMBEDDING_DIMENSIONS", "0"),
            ("EMBEDDING_DIMENSIONS", "not-a-number"),
        ]:
            with self.subTest(name=name, value=value):
                with patch.dict(os.environ, {**self.environment, name: value}, clear=True):
                    with self.assertRaisesRegex(RuntimeError, name):
                        SearchSettings.from_environment()


if __name__ == "__main__":
    unittest.main()
