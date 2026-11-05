# Generated from schemas/v1.0.0/canonical-exposure.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field
from .common import Confidence, Currency, Issue


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SourceFile(ContractModel):
    fileId: str = Field(..., min_length=1)
    fileName: str = Field(..., min_length=1)
    sha256: str = Field(..., pattern="^[a-f0-9]{64}$")
    documentType: Literal["exposure_schedule"]


class SourceReference(ContractModel):
    fileId: str = Field(..., min_length=1)
    sheet: str | None = None
    rowRange: str | None = None
    cellRange: str | None = None
    originalValues: dict[str, Any] | None = None


class Region(ContractModel):
    name: str = Field(..., min_length=1)
    code: str = Field(..., pattern="^DE-[A-Z]+$")


class ExposureRecord(ContractModel):
    recordId: str = Field(..., min_length=1)
    country: Literal["DE"]
    region: Region
    geocodeQuality: Literal["location", "postcode", "city", "region", "country", "unknown"]
    lineOfBusiness: Literal["residential", "commercial", "industrial", "agricultural", "unknown"]
    policyCount: int | None = Field(None, ge=0)
    locationCount: int | None = Field(None, ge=0)
    tivTotal: float = Field(..., ge=0)
    priorPeriodTivTotal: float = Field(..., ge=0)
    floodZoneShareHigh: float | None = Field(None, ge=0, le=1)
    sourceRef: SourceReference
    confidence: Confidence
    dataStatus: Literal["complete", "missing_split"]


class RegionTotal(ContractModel):
    region: Region
    tivTotal: float = Field(..., ge=0)


class LineOfBusinessTotal(ContractModel):
    lineOfBusiness: Literal["residential", "commercial", "industrial", "agricultural", "unknown"]
    tivTotal: float = Field(..., ge=0)


class ExposureTotals(ContractModel):
    tivTotal: float = Field(..., ge=0)
    priorTivTotal: float = Field(..., ge=0)
    byRegion: list[RegionTotal]
    byLineOfBusiness: list[LineOfBusinessTotal]
    reconciledToSourceTotal: bool
    reconciliationDelta: float


class GnpiLine(ContractModel):
    lineOfBusiness: Literal["residential", "commercial", "industrial", "agricultural", "unknown"]
    total: float = Field(..., ge=0)
    sourceRef: SourceReference


class GnpiSummary(ContractModel):
    period: str = Field(..., pattern="^\\d{4}$")
    total: float = Field(..., ge=0)
    byLineOfBusiness: list[GnpiLine]


class DataQuality(ContractModel):
    completenessScore: Confidence
    geocodingScore: Confidence
    issues: list[Issue]


class CanonicalExposure(ContractModel):
    schemaName: Literal["canonical-exposure"]
    schemaVersion: Literal["1.0.0"]
    datasetId: str = Field(..., min_length=1)
    submissionId: str = Field(..., min_length=1)
    createdAt: datetime
    sourceFiles: list[SourceFile] = Field(..., min_length=1)
    granularity: Literal["location", "aggregate_region", "aggregate_country"]
    currency: Currency
    unitMultiplier: int = Field(..., ge=1)
    asAtDate: date
    inforceBasis: Literal["actual", "estimated"]
    records: list[ExposureRecord] = Field(..., min_length=1)
    totals: ExposureTotals
    gnpi: GnpiSummary
    dataQuality: DataQuality
