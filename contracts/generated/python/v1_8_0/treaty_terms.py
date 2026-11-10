# Generated from schemas/v1.8.0/treaty-terms.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class TreatyTermsCedent(ContractModel):
    name: str
    country: str
    city: str
    division: str | None = Field(None, min_length=1)


class TreatyTermsBroker(ContractModel):
    name: str
    city: str


class TreatyTermsPeriod(ContractModel):
    inception: str
    expiry: str
    basis: str


class TreatyTermsLayersItem(ContractModel):
    name: str
    limit: JsonInteger
    attachment: JsonInteger
    exhaustion: JsonInteger
    proposedRateOnLine: float
    expiringRateOnLineBrokerStated: float
    depositPremium100Pct: JsonInteger
    reinstatements: str


class TreatyTermsHoursClauses(ContractModel):
    windstorm: JsonInteger
    hail: JsonInteger
    tornado: JsonInteger
    flood: JsonInteger
    earthquake: JsonInteger


class TreatyTermsSourceRef(ContractModel):
    fileName: str
    section: str


class TreatyTerms(ContractModel):
    id: str
    docType: Literal["TreatyTerms"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: JsonInteger
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0", "1.8.0"]
    umr: str
    cedent: TreatyTermsCedent
    broker: TreatyTermsBroker
    status: str
    period: TreatyTermsPeriod
    currency: str
    layers: list[TreatyTermsLayersItem]
    programmeLimit: JsonInteger
    programmeAttachment: JsonInteger
    programmeTop: JsonInteger
    gnpiEstimate: JsonInteger
    depositPremiumTotal100Pct: JsonInteger
    hoursClauses: TreatyTermsHoursClauses
    sourceRef: TreatyTermsSourceRef
    programmeName: str | None = Field(None, min_length=1)
    interest: str | None = Field(None, min_length=1)
    territory: str | None = Field(None, min_length=1)
    perils: str | None = Field(None, min_length=1)
    expiringStructureNote: str | None = Field(None, min_length=1)
    gnpiPriorActual: JsonInteger | None = Field(None, ge=0)
    minimumAndDepositPct: float | None = Field(None, ge=0, le=1)
    claimsAgreementThreshold: JsonInteger | None = Field(None, ge=0)
    brokeragePct: float | None = Field(None, ge=0, le=1)
    clauseRefs: list[Annotated[str, Field(pattern="^CL-[A-Z]+-[0-9]{3}$")]] | None = None
