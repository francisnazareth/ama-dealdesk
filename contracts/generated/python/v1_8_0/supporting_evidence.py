# Generated from schemas/v1.8.0/supporting-evidence.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class SourceRef(ContractModel):
    fileName: str
    sha256: str = Field(..., pattern="^[a-f0-9]{64}$")
    row: JsonInteger | None = Field(None, ge=2)


class SourceFile(ContractModel):
    fileName: str
    sha256: str = Field(..., pattern="^[a-f0-9]{64}$")
    contentType: str


class SiteGeocode(ContractModel):
    site_id: str
    account: str
    site_type: str
    federal_state: str
    region_code: str
    city: str
    postcode: str
    latitude: float | None
    longitude: float | None
    geocode_quality: str
    flood_zone_zuers: str
    pd_tiv_eur_m: float | None
    bi_tiv_eur_m: float | None
    previous_geocode: str
    note: str
    sourceRef: SourceRef


class HailResistance(ContractModel):
    site_id: str
    policy_id: str
    district: str
    postcode: str
    glass_type: str
    hail_resistance_class: str
    class_source: str
    glasshouse_area_m2: JsonInteger | None
    tiv_eur_m: float | None
    year_built: JsonInteger | None
    new_capacity_2027: str
    sourceRef: SourceRef


class Recommendation(ContractModel):
    reference: str
    recommendation: str
    priority: Literal["High", "Medium", "Low"]
    dueDate: date


class RiskSurvey(ContractModel):
    siteId: str
    surveyDate: date
    reportDate: date
    sourceRef: SourceRef
    sourceStatus: str
    paragraphs: list[str]
    recommendations: list[Recommendation]
    acceptance: Literal["subject_to_R1_R2"]
    reviewStatus: Literal["pending_review"]


class EvidenceIssue(ContractModel):
    code: Literal["survey_subjectivities", "future_dated_survey", "unknown_hail_class", "flood_zone_conflict", "demo_pending_review"]
    severity: Literal["info", "warning", "critical"]
    message: str
    sourceRef: SourceRef | None = None


class LegacyConfirmedEvent(ContractModel):
    record_type: Literal["EVENT"]
    accident_year: JsonInteger | None
    event_id: str
    event: str
    date_of_loss: str
    peril: str
    main_regions: str
    gross_incurred_nominal_eur_m: float | None
    index_factor_to_2027: float | None
    gross_incurred_2027_indexed_eur_m: float | None
    of_which_agravis_indexed_eur_m: float | None
    development_age_months: JsonInteger | None
    incurred_cumulative_2027_indexed_eur_m: float | None
    paid_cumulative_2027_indexed_eur_m: float | None
    valuation_date: str
    index_basis: str
    note: str
    sourceRef: SourceRef


class AccountConfirmedEvent(ContractModel):
    record_type: Literal["EVENT"]
    accident_year: JsonInteger | None
    event_id: str
    event: str
    date_of_loss: str
    peril: str
    main_regions: str
    gross_incurred_nominal_eur_m: float | None
    index_factor_to_2027: float | None
    gross_incurred_2027_indexed_eur_m: float | None
    development_age_months: JsonInteger | None
    incurred_cumulative_2027_indexed_eur_m: float | None
    paid_cumulative_2027_indexed_eur_m: float | None
    valuation_date: str
    index_basis: str
    note: str
    sourceRef: SourceRef
    key_account_id: str = Field(..., pattern="^KA-[A-Z0-9]+(?:-[A-Z0-9]+)*$")
    of_which_key_account_indexed_eur_m: float | None


class ConfirmedEvent(RootModel[LegacyConfirmedEvent | AccountConfirmedEvent]):
    pass


class LegacyConfirmedDevelopment(ContractModel):
    record_type: Literal["DEVELOPMENT"]
    accident_year: JsonInteger | None
    event_id: str
    event: str
    date_of_loss: str
    peril: str
    main_regions: str
    gross_incurred_nominal_eur_m: float | None
    index_factor_to_2027: float | None
    gross_incurred_2027_indexed_eur_m: float | None
    of_which_agravis_indexed_eur_m: float | None
    development_age_months: JsonInteger | None
    incurred_cumulative_2027_indexed_eur_m: float | None
    paid_cumulative_2027_indexed_eur_m: float | None
    valuation_date: str
    index_basis: str
    note: str
    sourceRef: SourceRef


class AccountConfirmedDevelopment(ContractModel):
    record_type: Literal["DEVELOPMENT"]
    accident_year: JsonInteger | None
    event_id: str
    event: str
    date_of_loss: str
    peril: str
    main_regions: str
    gross_incurred_nominal_eur_m: float | None
    index_factor_to_2027: float | None
    gross_incurred_2027_indexed_eur_m: float | None
    development_age_months: JsonInteger | None
    incurred_cumulative_2027_indexed_eur_m: float | None
    paid_cumulative_2027_indexed_eur_m: float | None
    valuation_date: str
    index_basis: str
    note: str
    sourceRef: SourceRef
    key_account_id: str = Field(..., pattern="^KA-[A-Z0-9]+(?:-[A-Z0-9]+)*$")
    of_which_key_account_indexed_eur_m: float | None


class ConfirmedDevelopment(RootModel[LegacyConfirmedDevelopment | AccountConfirmedDevelopment]):
    pass


class LossConfirmation(ContractModel):
    events: list[ConfirmedEvent]
    development: list[ConfirmedDevelopment]


class SupportingEvidence(ContractModel):
    schemaVersion: Literal["1.6.0", "1.8.0"]
    umr: str = Field(..., min_length=1)
    asOfDate: date
    usage: Literal["demonstration"]
    reviewStatus: Literal["pending_review"]
    sourceFiles: list[SourceFile] = Field(..., min_length=1)
    siteGeocodes: list[SiteGeocode]
    lossConfirmation: LossConfirmation | None
    hailResistance: list[HailResistance]
    riskSurveys: list[RiskSurvey]
    issues: list[EvidenceIssue]
    id: str = Field(..., pattern="^supporting-evidence-[a-f0-9]{64}$")
    docType: Literal["SupportingEvidence"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    scenarioId: str
    underwritingYear: JsonInteger
