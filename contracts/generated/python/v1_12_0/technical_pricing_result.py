# Generated from schemas/v1.12.0/technical-pricing-result.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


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
    resultVersion: JsonInteger
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.12.0"]
    sensitivities: list[dict[str, Any]]
    status: Literal["PRICED"]
    supersedesResultId: None | str | str
    treatyId: str
    underwriterDecision: None | dict[str, Any] | dict[str, Any]
    underwritingYear: JsonInteger
    termsDraftingRequestRef: str | None = None
    programmeParticipation: dict[str, Any] | None = None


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
    resultVersion: JsonInteger
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.12.0"]
    status: Literal["BLOCKED_PRECONDITION"]
    supersedesResultId: None | str | str
    treatyId: str
    underwriterDecision: None
    underwritingYear: JsonInteger
    blockedReasons: list[Annotated[str, Field(min_length=1)]] = Field(..., min_length=1)
    reasons: list[Annotated[str, Field(min_length=1)]] = Field(..., min_length=1)
    preconditionFailures: list[Annotated[str, Field(min_length=1)]] = Field(..., min_length=1)
    programmeParticipation: dict[str, Any] | None = None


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
    resultVersion: JsonInteger
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.12.0"]
    status: Literal["ERROR"]
    supersedesResultId: None | str | str
    treatyId: str
    underwriterDecision: None
    underwritingYear: JsonInteger
    blockedReasons: list[Annotated[str, Field(min_length=1)]] = Field(..., min_length=1)
    processingErrors: list[Annotated[str, Field(min_length=1)]] = Field(..., min_length=1)
    programmeParticipation: dict[str, Any] | None = None


class TechnicalPricingResult(RootModel[PricedTechnicalPricingResult | BlockedTechnicalPricingResult | FailedTechnicalPricingResult]):
    pass
