# Generated from schemas/v1.0.0/exposure-reconstruction-request.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field
from .common import ArtifactReference, Confidence, Issue


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ComponentConfidence(ContractModel):
    overall: Confidence
    byComponent: dict[str, Any]


class HandoffProvenance(ContractModel):
    agentName: str = Field(..., min_length=1)
    agentVersion: str = Field(..., min_length=1)
    modelDeployments: list[str]
    promptVersions: list[str] = Field(..., min_length=1)
    parserVersions: list[str] = Field(..., min_length=1)


class ExposureReconstructionRequest(ContractModel):
    schemaName: Literal["exposure-reconstruction-request"]
    schemaVersion: Literal["1.0.0"]
    requestId: str = Field(..., min_length=1)
    submissionId: str = Field(..., min_length=1)
    treatyId: str = Field(..., min_length=1)
    referenceContext: dict[str, Any] | None = None
    intakeResultId: str = Field(..., min_length=1)
    intakeResultVersion: int = Field(..., ge=1)
    correlationId: str = Field(..., min_length=1)
    idempotencyKey: str = Field(..., min_length=1, max_length=128)
    requestedAt: datetime
    inputs: dict[str, Any]
    exposureSummary: dict[str, Any]
    priorYear: dict[str, Any]
    issuesCarriedForward: list[Issue]
    escalationThresholds: dict[str, Any]
    confidence: ComponentConfidence
    provenance: HandoffProvenance
    sha256: str = Field(..., pattern="^[a-f0-9]{64}$")
