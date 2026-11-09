# Generated from schemas/v1.5.0/bound-treaty-terms.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class BoundTreatyTermsCedent(ContractModel):
    name: str
    country: str
    city: str
    division: str | None = Field(None, min_length=1)


class BoundTreatyTermsBroker(ContractModel):
    name: str
    city: str


class BoundTreatyTermsPeriod(ContractModel):
    inception: str
    expiry: str
    basis: str


class BoundTreatyTermsLayersItem(ContractModel):
    name: str
    limit: JsonInteger
    attachment: JsonInteger
    exhaustion: JsonInteger
    rateOnLine: float
    depositPremium100Pct: JsonInteger
    reinstatements: str


class BoundTreatyTermsGnpi(ContractModel):
    estimateAtBinding: JsonInteger
    actualFinal: JsonInteger


class BoundTreatyTermsHoursClauses(ContractModel):
    windstorm: JsonInteger
    hail: JsonInteger
    tornado: JsonInteger
    flood: JsonInteger
    earthquake: JsonInteger


class BoundTreatyTermsPricingBasis(ContractModel):
    exposureDatasetId: str
    catModelResultsId: str
    lossHistoryId: str


class BoundTreatyTerms(ContractModel):
    id: str
    docType: Literal["BoundTreatyTerms"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: JsonInteger
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    umr: str
    cedent: BoundTreatyTermsCedent
    broker: BoundTreatyTermsBroker
    status: str
    boundDate: str
    leadReinsurer: str
    ourSignedLinePct: float
    period: BoundTreatyTermsPeriod
    currency: str
    layers: list[BoundTreatyTermsLayersItem]
    programmeLimit: JsonInteger
    programmeAttachment: JsonInteger
    programmeTop: JsonInteger
    gnpi: BoundTreatyTermsGnpi
    depositPremiumTotal100Pct: JsonInteger
    hoursClauses: BoundTreatyTermsHoursClauses
    pricingBasis: BoundTreatyTermsPricingBasis
