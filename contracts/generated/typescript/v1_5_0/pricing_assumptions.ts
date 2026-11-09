// Generated from schemas/v1.5.0/pricing-assumptions.schema.json. Do not edit.
export interface PricingAssumptionsExperience {
  periodStart: number;
  periodEnd: number;
  applyDevelopment: boolean;
  developmentMethod: string;
  includeImputedYears: boolean;
  indexBasis: string;
}

export interface PricingAssumptionsExposureDataQualityLoadsItem {
  appliesWhen: string;
  loadPct: number;
  reason: string;
}

export interface PricingAssumptionsExposure {
  blendWeightVendorA: number;
  vendorBFloodFromVendorAScale: number;
  dataQualityLoads: Array<PricingAssumptionsExposureDataQualityLoadsItem>;
}

export type PricingAssumptionsCredibilityFixedZ = Record<string, never>;

export interface PricingAssumptionsCredibility {
  method: string;
  fullCredibilityEventCount: number;
  maxZ: number;
  fixedZ: PricingAssumptionsCredibilityFixedZ;
}

export interface PricingAssumptionsLoadings {
  costOfCapital: number;
  capitalReturnPeriod: number;
  capitalMeasure: string;
  diversificationFactor: number;
  internalExpense: number;
  brokerage: number;
  creditReinstatementPremium: boolean;
  reinstatementPremiumPct: number;
  minimumRateOnLine?: number;
}

export interface PricingAssumptionsRecommendationActions {
  ACCEPT: string;
  ACCEPT_WITH_NOTE: string;
  COUNTER_OFFER: string;
}

export interface PricingAssumptionsRecommendation {
  adequateMin: number;
  marginalMin: number;
  roundRolTo: number;
  actions: PricingAssumptionsRecommendationActions;
}

export interface PricingAssumptionsSensitivitiesItemOverrides {
  "exposure.blendWeightVendorA"?: number;
  "credibility.maxZ"?: number;
  "exposure.shock"?: number;
  "loadings.costOfCapital"?: number;
}

export interface PricingAssumptionsSensitivitiesItem {
  id: string;
  label: string;
  overrides: PricingAssumptionsSensitivitiesItemOverrides;
}

export interface PricingAssumptions {
  id: string;
  docType: "PricingAssumptions";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  version: string;
  effectiveFrom: string;
  approvedBy: string;
  approvalRef: string;
  lineOfBusiness: string;
  territory: string;
  experience: PricingAssumptionsExperience;
  exposure: PricingAssumptionsExposure;
  credibility: PricingAssumptionsCredibility;
  loadings: PricingAssumptionsLoadings;
  recommendation: PricingAssumptionsRecommendation;
  sensitivities: Array<PricingAssumptionsSensitivitiesItem>;
  changeLog?: Array<string>;
}
