import asyncio
from hashlib import sha256
import re
from dataclasses import dataclass

from agent_framework import Agent

from agent import analyze_submission
from archive import (
    InMemoryDocument,
    RejectedSubmissionError,
    expand_zip_archive,
    validate_document,
)
from contracts import (
    ExtractedDocumentArtifact,
    SubmissionIntakeRequest,
    SubmissionIntakeResult,
)
from document_intelligence import DocumentExtractor
from settings import Settings
from storage import BlobArtifactStore


@dataclass(frozen=True)
class SubmissionProcessor:
    settings: Settings
    store: BlobArtifactStore
    extractor: DocumentExtractor
    agent: Agent

    def process(self, request: SubmissionIntakeRequest) -> SubmissionIntakeResult:
        documents = self._load_documents(request)
        extracted_artifacts: list[ExtractedDocumentArtifact] = []
        model_documents: list[dict[str, object]] = []
        remaining_model_characters = self.settings.model_max_characters
        artifact_prefix = (
            f"submission-intake/{_path_component(request.treaty_id)}/"
            f"{_path_component(request.batch_id)}"
        )

        for index, document in enumerate(documents):
            extraction = self.extractor.extract(document)
            extraction_blob_url = self.store.upload_json(
                f"{artifact_prefix}/extractions/{index:02d}-{_path_component(document.file_name)}.json",
                extraction,
            )
            content = str(extraction["content"])
            excerpt = content[:remaining_model_characters]
            remaining_model_characters -= len(excerpt)
            model_documents.append(
                {
                    "file_name": document.file_name,
                    "content_type": document.content_type,
                    "content": excerpt,
                    "evidence_ref": extraction_blob_url,
                    "extraction_method": extraction["extraction_method"],
                    "file_hash": sha256(document.content).hexdigest(),
                    "truncated": len(excerpt) < len(content),
                }
            )
            extracted_artifacts.append(
                ExtractedDocumentArtifact(
                    file_name=document.file_name,
                    content_type=document.content_type,
                    page_count=int(extraction["page_count"]),
                    character_count=len(content),
                    extraction_blob_url=extraction_blob_url,
                    extraction_method=str(extraction["extraction_method"]),
                    file_hash=sha256(document.content).hexdigest(),
                    agent_name="Atlas Submission Intake Agent",
                    agent_version="intake-2.0",
                    model_deployment=self.settings.model_deployment_name,
                )
            )

        analysis = asyncio.run(
            analyze_submission(
                self.agent,
                batch_id=request.batch_id,
                treaty_id=request.treaty_id,
                documents=model_documents,
                model_deployment=self.settings.model_deployment_name,
            )
        )
        analysis_blob_url = self.store.upload_json(
            f"{artifact_prefix}/analysis.json",
            analysis.model_dump(mode="json"),
        )
        return SubmissionIntakeResult(
            batch_id=request.batch_id,
            treaty_id=request.treaty_id,
            correlation_id=request.correlation_id,
            status="completed",
            documents=extracted_artifacts,
            analysis_blob_url=analysis_blob_url,
            needs_human_review=analysis.needs_human_review,
            confidence=analysis.confidence,
        )

    def _load_documents(
        self,
        request: SubmissionIntakeRequest,
    ) -> list[InMemoryDocument]:
        if request.archive:
            archive_content = self.store.download(
                request.archive,
                self.settings.max_compressed_bytes,
            )
            return expand_zip_archive(
                archive_content,
                max_compressed_bytes=self.settings.max_compressed_bytes,
                max_expanded_bytes=self.settings.max_expanded_bytes,
                max_files=self.settings.max_files,
            )

        if len(request.files) > self.settings.max_files:
            raise RejectedSubmissionError("Submission exceeds the file-count limit.")

        documents: list[InMemoryDocument] = []
        total_bytes = 0
        for reference in request.files:
            remaining_bytes = self.settings.max_expanded_bytes - total_bytes
            if remaining_bytes <= 0:
                raise RejectedSubmissionError(
                    "Submission exceeds the aggregate-size limit."
                )
            content = self.store.download(reference, remaining_bytes)
            total_bytes += len(content)
            documents.append(
                validate_document(
                    reference.file_name,
                    content,
                    reference.content_type,
                )
            )
        return documents


def _path_component(value: str) -> str:
    normalized = re.sub(r"[^A-Za-z0-9._-]+", "-", value).strip(".-")
    if not normalized:
        raise RejectedSubmissionError("Identifier cannot be normalized for artifact storage.")
    return normalized[:128]
