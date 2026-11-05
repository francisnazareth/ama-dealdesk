# Generated from schemas/v1.0.0/treaty-terms.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field
from .common import Confidence, Currency


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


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


class ContractPeriod(ContractModel):
    start: date
    end: date
    basis: Literal["losses_occurring", "risks_attaching"]
    confidence: Confidence


class HoursClause(ContractModel):
    perils: list[str] = Field(..., min_length=1)
    hours: int = Field(..., ge=1)


class TreatyTerms(ContractModel):
    schemaName: Literal["treaty-terms"]
    schemaVersion: Literal["1.0.0"]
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
