import asyncio
import json
import logging
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from azure.core.exceptions import ClientAuthenticationError, ResourceNotFoundError

from health import create_cosmos_readiness_check, create_model_health_handler, live


class HealthTests(unittest.TestCase):
    def setUp(self) -> None:
        self.logger = logging.getLogger("test.health")

    def test_live_returns_without_invoking_a_model(self) -> None:
        response = live(None)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(json.loads(response.body), {"status": "live"})

    def test_model_health_returns_the_foundry_response(self) -> None:
        agent = SimpleNamespace(
            run=AsyncMock(return_value=SimpleNamespace(text='{"treaty_id":"HEALTH-CHECK"}'))
        )
        handler = create_model_health_handler(agent, "gpt-6.1-sol", self.logger)

        response = asyncio.run(handler(None))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            json.loads(response.body),
            {
                "status": "healthy",
                "model": "gpt-6.1-sol",
                "response": '{"treaty_id":"HEALTH-CHECK"}',
            },
        )
        agent.run.assert_awaited_once()

    def test_model_health_rejects_an_empty_response(self) -> None:
        agent = SimpleNamespace(run=AsyncMock(return_value=SimpleNamespace(text="  ")))
        handler = create_model_health_handler(agent, "gpt-6.1-sol", self.logger)

        response = asyncio.run(handler(None))

        self.assertEqual(response.status_code, 503)
        self.assertEqual(json.loads(response.body)["error"], "empty_model_response")

    def test_cosmos_readiness_uses_existing_credential_and_reads_container(self) -> None:
        credential = object()
        container = Mock()
        with patch(
            "exposure_reconstruction.repository.get_cosmos_container",
            return_value=container,
        ) as get_container:
            create_cosmos_readiness_check(credential)()
        get_container.assert_called_once_with(credential)
        container.read.assert_called_once_with()

    def test_health_checks_cosmos_before_model(self) -> None:
        agent = SimpleNamespace(run=AsyncMock(return_value=SimpleNamespace(text="ready")))
        readiness = Mock()
        handler = create_model_health_handler(
            agent, "model", self.logger, readiness_check=readiness,
        )
        response = asyncio.run(handler(None))
        self.assertEqual(response.status_code, 200)
        readiness.assert_called_once_with()
        agent.run.assert_awaited_once()

    def test_unavailable_or_forbidden_cosmos_fails_readiness(self) -> None:
        for error in (
            ResourceNotFoundError("database unavailable"),
            ClientAuthenticationError("container forbidden"),
            TimeoutError("container read timeout"),
        ):
            with self.subTest(error=type(error).__name__):
                agent = SimpleNamespace(run=AsyncMock())
                handler = create_model_health_handler(
                    agent, "model", self.logger,
                    readiness_check=Mock(side_effect=error),
                )
                response = asyncio.run(handler(None))
                self.assertEqual(response.status_code, 503)
                self.assertEqual(
                    json.loads(response.body),
                    {"status": "unhealthy", "error": "cosmos_unavailable"},
                )
                agent.run.assert_not_awaited()

    def test_startup_refuses_to_launch_consumer_when_cosmos_is_unavailable(self) -> None:
        import main

        credential = Mock()
        with (
            patch.dict("os.environ", {"DATA_PROVIDER": "cosmos"}),
            patch.object(main.Settings, "from_environment", return_value=SimpleNamespace()),
            patch.object(main, "create_agent"),
            patch.object(main, "DefaultAzureCredential", return_value=credential),
            patch.object(
                main, "create_cosmos_readiness_check",
                return_value=Mock(side_effect=ResourceNotFoundError("missing container")),
            ) as create_check,
            patch.object(main, "ReconstructionConsumer") as consumer,
            patch.object(main, "create_server") as server,
        ):
            with self.assertRaises(ResourceNotFoundError):
                main.main()
        create_check.assert_called_once_with(credential)
        consumer.assert_not_called()
        server.assert_not_called()
        credential.close.assert_called_once_with()

if __name__ == "__main__":
    unittest.main()
