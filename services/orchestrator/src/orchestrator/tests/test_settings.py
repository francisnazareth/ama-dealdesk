import os
import unittest
from unittest.mock import patch

from settings import Settings


class SettingsTests(unittest.TestCase):
    def test_loads_required_environment(self) -> None:
        environment = {
            "FOUNDRY_PROJECT_ENDPOINT": (
                "https://example.services.ai.azure.com/api/projects/underwriting/"
            ),
            "FOUNDRY_MODEL_DEPLOYMENT_NAME": "underwriting-model",
        }

        with patch.dict(os.environ, environment, clear=True):
            settings = Settings.from_environment()

        self.assertEqual(
            settings.project_endpoint,
            "https://example.services.ai.azure.com/api/projects/underwriting",
        )
        self.assertEqual(settings.model_deployment_name, "underwriting-model")

    def test_rejects_missing_project_endpoint(self) -> None:
        with patch.dict(
            os.environ,
            {"FOUNDRY_MODEL_DEPLOYMENT_NAME": "underwriting-model"},
            clear=True,
        ):
            with self.assertRaisesRegex(RuntimeError, "FOUNDRY_PROJECT_ENDPOINT"):
                Settings.from_environment()

    def test_rejects_missing_model_deployment(self) -> None:
        with patch.dict(
            os.environ,
            {
                "FOUNDRY_PROJECT_ENDPOINT": (
                    "https://example.services.ai.azure.com/api/projects/underwriting"
                )
            },
            clear=True,
        ):
            with self.assertRaisesRegex(
                RuntimeError, "FOUNDRY_MODEL_DEPLOYMENT_NAME"
            ):
                Settings.from_environment()

    def test_rejects_invalid_project_endpoints(self) -> None:
        invalid_endpoints = [
            "http://example.services.ai.azure.com/api/projects/underwriting",
            "https://example.services.ai.azure.com/not-a-project",
            "not-a-url",
        ]

        for endpoint in invalid_endpoints:
            with self.subTest(endpoint=endpoint):
                with patch.dict(
                    os.environ,
                    {
                        "FOUNDRY_PROJECT_ENDPOINT": endpoint,
                        "FOUNDRY_MODEL_DEPLOYMENT_NAME": "underwriting-model",
                    },
                    clear=True,
                ):
                    with self.assertRaisesRegex(
                        RuntimeError, "FOUNDRY_PROJECT_ENDPOINT"
                    ):
                        Settings.from_environment()


if __name__ == "__main__":
    unittest.main()
