# Generated from schemas/v1.0.0/cat-model-results.schema.json. Do not edit.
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
    cellRange: str | None = None


class ModelRun(ContractModel):
    vendor: str = Field(..., min_length=1)
    version: str = Field(..., min_length=1)
    runId: str = Field(..., min_length=1)
    perilsModelled: list[str] = Field(..., min_length=1)
    tivModelled: float = Field(..., ge=0)
    locationsModelled: int = Field(..., ge=0)
    sourceRefs: list[SourceRef] = Field(..., min_length=1)
    confidence: Confidence


class CurvePoint(ContractModel):
    returnPeriod: int = Field(..., ge=1)
    modelA: float = Field(..., ge=0)
    modelB: float = Field(..., ge=0)
    blended: float = Field(..., ge=0)


class PerilLoss(ContractModel):
    peril: str = Field(..., min_length=1)
    modelA: float = Field(..., ge=0)
    modelB: float = Field(..., ge=0)
    blended: float = Field(..., ge=0)


class LayerLossCost(ContractModel):
    layer: str = Field(..., min_length=1)
    limit: float = Field(..., ge=0)
    attachment: float = Field(..., ge=0)
    modelA: float = Field(..., ge=0)
    modelB: float = Field(..., ge=0)
    blended: float = Field(..., ge=0)
    lossOnLine: float = Field(..., ge=0, le=1)


class CatModelResults(ContractModel):
    schemaName: Literal["cat-model-results"]
    schemaVersion: Literal["1.0.0"]
    submissionId: str = Field(..., min_length=1)
    sourceRefs: list[SourceRef] = Field(..., min_length=1)
    currency: Currency
    runs: list[ModelRun] = Field(..., min_length=1)
    oep: list[CurvePoint] = Field(..., min_length=1)
    aep: list[CurvePoint] = Field(..., min_length=1)
    aalByPeril: list[PerilLoss]
    layerLossCost: list[LayerLossCost]
    confidence: Confidence
