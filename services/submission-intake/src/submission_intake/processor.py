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
from contract_validation import validate_normalized_artifacts
from document_intelligence import DocumentExtractor
from normalization import normalize_documents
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
        normalized = normalize_documents(
            documents,
            submission_id=request.treaty_id,
        )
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
        analysis_payload = analysis.model_dump(mode="json")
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
