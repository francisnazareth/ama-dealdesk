# Generated from schemas/v1.2.0/technical-pricing-result.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TechnicalPricingResult(ContractModel):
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
    status: str
    supersedesResultId: None | str | str
    treatyId: str
    underwriterDecision: None | dict[str, Any] | dict[str, Any]
    underwritingYear: int
    termsDraftingRequestRef: str | None = None
