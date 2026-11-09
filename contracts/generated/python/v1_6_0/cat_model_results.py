# Generated from schemas/v1.6.0/cat-model-results.schema.json. Do not edit.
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
    cellRange: str | None = None


class ModelRun(ContractModel):
    vendor: str
    version: str
    runId: str
    perilsModelled: list[str]
    tivModelled: JsonInteger
    locationsModelled: JsonInteger
    sourceRefs: list[SourceRef] = Field(..., min_length=1)
    confidence: Confidence
    product: str
    floodModuleVersion: str | None = None
    runDate: str
    exposureSnapshot: str
    demandSurge: bool
    secondaryUncertainty: bool
    floodTreatment: str | None = None
    locationsDropped: JsonInteger | None = Field(None, ge=0)
    businessInterruptionModelled: bool | None = None
    biTivExcluded: JsonInteger | None = Field(None, ge=0)
    stochasticCatalogueYears: JsonInteger | None = Field(None, ge=1)
    tivDropped: JsonInteger | None = Field(None, ge=0)
    droppedNote: str | None = Field(None, min_length=1)


class CurvePoint(ContractModel):
    returnPeriod: JsonInteger = Field(..., ge=1)
    modelA: float = Field(..., ge=0)
    modelB: float = Field(..., ge=0)
    blended: float = Field(..., ge=0)


class PerilLoss(ContractModel):
    peril: str = Field(..., min_length=1)
    modelA: float = Field(..., ge=0)
    modelB: float = Field(..., ge=0)
    blended: float = Field(..., ge=0)
    vendorBBasis: str


class LayerLossCost(ContractModel):
    layer: str = Field(..., min_length=1)
    limit: float = Field(..., ge=0)
    attachment: float = Field(..., ge=0)
    modelA: float = Field(..., ge=0)
    modelB: float = Field(..., ge=0)
    blended: float = Field(..., ge=0)
    lossOnLine: float = Field(..., ge=0, le=1)
    probAttachVendorA: float | None = Field(None, ge=0, le=1)
    probAttachVendorB: float | None = Field(None, ge=0, le=1)
    probExhaustVendorA: float | None = Field(None, ge=0, le=1)
    probExhaustVendorB: float | None = Field(None, ge=0, le=1)


class CatModelResults(ContractModel):
    schemaName: Literal["cat-model-results"]
    schemaVersion: Literal["1.6.0"]
    submissionId: str = Field(..., min_length=1)
    sourceRefs: list[SourceRef] = Field(..., min_length=1)
    currency: Currency
    runs: list[ModelRun] = Field(..., min_length=1)
    oep: list[CurvePoint] = Field(..., min_length=1)
    aep: list[CurvePoint] = Field(..., min_length=1)
    aalByPeril: list[PerilLoss]
    layerLossCost: list[LayerLossCost]
    confidence: Confidence
    lossPerspective: str
    blendWeightVendorA: float = Field(..., ge=0, le=1)
