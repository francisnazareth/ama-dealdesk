# Generated from schemas/v1.5.0/canonical-exposure.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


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


class CanonicalExposureDataset(ContractModel):
    id: str
    docType: Literal["CanonicalExposureDataset"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: JsonInteger
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    datasetId: str
    source: str
    granularity: str
    currency: str
    unitMultiplier: JsonInteger
    asAtDate: str
    inforceBasis: str
    sourceFiles: list[CanonicalExposureDatasetSourceFilesItem]
    records: list[CanonicalExposureDatasetRecordsItem]
    totals: CanonicalExposureDatasetTotals
    gnpi: CanonicalExposureDatasetGnpi
    dataQuality: CanonicalExposureDatasetDataQuality
    submissionId: str | None = None
    keyAccounts: list[CanonicalExposureDatasetKeyAccountsItem] | None = None
