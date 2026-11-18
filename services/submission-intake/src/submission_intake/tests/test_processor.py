import hashlib
import json

import processor as processor_module
from contracts import (
    BlobReference,
    IntakeAgentAnalysis,
    SubmissionIntakeRequest,
)
from processor import SubmissionProcessor
from settings import Settings
from test_contract_validation import demo_documents


class FakeStore:
    output_url = "https://storage.example/results"
    def __init__(self, content_by_name: dict[str, bytes]) -> None:
        self.content_by_name = content_by_name
        self.uploads: dict[str, object] = {}

    def download(self, reference: BlobReference, _max_bytes: int) -> bytes:
        return self.content_by_name[reference.file_name]

    def upload_json(self, blob_name: str, value: object) -> str:
        self.uploads[blob_name] = value
        return f"https://storage.example/results/{blob_name}"

    def read_json(self, blob_name: str, *, optional: bool = False) -> object:
        if optional:
            return self.uploads.get(blob_name)
        return self.uploads[blob_name]

    def upload_text(self, blob_name: str, text: str) -> str:
        return self.upload_json(blob_name, text)

    def upload_json_artifact(
        self,
        blob_name: str,
        value: object,
    ) -> tuple[str, str]:
        self.uploads[blob_name] = value
        content = json.dumps(
            value,
            ensure_ascii=True,
            separators=(",", ":"),
            sort_keys=True,
        ).encode()
        return (
            f"https://storage.example/results/{blob_name}",
            hashlib.sha256(content).hexdigest(),
        )


class FakeExtractor:
    def extract(self, document: object) -> dict[str, object]:
        return {
            "file_name": document.file_name,
            "content_type": document.content_type,
            "content": "synthetic extraction",
            "blocks": ([{"kind": "sheet", "text": "Summary", "locator": "sheet Summary",
                        "rows": [["Name", "Value"], ["Synthetic", "1"]], "row_indices": [1, 2]}]
                       if str(document.file_name).endswith(".xlsx") else
                       [{"kind": "paragraph", "text": "synthetic extraction", "locator": "paragraph 1"}]),
            "page_count": 1,
            "extraction_method": (
                "spreadsheet_cached_values"
                if str(document.file_name).endswith(".xlsx")
                else "openxml_document"
                if str(document.file_name).endswith(".docx")
                else "azure_document_intelligence"
            ),
        }


def settings() -> Settings:
    return Settings(
        project_endpoint="https://foundry.example/api/projects/atlas",
        model_deployment_name="test-model",
        service_bus_namespace_fqdn="test.servicebus.windows.net",
        input_queue_name="submission-intake",
        output_queue_name="agent-results",
        storage_blob_endpoint="https://storage.example",
        output_container_name="results",
        document_intelligence_endpoint="https://documents.example",
        max_compressed_bytes=100_000_000,
        max_expanded_bytes=200_000_000,
        max_files=10,
        model_max_characters=150_000,
        port=8089,
    )


def demo_request() -> tuple[SubmissionIntakeRequest, dict[str, bytes]]:
    content_by_name = {
        document.file_name: document.content
        for document in demo_documents()
    }
    request = SubmissionIntakeRequest(
        message_type="submission.intake.request",
        contract_version="1.0",
        batch_id="BATCH-1",
        treaty_id="SUB-RHEINLAND",
        correlation_id="SUB-RHEINLAND:BATCH-1",
        files=[
            {
                "blob_url": f"https://storage.example/{index}",
                "file_name": file_name,
            }
            for index, file_name in enumerate(content_by_name)
        ],
    )
    return request, content_by_name


async def fake_analysis(*_args: object, **_kwargs: object) -> IntakeAgentAnalysis:
    return IntakeAgentAnalysis(
        batch_id="BATCH-1",
        treaty_id="SUB-RHEINLAND",
        documents=[],
        cross_document_checks=[],
        bundle_complete=True,
        missing_documents=[],
        contradictions=[],
        needs_human_review=False,
        review_reasons=[],
        confidence=0.98,
        agent_name="Atlas Submission Intake Agent",
        agent_version="intake-3.0",
        model_deployment="test-model",
        contract_version="1.0",
    )


