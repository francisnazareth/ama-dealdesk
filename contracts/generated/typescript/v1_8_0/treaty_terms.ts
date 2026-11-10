// Generated from schemas/v1.8.0/treaty-terms.schema.json. Do not edit.
export interface TreatyTermsCedent {
  name: string;
  country: string;
  city: string;
  division?: string;
}

export interface TreatyTermsBroker {
  name: string;
  city: string;
}

export interface TreatyTermsPeriod {
  inception: string;
  expiry: string;
  basis: string;
}

export interface TreatyTermsLayersItem {
  name: string;
  limit: number;
  attachment: number;
  exhaustion: number;
  proposedRateOnLine: number;
  expiringRateOnLineBrokerStated: number;
  depositPremium100Pct: number;
  reinstatements: string;
}

export interface TreatyTermsHoursClauses {
  windstorm: number;
  hail: number;
  tornado: number;
  flood: number;
  earthquake: number;
}

export interface TreatyTermsSourceRef {
  fileName: string;
  section: string;
}

export interface TreatyTerms {
  id: string;
  docType: "TreatyTerms";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0" | "1.8.0";
  umr: string;
  cedent: TreatyTermsCedent;
  broker: TreatyTermsBroker;
  status: string;
  period: TreatyTermsPeriod;
  currency: string;
  layers: Array<TreatyTermsLayersItem>;
  programmeLimit: number;
  programmeAttachment: number;
  programmeTop: number;
  gnpiEstimate: number;
  depositPremiumTotal100Pct: number;
  hoursClauses: TreatyTermsHoursClauses;
  sourceRef: TreatyTermsSourceRef;
  programmeName?: string;
  interest?: string;
  territory?: string;
  perils?: string;
  expiringStructureNote?: string;
  gnpiPriorActual?: number;
  minimumAndDepositPct?: number;
  claimsAgreementThreshold?: number;
  brokeragePct?: number;
  clauseRefs?: Array<string>;
}
