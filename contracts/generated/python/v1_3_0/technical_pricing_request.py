# Generated from schemas/v1.3.0/technical-pricing-request.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TechnicalPricingRequest(ContractModel):
    id: str
    docType: Literal["TechnicalPricingRequest"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: int
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0"]
    requestId: str
    submissionId: str
    exposureReconstructionResultId: str
    exposureReconstructionResultVersion: int
    correlationId: str
    createdAt: str
    treatyTermsRef: str
    catModelResultsRef: str
    lossHistoryRef: str
    priorTreatyTermsRef: str
    priorCatModelResultsRef: str
    pricingAssumptionsRef: str
    escalationResolutions: list[dict[str, Any]]
    adjustmentsFromExposureReconstruction: dict[str, Any]
    blockingIssues: list[Any]
    exposureSummary: dict[str, Any]
    provenance: dict[str, Any]
