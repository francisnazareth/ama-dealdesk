import asyncio
import json
import logging
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

from health import create_model_health_handler, live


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

if __name__ == "__main__":
    unittest.main()
