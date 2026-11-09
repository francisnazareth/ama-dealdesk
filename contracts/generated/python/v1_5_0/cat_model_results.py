# Generated from schemas/v1.5.0/cat-model-results.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class CatModelResultsRunsItem(ContractModel):
    vendor: str
    product: str
    version: str
    floodModuleVersion: str | None = None
    runId: str
    runDate: str
    exposureSnapshot: str
    tivModelled: JsonInteger
    locationsModelled: JsonInteger
    perilsModelled: list[str]
    demandSurge: bool
    secondaryUncertainty: bool
    floodTreatment: str | None = None
    locationsDropped: JsonInteger | None = Field(None, ge=0)
    businessInterruptionModelled: bool | None = None
    biTivExcluded: JsonInteger | None = Field(None, ge=0)
    stochasticCatalogueYears: JsonInteger | None = Field(None, ge=1)
    tivDropped: JsonInteger | None = Field(None, ge=0)
    droppedNote: str | None = Field(None, min_length=1)


class CatModelResultsOepItem(ContractModel):
    returnPeriod: JsonInteger
    exceedanceProbability: float
    vendorA: JsonInteger
    vendorB: JsonInteger
    blended: JsonInteger


class CatModelResultsAepItem(ContractModel):
    returnPeriod: JsonInteger
    exceedanceProbability: float
    vendorA: JsonInteger
    vendorB: JsonInteger
    blended: JsonInteger


class CatModelResultsAalByPerilItem(ContractModel):
    peril: str
    vendorA: JsonInteger
    vendorB: float
    blended: JsonInteger
    vendorBBasis: str


class CatModelResultsAalTotal(ContractModel):
    vendorA: JsonInteger
    vendorB: JsonInteger
    blended: JsonInteger


class CatModelResultsLayerLossCostItem(ContractModel):
    layer: str
    limit: JsonInteger
    attachment: JsonInteger
    expectedLossVendorA: JsonInteger
    expectedLossVendorB: JsonInteger
    expectedLossBlended: float
    lossOnLineBlended: float
    probAttachVendorA: float
    probAttachVendorB: float
    probExhaustVendorA: float
    probExhaustVendorB: float


class CatModelResults(ContractModel):
    id: str
    docType: Literal["CatModelResults"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: JsonInteger
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    usedForPricing: bool
    blendWeightVendorA: float
    lossPerspective: str
    currency: str
    runs: list[CatModelResultsRunsItem]
    oep: list[CatModelResultsOepItem]
    aep: list[CatModelResultsAepItem]
    aalByPeril: list[CatModelResultsAalByPerilItem]
    aalTotal: CatModelResultsAalTotal
    layerLossCost: list[CatModelResultsLayerLossCostItem]
