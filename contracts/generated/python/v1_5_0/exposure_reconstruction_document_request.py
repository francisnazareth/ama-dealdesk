# Generated from schemas/v1.5.0/exposure-reconstruction-document-request.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class ExposureReconstructionRequestPriorYear(ContractModel):
    treatyId: str | None
    exposureDatasetId: str | None
    lookup: str


class ExposureReconstructionRequestExposureSummary(ContractModel):
    tivTotal: JsonInteger
    tivTotalBrokerStatedPrior: JsonInteger
    granularity: str


class ExposureReconstructionRequestEscalationThresholds(ContractModel):
    exposureDeltaPct: float


class ExposureReconstructionRequestConfidenceByComponent(ContractModel):
    treatyTerms: float
    exposure: float
    lossHistory: float
    catModel: float


class ExposureReconstructionRequestConfidence(ContractModel):
    overall: float
    byComponent: ExposureReconstructionRequestConfidenceByComponent


class ExposureReconstructionRequestProvenance(ContractModel):
    agentName: str
    agentVersion: str
    modelDeployments: list[str]
    promptVersions: list[str]
    parserVersions: list[str]


class ExposureReconstructionRequest(ContractModel):
    id: str
    docType: Literal["ExposureReconstructionRequest"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: JsonInteger
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    requestId: str
    submissionId: str
    intakeResultId: str
    intakeResultVersion: JsonInteger
    correlationId: str
    createdAt: str
    treatyTermsRef: str
    exposureRef: str
    lossHistoryRef: str
    catModelResultsRef: str
    priorYear: ExposureReconstructionRequestPriorYear
    exposureSummary: ExposureReconstructionRequestExposureSummary
    issuesCarriedForward: list[str]
    escalationThresholds: ExposureReconstructionRequestEscalationThresholds
    confidence: ExposureReconstructionRequestConfidence
    provenance: ExposureReconstructionRequestProvenance
