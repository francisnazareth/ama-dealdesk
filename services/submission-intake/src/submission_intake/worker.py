import json
import logging
import threading
import time

from azure.servicebus import (
    NEXT_AVAILABLE_SESSION,
    ServiceBusClient,
    ServiceBusMessage,
)
from azure.servicebus.exceptions import ServiceBusError
from pydantic import ValidationError

from archive import RejectedSubmissionError
from contracts import (
    SubmissionIntakeResult,
    parse_submission_intake_request,
)
from processor import SubmissionProcessor
from settings import Settings


class SubmissionIntakeWorker:
    def __init__(
        self,
        settings: Settings,
        service_bus_client: ServiceBusClient,
        processor: SubmissionProcessor,
        stop_event: threading.Event,
        logger: logging.Logger,
    ) -> None:
        self._settings = settings
        self._client = service_bus_client
        self._processor = processor
        self._stop_event = stop_event
        self._logger = logger

    def run(self) -> None:
        self._logger.info(
            "Submission intake worker listening on %s",
            self._settings.input_queue_name,
        )
        while not self._stop_event.is_set():
            try:
                self._receive_session()
            except ServiceBusError:
                self._logger.exception("Service Bus receive loop failed")
                self._stop_event.wait(5)
            except Exception:
                self._logger.exception("Unexpected intake worker failure")
                self._stop_event.wait(5)

    def _receive_session(self) -> None:
        with self._client.get_queue_receiver(
            queue_name=self._settings.input_queue_name,
            session_id=NEXT_AVAILABLE_SESSION,
            max_wait_time=5,
        ) as receiver:
            while not self._stop_event.is_set():
                messages = receiver.receive_messages(
                    max_message_count=1,
                    max_wait_time=5,
                )
                if not messages:
                    return
                message = messages[0]
                try:
                    request = parse_submission_intake_request(str(message))
                    result = self._processor.process(request)
                    self._publish_result(result.model_dump_json())
                    receiver.complete_message(message)
                    self._logger.info(
                        "Completed submission batch %s for treaty %s",
                        request.batch_id,
                        request.treaty_id,
                    )
                except (
                    RejectedSubmissionError,
                    ValidationError,
                    json.JSONDecodeError,
                ) as error:
                    receiver.dead_letter_message(
                        message,
                        reason=type(error).__name__,
                        error_description=str(error)[:4096],
                    )
                    self._logger.warning("Rejected submission message: %s", error)
                except Exception:
                    receiver.abandon_message(message)
                    self._logger.exception("Submission processing failed")

    def _publish_result(self, result_json: str) -> None:
        result = SubmissionIntakeResult.model_validate_json(result_json)
        message = ServiceBusMessage(
            result_json,
            content_type="application/json",
            correlation_id=result.correlation_id,
            message_id=f"{result.batch_id}:submission-intake-result",
            session_id=result.treaty_id,
            subject="submission.intake.result",
        )
        with self._client.get_queue_sender(
            queue_name=self._settings.output_queue_name
        ) as sender:
            sender.send_messages(message)
