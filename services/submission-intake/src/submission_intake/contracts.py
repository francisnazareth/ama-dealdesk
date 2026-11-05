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
    lineOfBusiness: Literal["Property", "Specialty", "Casualty"] | None = None
    inceptionDate: str | None = None
    quoteDeadline: str | None = None


class IntakeDocumentAnalysis(StrictModel):
    file_name: str
    document_type: str
    summary: str
    confidence: float = Field(ge=0, le=1)
    facts: list[str] = Field(default_factory=list, max_length=4)
    issues: list[str] = Field(default_factory=list)
    extracted: TreatyDetailsExtraction | None = None
    missing_fields: list[str]
    evidence_refs: list[str]


class IntakeAgentAnalysis(StrictModel):
    batch_id: str
    treaty_id: str
    documents: list[IntakeDocumentAnalysis]
    bundle_complete: bool
    missing_documents: list[str]
    contradictions: list[str]
    needs_human_review: bool
    review_reasons: list[str]
    confidence: float = Field(ge=0, le=1)
    contract_version: Literal["1.0"]


class ExtractedDocumentArtifact(StrictModel):
    file_name: str
    content_type: str
    page_count: int = Field(ge=0)
    character_count: int = Field(ge=0)
    extraction_blob_url: HttpUrl


class SubmissionIntakeResult(StrictModel):
    message_type: Literal["submission.intake.result"] = "submission.intake.result"
    contract_version: Literal["1.0"] = "1.0"
    batch_id: str
    treaty_id: str
    correlation_id: str
    status: Literal["completed"]
    documents: list[ExtractedDocumentArtifact]
    analysis_blob_url: HttpUrl
    needs_human_review: bool
    confidence: float = Field(ge=0, le=1)
