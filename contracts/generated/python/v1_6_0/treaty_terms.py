# Generated from schemas/v1.6.0/treaty-terms.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator
from .common import Confidence, Currency


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class SourceRef(ContractModel):
    fileName: str = Field(..., min_length=1)
    sha256: str | None = Field(None, pattern="^[a-f0-9]{64}$")
    locator: str | None = Field(None, min_length=1)


class TreatyLayer(ContractModel):
    name: str = Field(..., min_length=1)
    limit: float = Field(..., ge=0)
    attachment: float = Field(..., ge=0)
    rateOnLine: float = Field(..., ge=0, le=1)
    expiringRateOnLine: float = Field(..., ge=0, le=1)
    reinstatements: str = Field(..., min_length=1)
    sourceRefs: list[SourceRef] = Field(..., min_length=1)
    confidence: Confidence
    depositPremium100Pct: float


class ContractPeriod(ContractModel):
    start: date
    end: date
    basis: Literal["losses_occurring", "risks_attaching"]
    confidence: Confidence


class HoursClause(ContractModel):
    perils: list[str] = Field(..., min_length=1)
    hours: JsonInteger = Field(..., ge=1)


class TreatyTerms(ContractModel):
    schemaName: Literal["treaty-terms"]
    schemaVersion: Literal["1.6.0"]
    submissionId: str = Field(..., min_length=1)
    sourceRefs: list[SourceRef] = Field(..., min_length=1)
    layers: list[TreatyLayer] = Field(..., min_length=1)
    period: ContractPeriod
    perils: list[str] = Field(..., min_length=1)
    territory: str = Field(..., min_length=1)
    hoursClauses: list[HoursClause]
    currency: Currency
    gnpiEstimate: float = Field(..., ge=0)
    depositPremium: float = Field(..., ge=0)
    clauseRefs: list[str]
    confidence: Confidence
    umr: str
    broker: dict[str, Any]
    interest: str | None = None
    perilsWording: str
