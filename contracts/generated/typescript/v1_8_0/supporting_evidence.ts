// Generated from schemas/v1.8.0/supporting-evidence.schema.json. Do not edit.
export interface SourceRef {
  fileName: string;
  sha256: string;
  row?: number;
}

export interface SourceFile {
  fileName: string;
  sha256: string;
  contentType: string;
}

export interface SiteGeocode {
  site_id: string;
  account: string;
  site_type: string;
  federal_state: string;
  region_code: string;
  city: string;
  postcode: string;
  latitude: number | null;
  longitude: number | null;
  geocode_quality: string;
  flood_zone_zuers: string;
  pd_tiv_eur_m: number | null;
  bi_tiv_eur_m: number | null;
  previous_geocode: string;
  note: string;
  sourceRef: SourceRef;
}

export interface HailResistance {
  site_id: string;
  policy_id: string;
  district: string;
  postcode: string;
  glass_type: string;
  hail_resistance_class: string;
  class_source: string;
  glasshouse_area_m2: number | null;
  tiv_eur_m: number | null;
  year_built: number | null;
  new_capacity_2027: string;
  sourceRef: SourceRef;
}

export interface Recommendation {
  reference: string;
  recommendation: string;
  priority: "High" | "Medium" | "Low";
  dueDate: string;
}

export interface RiskSurvey {
  siteId: string;
  surveyDate: string;
  reportDate: string;
  sourceRef: SourceRef;
  sourceStatus: string;
  paragraphs: Array<string>;
  recommendations: Array<Recommendation>;
  acceptance: "subject_to_R1_R2";
  reviewStatus: "pending_review";
}

export interface EvidenceIssue {
  code: "survey_subjectivities" | "future_dated_survey" | "unknown_hail_class" | "flood_zone_conflict" | "demo_pending_review";
  severity: "info" | "warning" | "critical";
  message: string;
  sourceRef?: SourceRef;
}

export interface LegacyConfirmedEvent {
  record_type: "EVENT";
  accident_year: number | null;
  event_id: string;
  event: string;
  date_of_loss: string;
  peril: string;
  main_regions: string;
  gross_incurred_nominal_eur_m: number | null;
  index_factor_to_2027: number | null;
  gross_incurred_2027_indexed_eur_m: number | null;
  of_which_agravis_indexed_eur_m: number | null;
  development_age_months: number | null;
  incurred_cumulative_2027_indexed_eur_m: number | null;
  paid_cumulative_2027_indexed_eur_m: number | null;
  valuation_date: string;
  index_basis: string;
  note: string;
  sourceRef: SourceRef;
}

export interface AccountConfirmedEvent {
  record_type: "EVENT";
  accident_year: number | null;
  event_id: string;
  event: string;
  date_of_loss: string;
  peril: string;
  main_regions: string;
  gross_incurred_nominal_eur_m: number | null;
  index_factor_to_2027: number | null;
  gross_incurred_2027_indexed_eur_m: number | null;
  development_age_months: number | null;
  incurred_cumulative_2027_indexed_eur_m: number | null;
  paid_cumulative_2027_indexed_eur_m: number | null;
  valuation_date: string;
  index_basis: string;
  note: string;
  sourceRef: SourceRef;
  key_account_id: string;
  of_which_key_account_indexed_eur_m: number | null;
}

export type ConfirmedEvent = LegacyConfirmedEvent | AccountConfirmedEvent;

export interface LegacyConfirmedDevelopment {
  record_type: "DEVELOPMENT";
  accident_year: number | null;
  event_id: string;
  event: string;
  date_of_loss: string;
  peril: string;
  main_regions: string;
  gross_incurred_nominal_eur_m: number | null;
  index_factor_to_2027: number | null;
  gross_incurred_2027_indexed_eur_m: number | null;
  of_which_agravis_indexed_eur_m: number | null;
  development_age_months: number | null;
  incurred_cumulative_2027_indexed_eur_m: number | null;
  paid_cumulative_2027_indexed_eur_m: number | null;
  valuation_date: string;
  index_basis: string;
  note: string;
  sourceRef: SourceRef;
}

export interface AccountConfirmedDevelopment {
  record_type: "DEVELOPMENT";
  accident_year: number | null;
  event_id: string;
  event: string;
  date_of_loss: string;
  peril: string;
  main_regions: string;
  gross_incurred_nominal_eur_m: number | null;
  index_factor_to_2027: number | null;
  gross_incurred_2027_indexed_eur_m: number | null;
  development_age_months: number | null;
  incurred_cumulative_2027_indexed_eur_m: number | null;
  paid_cumulative_2027_indexed_eur_m: number | null;
  valuation_date: string;
  index_basis: string;
  note: string;
  sourceRef: SourceRef;
  key_account_id: string;
  of_which_key_account_indexed_eur_m: number | null;
}

export type ConfirmedDevelopment = LegacyConfirmedDevelopment | AccountConfirmedDevelopment;

export interface LossConfirmation {
  events: Array<ConfirmedEvent>;
  development: Array<ConfirmedDevelopment>;
}

export interface SupportingEvidence {
  schemaVersion: "1.6.0" | "1.8.0";
  umr: string;
  asOfDate: string;
  usage: "demonstration";
  reviewStatus: "pending_review";
  sourceFiles: Array<SourceFile>;
  siteGeocodes: Array<SiteGeocode>;
  lossConfirmation: LossConfirmation | null;
  hailResistance: Array<HailResistance>;
  riskSurveys: Array<RiskSurvey>;
  issues: Array<EvidenceIssue>;
  id: string;
  docType: "SupportingEvidence";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  scenarioId: string;
  underwritingYear: number;
}
