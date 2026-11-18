import json
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class BlobReference(StrictModel):
    blob_url: HttpUrl
    file_name: str = Field(min_length=1, max_length=255)
    content_type: str | None = Field(default=None, max_length=128)
    sha256: str | None = Field(default=None, pattern=r"^[a-fA-F0-9]{64}$")


class SubmissionIntakeRequest(StrictModel):
    message_type: Literal["submission.intake.request"]
    contract_version: Literal["1.0"]
    batch_id: str = Field(min_length=1, max_length=128)
    treaty_id: str = Field(min_length=1, max_length=128)
    correlation_id: str = Field(min_length=1, max_length=128)
    files: list[BlobReference] = Field(default_factory=list)
    archive: BlobReference | None = None

    @model_validator(mode="after")
    def validate_source(self) -> "SubmissionIntakeRequest":
        if bool(self.files) == bool(self.archive):
            raise ValueError("Provide either files or archive, but not both.")
        return self


def parse_submission_intake_request(message_body: str) -> SubmissionIntakeRequest:
    payload = json.loads(message_body)
    if isinstance(payload, str):
        payload = json.loads(payload)
    return SubmissionIntakeRequest.model_validate(payload)


class TreatyDetailsExtraction(StrictModel):
    cedent: str | None = None
    broker: str | None = None
    umr: str | None = None
    lineOfBusiness: Literal["Property Cat", "Specialty", "Casualty"] | None = None
    inceptionDate: str | None = None
    quoteDeadline: str | None = None


class TreatyFieldProvenance(StrictModel):
    source_locator: str
    extracted_text: str
    confidence: float = Field(ge=0, le=1)
    conflict: bool = False


class TreatyFieldProvenanceExtraction(StrictModel):
    cedent: TreatyFieldProvenance | None = None
    broker: TreatyFieldProvenance | None = None
    umr: TreatyFieldProvenance | None = None
    lineOfBusiness: TreatyFieldProvenance | None = None
    inceptionDate: TreatyFieldProvenance | None = None
    quoteDeadline: TreatyFieldProvenance | None = None


class IntakeIssue(StrictModel):
    severity: Literal["critical", "warning", "info"]
    message: str
    category: Literal[
        "threshold",
        "data_quality",
        "missing_document",
        "cross_document",
    ]
    evidence_refs: list[str] = Field(default_factory=list)


class CrossDocumentCheck(StrictModel):
    check_type: Literal[
        "insured_values",
        "layer_terms",
        "modelled_values",
    ]
    status: Literal["pass", "warning", "critical", "not_comparable"]
    message: str
    affected_files: list[str]
    evidence_refs: list[str] = Field(default_factory=list)


class IntakeDocumentAnalysis(StrictModel):
    file_name: str
    document_type: str
    summary: str
    confidence: float = Field(ge=0, le=1)
    facts: list[str] = Field(default_factory=list, max_length=4)
    issues: list[IntakeIssue] = Field(default_factory=list)
    extracted: TreatyDetailsExtraction | None = None
    field_provenance: TreatyFieldProvenanceExtraction | None = None
    missing_fields: list[str]
    evidence_refs: list[str]


class IntakeAgentAnalysis(StrictModel):
    batch_id: str
    treaty_id: str
    documents: list[IntakeDocumentAnalysis]
    cross_document_checks: list[CrossDocumentCheck]
    bundle_complete: bool
    missing_documents: list[str]
    contradictions: list[str]
    needs_human_review: bool
    review_reasons: list[str]
    confidence: float = Field(ge=0, le=1)
    agent_name: str
    agent_version: str
    model_deployment: str
    model_version: str | None = None
    prompt_version: str | None = None
    contract_version: Literal["1.0"]


class ExtractedDocumentArtifact(StrictModel):
    file_name: str
    content_type: str
    page_count: int = Field(ge=0)
    character_count: int = Field(ge=0)
    extraction_blob_url: HttpUrl
    extraction_method: Literal[
        "azure_document_intelligence",
        "spreadsheet_cached_values",
        "openxml_document",
    ]
    file_hash: str = Field(pattern=r"^[a-fA-F0-9]{64}$")
    agent_name: str
    agent_version: str
    model_deployment: str


class NormalizedArtifactReference(StrictModel):
    artifactId: str
    schemaName: str
    schemaVersion: Literal["1.0.0", "1.6.0", "1.8.0"]
    uri: HttpUrl
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")


class SubmissionIntakeResult(StrictModel):
    message_type: Literal["submission.intake.result"] = "submission.intake.result"
    contract_version: Literal["1.0"] = "1.0"
    batch_id: str
    treaty_id: str
    correlation_id: str
    status: Literal["completed", "blocked"]
    documents: list[ExtractedDocumentArtifact]
    analysis_blob_url: HttpUrl
    normalized_artifacts: dict[str, NormalizedArtifactReference] = Field(
        default_factory=dict
    )
    schema_validation_errors: list[dict[str, object]] = Field(
        default_factory=list
    )
    needs_human_review: bool
    confidence: float = Field(ge=0, le=1)
