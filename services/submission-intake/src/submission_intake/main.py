import threading

import uvicorn
from azure.identity import DefaultAzureCredential
from azure.servicebus import ServiceBusClient
from dotenv import load_dotenv

from agent import create_intake_agent
from document_intelligence import DocumentExtractor
from health import create_health_app
from processor import SubmissionProcessor
from search_index import ensure_at_startup
from search_service import SearchService
from settings import SearchSettings, Settings
from storage import BlobArtifactStore
from telemetry import configure_telemetry
from worker import SubmissionIntakeWorker


def main() -> None:
    load_dotenv()
    search_settings = SearchSettings.from_environment()
    settings = Settings.from_environment()
    logger = configure_telemetry()
    credential = DefaultAzureCredential()
    ensure_at_startup(search_settings, credential, logger)
    service_bus_client = ServiceBusClient(
        fully_qualified_namespace=settings.service_bus_namespace_fqdn,
        credential=credential,
    )
    store = BlobArtifactStore(
        storage_blob_endpoint=settings.storage_blob_endpoint,
        output_container_name=settings.output_container_name,
        credential=credential,
    )
    search_service = SearchService(search_settings, credential)
    processor = SubmissionProcessor(
        settings=settings,
        store=store,
        extractor=DocumentExtractor(
            settings.document_intelligence_endpoint,
            credential,
        ),
        agent=create_intake_agent(settings, credential),
        search=search_service,
    )
    stop_event = threading.Event()
    worker = SubmissionIntakeWorker(
        settings=settings,
        service_bus_client=service_bus_client,
        processor=processor,
        stop_event=stop_event,
        logger=logger,
    )
    worker_thread = threading.Thread(
        target=worker.run,
        name="submission-intake-worker",
        daemon=True,
    )
    worker_thread.start()

    try:
        uvicorn.run(
            create_health_app(worker_thread.is_alive),
            host="0.0.0.0",
            port=settings.port,
            log_level="info",
        )
    finally:
        stop_event.set()
        worker_thread.join(timeout=10)
        service_bus_client.close()
        search_service.close()
        credential.close()


if __name__ == "__main__":
    main()
