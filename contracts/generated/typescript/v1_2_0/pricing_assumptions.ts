// Generated from schemas/v1.2.0/pricing-assumptions.schema.json. Do not edit.
export interface PricingAssumptions {
  id: string;
  docType: "PricingAssumptions";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0";
  version: string;
  effectiveFrom: string;
  approvedBy: string;
  approvalRef: string;
  lineOfBusiness: string;
  territory: string;
  experience: {
  periodStart: number;
  periodEnd: number;
  applyDevelopment: boolean;
  developmentMethod: string;
  includeImputedYears: boolean;
  indexBasis: string;
};
  exposure: {
  blendWeightVendorA: number;
  vendorBFloodFromVendorAScale: number;
  dataQualityLoads: Array<{
  appliesWhen: string;
  loadPct: number;
  reason: string;
}>;
};
  credibility: {
  method: string;
  fullCredibilityEventCount: number;
  maxZ: number;
  fixedZ: Record<string, never>;
};
  loadings: {
  costOfCapital: number;
  capitalReturnPeriod: number;
  capitalMeasure: string;
  diversificationFactor: number;
  internalExpense: number;
  brokerage: number;
  creditReinstatementPremium: boolean;
  reinstatementPremiumPct: number;
};
  recommendation: {
  adequateMin: number;
  marginalMin: number;
  roundRolTo: number;
  actions: {
  ACCEPT: string;
  ACCEPT_WITH_NOTE: string;
  COUNTER_OFFER: string;
};
};
  sensitivities: Array<{
  id: string;
  label: string;
  overrides: {
  "exposure.blendWeightVendorA"?: number;
  "credibility.maxZ"?: number;
  "exposure.shock"?: number;
  "loadings.costOfCapital"?: number;
};
}>;
}
