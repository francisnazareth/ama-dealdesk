# Generated from schemas/v1.6.0/loss-history.schema.json. Do not edit.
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
    sheet: str | None = None
    rowRange: str | None = None


class LossEvent(ContractModel):
    eventId: str = Field(..., min_length=1)
    accidentYear: JsonInteger = Field(..., ge=1900)
    name: str = Field(..., min_length=1)
    dateOfLoss: date
    peril: str = Field(..., min_length=1)
    regions: list[str]
    grossIncurred: float = Field(..., ge=0)
    sourceRef: SourceRef
    confidence: Confidence
    grossIncurredNominal: float
    grossIncurredIndexed: float
    indexFactor: float
    keyAccountShareIndexed: float


class LossTriangle(ContractModel):
    accidentYears: list[Annotated[JsonInteger, Field(ge=1900)]]
    developmentAges: list[Annotated[JsonInteger, Field(ge=0)]]
    values: list[list[Annotated[float, Field(ge=0)] | None]]
    sourceRef: SourceRef
    confidence: Confidence


class LossTriangles(ContractModel):
    incurred: LossTriangle
    paid: LossTriangle


class LossHistory(ContractModel):
    schemaName: Literal["loss-history"]
    schemaVersion: Literal["1.6.0"]
    submissionId: str = Field(..., min_length=1)
    sourceRefs: list[SourceRef] = Field(..., min_length=1)
    currency: Currency
    events: list[LossEvent]
    triangles: LossTriangles
    valuationDate: date
    missingYears: list[Annotated[JsonInteger, Field(ge=1900)]]
    confidence: Confidence
    indexBasisYear: JsonInteger
    eventThreshold: float
    lossBasis: str
    yearsWithNoEventAboveThreshold: list[JsonInteger]
