import logging
import os
import unittest
from unittest.mock import patch

from telemetry import LOGGER_NAME, configure_telemetry


class TelemetryTests(unittest.TestCase):
    @patch("telemetry.configure_azure_monitor")
    def test_skips_azure_monitor_without_connection_string(self, configure_mock) -> None:
        with patch.dict(os.environ, {}, clear=True):
            logger = configure_telemetry()

        configure_mock.assert_not_called()
        self.assertEqual(logger.name, LOGGER_NAME)
        self.assertEqual(logger.level, logging.INFO)

    @patch("telemetry.configure_azure_monitor")
    def test_configures_azure_monitor_with_connection_string(self, configure_mock) -> None:
        with patch.dict(
            os.environ,
            {"APPLICATIONINSIGHTS_CONNECTION_STRING": "InstrumentationKey=test"},
            clear=True,
        ):
            configure_telemetry()

        configure_mock.assert_called_once_with(logger_name=LOGGER_NAME)


if __name__ == "__main__":
    unittest.main()