def test_processor_persists_validated_normalized_artifacts(
    monkeypatch: object,
) -> None:
    request, content_by_name = demo_request()
    store = FakeStore(content_by_name)
    monkeypatch.setattr(processor_module, "analyze_submission", fake_analysis)
    processor = SubmissionProcessor(
        settings=settings(),
        store=store,
        extractor=FakeExtractor(),
        agent=object(),
    )

    result = processor.process(request)

    assert result.status == "completed"
    word_artifacts = [doc for doc in result.documents if doc.file_name.endswith(".docx")]
    assert word_artifacts
    assert all(doc.extraction_method == "openxml_document" for doc in word_artifacts)
    for doc in word_artifacts:
        blob_name = str(doc.extraction_blob_url).split("/results/", 1)[1]
        assert store.uploads[blob_name]["extraction_method"] == "openxml_document"
    assert set(result.normalized_artifacts) == {
        "exposure",
        "treatyTerms",
        "lossHistory",
        "catModelResults",
    }
    assert all(
        reference.schemaVersion == "1.6.0"
        for reference in result.normalized_artifacts.values()
    )
    analysis = store.uploads[
        "submission-intake/SUB-RHEINLAND/BATCH-1/analysis.json"
    ]
    assert analysis["model_deployment"] == settings().model_deployment_name
    assert analysis["model_version"] is None
    assert analysis["prompt_version"] == (
        "sha256:"
        + hashlib.sha256(processor_module.INTAKE_AGENT_INSTRUCTIONS.encode("utf-8")).hexdigest()
    )
    assert set(analysis["normalized_artifacts"]) == set(
        result.normalized_artifacts
    )
    assert analysis["normalized_artifact_summaries"]["exposure"]["totals"][
        "tivTotal"
    ] == 65_200_000_000


def test_schema_failure_stops_model_after_documents_are_read(
    monkeypatch: object,
) -> None:
    request, content_by_name = demo_request()
    store = FakeStore(content_by_name)
    monkeypatch.setattr(
        processor_module,
        "validate_normalized_artifacts",
        lambda _artifacts: [
            {
                "artifact": "exposure",
                "path": "$.records[0]",
                "message": "invalid",
            }
        ],
    )

    processor = SubmissionProcessor(
        settings=settings(),
        store=store,
        extractor=FakeExtractor(),
        agent=object(),
    )

    result = processor.process(request)

    assert result.status == "blocked"
    assert result.needs_human_review
    assert result.schema_validation_errors[0]["artifact"] == "exposure"
    assert result.documents == []
    assert store.uploads["submission-intake/SUB-RHEINLAND/BATCH-1/documents-read.json"]["fileCount"] == len(content_by_name)


def test_documents_are_read_concurrently_and_analysis_does_not_wait_for_search(monkeypatch) -> None:
    import threading

    request, contents = demo_request()
    store = FakeStore(contents)
    barrier = threading.Barrier(len(contents))
    indexing = threading.Event()
    release = threading.Event()

    class Extractor(FakeExtractor):
        def extract(self, document):
            barrier.wait(timeout=10)
            return super().extract(document)

    class Search:
        def index_submission(self, _submission_id, _chunks, **_kwargs):
            indexing.set()
            assert release.wait(timeout=10)
            return {"slip": 1}

    async def analyse(*args, **kwargs):
        assert indexing.wait(timeout=10)
        assert store.uploads["submission-intake/SUB-RHEINLAND/BATCH-1/brief.json"]["status"] == "briefReady"
        assert not release.is_set()
        release.set()
        return await fake_analysis(*args, **kwargs)

    monkeypatch.setattr(processor_module, "analyze_submission", analyse)
    result = SubmissionProcessor(settings(), store, Extractor(), object(), Search()).process(request)
    assert result.status == "completed"
    assert store.uploads["submission-intake/SUB-RHEINLAND/BATCH-1/search.json"]["searchStatus"] == "ready"


def test_search_failure_does_not_fail_intake(monkeypatch, caplog) -> None:
    request, contents = demo_request()
    store = FakeStore(contents)

    class Search:
        def index_submission(self, _submission_id, _chunks, **_kwargs):
            raise RuntimeError("Unavailable")

    monkeypatch.setattr(processor_module, "analyze_submission", fake_analysis)
    result = SubmissionProcessor(settings(), store, FakeExtractor(), object(), Search()).process(request)
    assert result.status == "completed"
    assert store.uploads["submission-intake/SUB-RHEINLAND/BATCH-1/brief.json"]["status"] == "briefReady"
    assert store.uploads["submission-intake/SUB-RHEINLAND/BATCH-1/search.json"]["searchStatus"] == "failed"
    assert "Search indexing failed" in caplog.text
