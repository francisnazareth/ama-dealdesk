# Generated from schemas/v1.0.0/loss-history.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field
from .common import Confidence, Currency


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SourceRef(ContractModel):
    fileName: str = Field(..., min_length=1)
    sha256: str | None = Field(None, pattern="^[a-f0-9]{64}$")
    sheet: str | None = None
    rowRange: str | None = None


class LossEvent(ContractModel):
    eventId: str = Field(..., min_length=1)
    accidentYear: int = Field(..., ge=1900)
    name: str = Field(..., min_length=1)
    dateOfLoss: date
    peril: str = Field(..., min_length=1)
    regions: list[str]
    grossIncurred: float = Field(..., ge=0)
    sourceRef: SourceRef
    confidence: Confidence


class LossTriangle(ContractModel):
    accidentYears: list[int]
    developmentAges: list[int]
    values: list[list[float | None]]
    sourceRef: SourceRef
    confidence: Confidence


class LossTriangles(ContractModel):
    incurred: LossTriangle
    paid: LossTriangle


class LossHistory(ContractModel):
    schemaName: Literal["loss-history"]
    schemaVersion: Literal["1.0.0"]
    submissionId: str = Field(..., min_length=1)
    sourceRefs: list[SourceRef] = Field(..., min_length=1)
    currency: Currency
    events: list[LossEvent]
    triangles: LossTriangles
    valuationDate: date
    missingYears: list[int]
    confidence: Confidence
