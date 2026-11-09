# Generated from schemas/v1.5.0/pricing-assumptions.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class PricingAssumptionsExperience(ContractModel):
    periodStart: JsonInteger
    periodEnd: JsonInteger
    applyDevelopment: bool
    developmentMethod: str
    includeImputedYears: bool
    indexBasis: str


class PricingAssumptionsExposureDataQualityLoadsItem(ContractModel):
    appliesWhen: str
    loadPct: float
    reason: str


class PricingAssumptionsExposure(ContractModel):
    blendWeightVendorA: float
    vendorBFloodFromVendorAScale: JsonInteger
    dataQualityLoads: list[PricingAssumptionsExposureDataQualityLoadsItem]


class PricingAssumptionsCredibilityFixedZ(ContractModel):
    pass


class PricingAssumptionsCredibility(ContractModel):
    method: str
    fullCredibilityEventCount: JsonInteger
    maxZ: float
    fixedZ: PricingAssumptionsCredibilityFixedZ


class PricingAssumptionsLoadings(ContractModel):
    costOfCapital: float
    capitalReturnPeriod: JsonInteger
    capitalMeasure: str
    diversificationFactor: float
    internalExpense: float
    brokerage: float
    creditReinstatementPremium: bool
    reinstatementPremiumPct: JsonInteger
    minimumRateOnLine: float | None = Field(None, ge=0, le=1)


class PricingAssumptionsRecommendationActions(ContractModel):
    ACCEPT: str
    ACCEPT_WITH_NOTE: str
    COUNTER_OFFER: str


class PricingAssumptionsRecommendation(ContractModel):
    adequateMin: JsonInteger
    marginalMin: float
    roundRolTo: float
    actions: PricingAssumptionsRecommendationActions


class PricingAssumptionsSensitivitiesItemOverrides(ContractModel):
    exposure_blendWeightVendorA: JsonInteger | None = Field(None, alias="exposure.blendWeightVendorA")
    credibility_maxZ: JsonInteger | None = Field(None, alias="credibility.maxZ")
    exposure_shock: float | None = Field(None, alias="exposure.shock")
    loadings_costOfCapital: float | None = Field(None, alias="loadings.costOfCapital")


class PricingAssumptionsSensitivitiesItem(ContractModel):
    id: str
    label: str
    overrides: PricingAssumptionsSensitivitiesItemOverrides


class PricingAssumptions(ContractModel):
    id: str
    docType: Literal["PricingAssumptions"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    version: str
    effectiveFrom: str
    approvedBy: str
    approvalRef: str
    lineOfBusiness: str
    territory: str
    experience: PricingAssumptionsExperience
    exposure: PricingAssumptionsExposure
    credibility: PricingAssumptionsCredibility
    loadings: PricingAssumptionsLoadings
    recommendation: PricingAssumptionsRecommendation
    sensitivities: list[PricingAssumptionsSensitivitiesItem]
    changeLog: list[Annotated[str, Field(min_length=1)]] | None = Field(None, min_length=1)
