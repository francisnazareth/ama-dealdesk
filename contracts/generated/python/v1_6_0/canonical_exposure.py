# Generated from schemas/v1.6.0/canonical-exposure.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator
from .common import Confidence, Currency, Issue


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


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
    originalValues: dict[str, str | float | None] = None


class Region(ContractModel):
    name: str = Field(..., min_length=1)
    code: str = Field(..., pattern="^DE-[A-Z-]+$")


class ExposureRecord(ContractModel):
    recordId: str = Field(..., min_length=1)
    country: Literal["DE"]
    region: Region
    geocodeQuality: Literal["location", "postcode", "city", "region", "country", "unknown"]
    lineOfBusiness: str
    policyCount: JsonInteger | None = Field(None, ge=0)
    locationCount: JsonInteger | None = Field(None, ge=0)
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
    lineOfBusiness: str
    tivTotal: float = Field(..., ge=0)


class ExposureTotals(ContractModel):
    tivTotal: float = Field(..., ge=0)
    priorTivTotal: float = Field(..., ge=0)
    byRegion: list[RegionTotal]
    byLineOfBusiness: list[LineOfBusinessTotal]
    reconciledToSourceTotal: bool
    reconciliationDelta: float


class GnpiLine(ContractModel):
    lineOfBusiness: str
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


class CanonicalExposureDatasetSourceFilesItem(ContractModel):
    fileName: str
    sha256: str
    documentType: str


class CanonicalExposureDatasetRecordsItem(ContractModel):
    recordId: str
    country: str
    region: str
    regionCode: str
    lineOfBusiness: str
    geocodeQuality: str
    policyCount: JsonInteger
    locationCount: JsonInteger
    tivTotal: JsonInteger
    floodZoneShareHigh: float | float | float | float | float | float | float | float | float | None | float | float | float | float | float | float | float | float | float | float | float | float | float | float | float | float | float | float | float | float
    dataStatus: str
    confidence: float
    priorPeriodTivTotal: JsonInteger | None = None
    priorPeriodSource: str | None = None
    notes: str | None = None
    lineOfBusinessLabel: str | None = Field(None, min_length=1)


class CanonicalExposureDatasetTotalsByRegionItem(ContractModel):
    regionCode: str
    tivTotal: JsonInteger


class CanonicalExposureDatasetTotalsByLineOfBusinessItem(ContractModel):
    lineOfBusiness: str
    tivTotal: JsonInteger


class CanonicalExposureDatasetTotals(ContractModel):
    tivTotal: JsonInteger
    byRegion: list[CanonicalExposureDatasetTotalsByRegionItem]
    byLineOfBusiness: list[CanonicalExposureDatasetTotalsByLineOfBusinessItem]
    reconciledToSourceTotal: bool
    reconciliationDelta: JsonInteger
    priorTivTotalBrokerStated: JsonInteger | None = None
    biTivIncluded: JsonInteger | None = Field(None, ge=0)


class CanonicalExposureDatasetGnpiByLineOfBusinessItem(ContractModel):
    lineOfBusiness: str
    gnpi: JsonInteger


class CanonicalExposureDatasetGnpi(ContractModel):
    period: JsonInteger
    total: JsonInteger
    byLineOfBusiness: list[CanonicalExposureDatasetGnpiByLineOfBusinessItem]


class CanonicalExposureDatasetDataQualityIssuesItemVariant2(ContractModel):
    id: str = Field(..., min_length=1)
    severity: Literal["info", "warning", "error", "blocking"]
    category: str = Field(..., min_length=1)
    message: str = Field(..., min_length=1)
    documentRefs: list[Annotated[str, Field(min_length=1)]]


class CanonicalExposureDatasetDataQuality(ContractModel):
    completenessScore: float
    geocodingScore: float
    issues: list[Annotated[str, Field(min_length=1)] | CanonicalExposureDatasetDataQualityIssuesItemVariant2]


class CanonicalExposureDatasetKeyAccountsItemByRegionItem(ContractModel):
    regionCode: str = Field(..., pattern="^[A-Z]{2}-[A-Z0-9-]+$")
    tivTotal: JsonInteger = Field(..., ge=0)
    locationCount: JsonInteger = Field(..., ge=0)


class CanonicalExposureDatasetKeyAccountsItemTopSitesItem(ContractModel):
    siteId: str = Field(..., min_length=1)
    siteType: str = Field(..., min_length=1)
    regionCode: str = Field(..., pattern="^[A-Z]{2}-[A-Z0-9-]+$")
    pdTiv: JsonInteger = Field(..., ge=0)
    biTiv: JsonInteger = Field(..., ge=0)
    floodZone: str = Field(..., pattern="^ZUERS [1-4]$")
    geocodeQuality: Literal["street", "postcode_centroid"]
    note: str | None


class CanonicalExposureDatasetKeyAccountsItem(ContractModel):
    accountId: str = Field(..., pattern="^KA-[A-Z0-9][A-Z0-9-]*$")
    name: str = Field(..., min_length=1)
    description: str = Field(..., min_length=1)
    disclaimer: str = Field(..., min_length=1)
    tivTotal: JsonInteger = Field(..., ge=0)
    locationCount: JsonInteger = Field(..., ge=0)
    byRegion: list[CanonicalExposureDatasetKeyAccountsItemByRegionItem]
    priorPeriodTivTotal: JsonInteger | None = Field(None, ge=0)
    priorLocationCount: JsonInteger | None = Field(None, ge=0)
    ungeocodedLocations: JsonInteger | None = Field(None, ge=0)
    topSites: list[CanonicalExposureDatasetKeyAccountsItemTopSitesItem] | None = None
    biTivAllSites: JsonInteger | None = Field(None, ge=0)


class CanonicalExposure(ContractModel):
    schemaName: Literal["canonical-exposure"]
    schemaVersion: Literal["1.6.0"]
    datasetId: str = Field(..., min_length=1)
    submissionId: str = Field(..., min_length=1)
    createdAt: datetime
    sourceFiles: list[SourceFile] = Field(..., min_length=1)
    granularity: Literal["location", "aggregate_region", "aggregate_country"]
    currency: Currency
    unitMultiplier: JsonInteger = Field(..., ge=1)
    asAtDate: date
    inforceBasis: Literal["actual", "estimated"]
    records: list[ExposureRecord] = Field(..., min_length=1)
    totals: ExposureTotals
    gnpi: GnpiSummary
    dataQuality: DataQuality
    keyAccounts: list[CanonicalExposureDatasetKeyAccountsItem] | None = None
