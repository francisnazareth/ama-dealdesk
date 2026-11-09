# Generated from schemas/v1.0.0/intake-result.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field
from .common import ArtifactReference, Confidence, Issue


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class StatusReason(ContractModel):
    code: str = Field(..., min_length=1)
    message: str = Field(..., min_length=1)
    evidenceRefs: list[str]


class NormalizedArtifacts(ContractModel):
    treatyTerms: ArtifactReference | None = None
    exposure: ArtifactReference | None = None
    lossHistory: ArtifactReference | None = None
    catModelResults: ArtifactReference | None = None
    supportingEvidence: ArtifactReference | None = None


class IntakeResult(ContractModel):
    schemaName: Literal["intake-result"]
    schemaVersion: Literal["1.0.0"]
    intakeResultId: str = Field(..., min_length=1)
    submissionId: str = Field(..., min_length=1)
    version: int = Field(..., ge=1)
    status: Literal["INCOMPLETE_AWAITING_DOCUMENTS", "BLOCKED_HUMAN_REVIEW", "INTAKE_COMPLETE", "READY_FOR_EXPOSURE_RECONSTRUCTION"]
    statusReasons: list[StatusReason] = Field(..., min_length=1)
    createdAt: datetime
    previousIntakeResultId: str | None
    treatyDetailsConfirmed: bool
    normalizedArtifacts: NormalizedArtifacts
    issues: list[Issue]
    overallConfidence: Confidence
    sha256: str = Field(..., pattern="^[a-f0-9]{64}$")
