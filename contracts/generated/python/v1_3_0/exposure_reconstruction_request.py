# Generated from schemas/v1.3.0/exposure-reconstruction-request.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ExposureReconstructionRequest(ContractModel):
    id: str
    docType: Literal["ExposureReconstructionRequest"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: int
    schemaVersion: Literal["1.0.0", "1.1.0"]
    requestId: str
    submissionId: str
    intakeResultId: str
    intakeResultVersion: int
    correlationId: str
    createdAt: str
    treatyTermsRef: str
    exposureRef: str
    lossHistoryRef: str
    catModelResultsRef: str
    priorYear: dict[str, Any]
    exposureSummary: dict[str, Any]
    issuesCarriedForward: list[str]
    escalationThresholds: dict[str, Any]
    confidence: dict[str, Any]
    provenance: dict[str, Any]
