import asyncio
import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from time import perf_counter
from hashlib import sha256
import re
from dataclasses import dataclass

from agent_framework import Agent

from agent import INTAKE_AGENT_INSTRUCTIONS, analyze_submission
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
from contract_validation import validate_normalized_artifacts
from document_intelligence import DocumentExtractor
from normalization import normalize_documents
from chunker import Chunker, DocRole
from search_service import SearchService
from submission_brief import build_submission_brief
from settings import Settings
from storage import BlobArtifactStore


@dataclass(frozen=True)
class SubmissionProcessor:
    settings: Settings
    store: BlobArtifactStore
    extractor: DocumentExtractor
    agent: Agent
    search: SearchService | None = None

    def process(self, request: SubmissionIntakeRequest) -> SubmissionIntakeResult:
        documents = self._load_documents(request)
        artifact_prefix = (
            f"submission-intake/{_path_component(request.treaty_id)}/"
            f"{_path_component(request.batch_id)}"
        )
        started = perf_counter()
        with ThreadPoolExecutor(max_workers=min(4, len(documents))) as readers:
            extractions = list(readers.map(self.extractor.extract, documents))
        for index, (document, extraction) in enumerate(zip(documents, extractions, strict=True)):
            self.store.upload_json(
                f"{artifact_prefix}/extractions/{index:02d}-{_path_component(document.file_name)}.json",
                extraction,
            )
        self.store.upload_json(f"{artifact_prefix}/documents-read.json", {
            "fileCount": len(documents), "durationSeconds": perf_counter() - started,
        })
        metadata = self.store.read_json(f"{artifact_prefix}/context.json", optional=True)
        if metadata is not None and not isinstance(metadata, dict):
            raise ValueError("Intake context must be a JSON object.")
        ready = threading.Event()
        with ThreadPoolExecutor(max_workers=1) as background:
            future = None
            if self.search is not None:
                future = background.submit(self._index, request, extractions, artifact_prefix, ready, metadata or {})
            try:
                return self._analyse(request, documents, extractions, artifact_prefix, ready, metadata or {})
            finally:
                ready.set()
                if future is not None:
                    try:
                        future.result()
                    except Exception as error:
                        logging.getLogger(__name__).error(
                            "Search status persistence failed submissionId=%s code=%s",
                            request.treaty_id, type(error).__name__,
                        )

    def _index(
        self, request: SubmissionIntakeRequest, extractions: list[dict[str, object]],
        prefix: str, ready: threading.Event, metadata: dict[str, object],
    ) -> None:
        started = perf_counter()
        logger = logging.getLogger(__name__)
        try:
            search = self.search
            if search is None:
                raise RuntimeError("Search ingestion service is not configured.")
            self.store.upload_json(f"{prefix}/search.json", {"searchStatus": "indexing"})
            chunker = Chunker()
            chunks = [
                chunk for extraction in extractions
                for chunk in chunker.chunk(
                    extraction, submission_id=request.treaty_id,
                    doc_role=_search_role(str(extraction["file_name"])),
                    umr=str(metadata.get("umr", "")),
                )
            ]
            counts = search.index_submission(
                request.treaty_id, chunks, replace_all=metadata.get("replaceAll", True),
                file_names=[str(extraction["file_name"]) for extraction in extractions],
            )
            duration = perf_counter() - started
            ready.wait()
            self.store.upload_json(f"{prefix}/search.json", {
                "searchStatus": "ready", "chunkCounts": counts,
                "chunkCount": len(chunks), "durationSeconds": duration,
            })
            logger.info("Search ready submissionId=%s chunks=%d duration_s=%.3f", request.treaty_id, len(chunks), duration)
        except Exception as error:
            logger.error(
                "Search indexing failed submissionId=%s code=%s duration_s=%.3f",
                request.treaty_id, getattr(error, "status_code", type(error).__name__),
                perf_counter() - started,
            )
            self.store.upload_json(f"{prefix}/search.json", {
                "searchStatus": "failed", "durationSeconds": perf_counter() - started,
                "error": "Search indexing failed; submission processing continues.",
            })

    def _analyse(
        self, request: SubmissionIntakeRequest, documents: list[InMemoryDocument],
        extractions: list[dict[str, object]], artifact_prefix: str,
        ready: threading.Event, metadata: dict[str, object],
    ) -> SubmissionIntakeResult:
        extracted_artifacts: list[ExtractedDocumentArtifact] = []
        model_documents: list[dict[str, object]] = []
        remaining_model_characters = self.settings.model_max_characters
        brief_started = perf_counter()
        normalized = normalize_documents(
            documents,
            submission_id=request.treaty_id,
        )
        prior = metadata.get("normalizedArtifacts", {})
        if isinstance(prior, dict):
            for name, reference in prior.items():
                if name in normalized or not isinstance(reference, dict):
                    continue
                uri = reference.get("uri")
                if not isinstance(uri, str) or not uri.startswith(f"{self.store.output_url}/"):
                    raise ValueError("Prior normalized artifacts must use the configured results container.")
                value = self.store.read_json(uri[len(self.store.output_url) + 1:])
                if not isinstance(value, dict):
                    raise ValueError("Prior normalized artifact must be a JSON object.")
                normalized[name] = value
        schema_validation_errors = validate_normalized_artifacts(normalized)
        if schema_validation_errors:
            analysis = _blocked_schema_analysis(
                request,
                documents,
                schema_validation_errors,
                self.settings.model_deployment_name,
            )
            analysis_blob_url = self.store.upload_json(
                f"{artifact_prefix}/analysis.json",
                analysis,
            )
            return SubmissionIntakeResult(
                batch_id=request.batch_id,
                treaty_id=request.treaty_id,
                correlation_id=request.correlation_id,
                status="blocked",
                documents=[],
                analysis_blob_url=analysis_blob_url,
                schema_validation_errors=schema_validation_errors,
                needs_human_review=True,
                confidence=0,
            )

        normalized_references: dict[str, dict[str, object]] = {}
        normalized_summaries: dict[str, dict[str, object]] = {}
        for artifact_name, value in normalized.items():
            schema_name = str(value["schemaName"])
            schema_version = str(value["schemaVersion"])
            blob_url, content_hash = self.store.upload_json_artifact(
                (
                    f"{artifact_prefix}/normalized/"
                    f"{_path_component(schema_name)}.v{schema_version}.json"
                ),
                value,
            )
            normalized_references[artifact_name] = {
                "artifactId": _artifact_id(
                    request.treaty_id,
                    request.batch_id,
                    artifact_name,
                    content_hash,
                ),
                "schemaName": schema_name,
                "schemaVersion": schema_version,
                "uri": blob_url,
                "sha256": content_hash,
            }
            normalized_summaries[artifact_name] = _artifact_summary(value)

        brief = build_submission_brief(
            normalized, extractions, submission_id=request.treaty_id, metadata=metadata,
        )
        brief["status"] = "briefReady"
        brief["normalizedArtifacts"] = normalized_references
        brief["durationSeconds"] = perf_counter() - brief_started
        self.store.upload_text(f"{artifact_prefix}/brief.txt", brief["text"])
        self.store.upload_json(f"{artifact_prefix}/brief.json", brief)
        ready.set()
        logging.getLogger(__name__).info(
            "Brief ready submissionId=%s duration_s=%.3f",
            request.treaty_id, brief["durationSeconds"],
        )

        for index, (document, extraction) in enumerate(zip(documents, extractions, strict=True)):
            extraction_blob_url = (
                f"{self.store.output_url}/{artifact_prefix}/extractions/"
                f"{index:02d}-{_path_component(document.file_name)}.json"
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
        analysis_payload = analysis.model_dump(mode="json")
        analysis_payload["model_deployment"] = self.settings.model_deployment_name
        analysis_payload["model_version"] = None
        analysis_payload["prompt_version"] = (
            "sha256:" + sha256(INTAKE_AGENT_INSTRUCTIONS.encode("utf-8")).hexdigest()
        )
        analysis_payload["normalized_artifacts"] = normalized_references
        analysis_payload["normalized_artifact_summaries"] = normalized_summaries
        analysis_payload["schema_validation_errors"] = []
        analysis_blob_url = self.store.upload_json(
            f"{artifact_prefix}/analysis.json",
            analysis_payload,
        )
        return SubmissionIntakeResult(
            batch_id=request.batch_id,
            treaty_id=request.treaty_id,
            correlation_id=request.correlation_id,
            status="completed",
            documents=extracted_artifacts,
            analysis_blob_url=analysis_blob_url,
            normalized_artifacts=normalized_references,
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


def _search_role(file_name: str) -> DocRole:
    normalized = file_name.casefold()
    if re.search(r"(cat|catastrophe)[ _-]*model|model[ _-]*(output|result)", normalized):
        return "cat_model_outputs"
    if re.search(r"triang|loss[ _-]*(history|run)", normalized):
        return "cat_loss_triangles"
    if re.search(r"exposure|tiv[ _-]*schedule", normalized):
        return "exposure_schedule"
    if re.search(r"slip|submission[ _-]*form", normalized):
        return "slip"
    return "survey" if "survey" in normalized else "supporting"


def _artifact_id(
    treaty_id: str,
    batch_id: str,
    artifact_name: str,
    content_hash: str,
) -> str:
    return (
        f"{_path_component(artifact_name)}-"
        f"{sha256(f'{treaty_id}:{batch_id}:{content_hash}'.encode()).hexdigest()[:20]}"
    )


def _artifact_summary(value: dict[str, object]) -> dict[str, object]:
    schema_name = value["schemaName"]
    if schema_name == "supporting-evidence":
        return {
            "confidence": 1,
            "reviewStatus": value["reviewStatus"],
            "usage": value["usage"],
            "issues": [
                {"id": f"supporting-{index}-{row['code']}", "severity": row["severity"],
                 "category": row["code"], "message": row["message"], "blocking": False,
                 "evidenceRefs": [row["sourceRef"]["fileName"]] if row.get("sourceRef") else []}
                for index, row in enumerate(value["issues"])
            ],
        }
    if schema_name == "canonical-exposure":
        data_quality = value.get("dataQuality", {})
        return {
            "confidence": (
                data_quality.get("completenessScore", 0)
                if isinstance(data_quality, dict)
                else 0
            ),
            "totals": value.get("totals", {}),
            "issues": (
                data_quality.get("issues", [])
                if isinstance(data_quality, dict)
                else []
            ),
        }
    return {
        "confidence": value.get("confidence", 0),
        "issues": value.get("issues", []),
    }


def _blocked_schema_analysis(
    request: SubmissionIntakeRequest,
    documents: list[InMemoryDocument],
    errors: list[dict[str, object]],
    model_deployment: str,
) -> dict[str, object]:
    message = (
        f"{len(errors)} normalized artifact schema validation error(s) "
        "require human review"
    )
    return {
        "batch_id": request.batch_id,
        "treaty_id": request.treaty_id,
        "documents": [
            {
                "file_name": document.file_name,
                "document_type": _document_type(document.file_name),
                "summary": "Deterministic normalization failed schema validation.",
                "confidence": 0,
                "facts": [],
                "issues": [
                    {
                        "severity": "critical",
                        "message": message,
                        "category": "data_quality",
                        "evidence_refs": [
                            f"{error['artifact']}:{error['path']}"
                            for error in errors
                        ],
                    }
                ],
                "missing_fields": [],
                "evidence_refs": [],
            }
            for document in documents
        ],
        "cross_document_checks": [],
        "bundle_complete": False,
        "missing_documents": [],
        "contradictions": [],
        "needs_human_review": True,
        "review_reasons": [message],
        "confidence": 0,
        "agent_name": "Atlas Submission Intake Agent",
        "agent_version": "intake-3.0",
        "model_deployment": model_deployment,
        "contract_version": "1.0",
        "normalized_artifacts": {},
        "normalized_artifact_summaries": {},
        "schema_validation_errors": errors,
    }


def _document_type(file_name: str) -> str:
    normalized = file_name.casefold()
    if "slip" in normalized:
        return "broker_slip"
    if "exposure" in normalized:
        return "exposure_schedule"
    if "loss" in normalized:
        return "loss_triangles"
    if "model" in normalized:
        return "cat_model_outputs"
    return "supporting"
