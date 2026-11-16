# Generated from schemas/v1.10.0/technical-pricing-result.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PricedTechnicalPricingResult(ContractModel):
    assumptionsVersion: str
    auditEvents: list[dict[str, Any]]
    completedAt: str
    correlationId: str
    createdAt: str
    development: dict[str, Any]
    docType: Literal["TechnicalPricingResult"]
    engineVersion: str
    eventsUsed: list[dict[str, Any]]
    exposureAdjustments: list[dict[str, Any]]
    flags: list[dict[str, Any]]
    id: str
    inputRefs: dict[str, Any]
    layers: list[dict[str, Any]]
    narrative: str
    partitionKey: str
    programme: dict[str, Any]
    provenance: dict[str, Any]
    rateChangeVsPrior: list[dict[str, Any]]
    requestId: str
    resultId: str
    resultVersion: int
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0"]
    sensitivities: list[dict[str, Any]]
    status: Literal["PRICED"]
    supersedesResultId: None | str | str
    treatyId: str
    underwriterDecision: None | dict[str, Any] | dict[str, Any]
    underwritingYear: int
    termsDraftingRequestRef: str | None = None


class BlockedTechnicalPricingResult(ContractModel):
    assumptionsVersion: str
    auditEvents: list[dict[str, Any]]
    completedAt: str
    correlationId: str
    createdAt: str
    docType: Literal["TechnicalPricingResult"]
    engineVersion: str
    id: str
    layers: list[dict[str, Any]]
    partitionKey: str
    provenance: dict[str, Any]
    requestId: str
    resultId: str
    resultVersion: int
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0"]
    status: Literal["BLOCKED_PRECONDITION"]
    supersedesResultId: None | str | str
    treatyId: str
    underwriterDecision: None
    underwritingYear: int
    blockedReasons: list[str] = Field(..., min_length=1)
    reasons: list[str] = Field(..., min_length=1)
    preconditionFailures: list[str] = Field(..., min_length=1)


class FailedTechnicalPricingResult(ContractModel):
    assumptionsVersion: str
    auditEvents: list[dict[str, Any]]
    completedAt: str
    correlationId: str
    createdAt: str
    docType: Literal["TechnicalPricingResult"]
    engineVersion: str
    id: str
    layers: list[dict[str, Any]]
    partitionKey: str
    provenance: dict[str, Any]
    requestId: str
    resultId: str
    resultVersion: int
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0"]
    status: Literal["ERROR"]
    supersedesResultId: None | str | str
    treatyId: str
    underwriterDecision: None
    underwritingYear: int
    blockedReasons: list[str] = Field(..., min_length=1)
    processingErrors: list[str] = Field(..., min_length=1)


class TechnicalPricingResult(ContractModel):
    docType: Literal["TechnicalPricingResult"] | None = None
