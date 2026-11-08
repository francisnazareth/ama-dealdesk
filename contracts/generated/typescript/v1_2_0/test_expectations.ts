// Generated from schemas/v1.2.0/test-expectations.schema.json. Do not edit.
export interface TestExpectations {
  id: string;
  docType: "TestExpectations";
  partitionKey: string;
  treatyId: string;
  findings?: Array<{
  rule: string;
  level?: string;
  brokerStated?: number;
  bound?: number;
  deltaPct?: number;
  escalate: boolean;
  regionCode?: string;
  current?: number | number | number | number | number | number | number | number | number | number | number | number | number | number | number | string | string;
  priorBound?: number;
  deltaPctVsBrokerStated?: number;
  lineOfBusiness?: string;
  vendor?: string;
  tivModelled?: number;
  scheduleTiv?: number;
  metric?: string;
  prior?: number | number | string | string;
  tivDeltaPct?: number;
  note?: string;
  layer?: string;
  priorLimit?: number;
  currentLimit?: number;
  programmeTopPrior?: number;
  programmeTopCurrent?: number;
  event?: string;
  priorIndexedRestated?: number;
  currentIndexed?: number;
  accidentYear?: number;
  action?: string;
  priorIncurredLatest?: number;
  restated?: number;
}>;
  engineVersion?: string;
  assumptionsVersion?: string;
  tolerance?: {
  money: number;
  ratio: number;
};
  development?: {
  incurredAgeToAgeFactors: Array<number>;
  cumulativeToUltimate: Array<number>;
};
  eventsUsed?: Array<{
  event: string;
  accidentYear: number;
  indexed: number;
  ageMonths: number | number | number | number | number | number | number | null;
  cdf: number;
  ultimate: number;
  imputed: boolean;
}>;
  exposureAdjustments?: Array<{
  id: string;
  vendor: string;
  factor: number;
  basis: string;
}>;
  layers?: Array<{
  layer: string;
  limit: number;
  attachment: number;
  exposure: {
  elVendorA: number;
  elVendorB: number;
  elBlendedAdjusted: number;
  dataQualityLoadPct: number;
};
  experience: {
  years: number;
  eventsHittingLayer: number;
  recoveries: Array<{
  event: string;
  accidentYear: number;
  recovery: number;
}>;
  burningCost: number;
};
  credibilityZ: number;
  expectedLoss: number;
  lossOnLine: number;
  capital: {
  returnPeriod: number;
  groundUpLoss: number;
  layerLoss: number;
  allocatedCapital: number;
};
  riskLoad: number;
  technicalPremium: number;
  technicalRateOnLine: number;
  proposedRateOnLine: number;
  proposedPremium: number;
  adequacyRatio: number;
  recommendation: string;
  counterOfferRateOnLine: number | number | null | null;
}>;
  programme?: {
  technicalPremium: number;
  proposedPremium: number;
  adequacyRatio: number;
};
  rateChangeVsPrior?: Array<{
  layer: string;
  priorRateOnLine: number;
  proposedRateOnLine: number;
  rolChangePct: number;
  priorLossOnLine: number;
  currentLossOnLine: number;
  lossOnLineChangePct: number;
  riskAdjustedRateChangePct: number;
  structureChanged: boolean;
}>;
  sensitivities?: Array<{
  id: string;
  label: string;
  technicalRateOnLine: {
  "Layer 1": number;
  "Layer 2": number;
  "Layer 3": number;
  "Layer 4": number;
};
  recommendation: {
  "Layer 1": string;
  "Layer 2": string;
  "Layer 3": string;
  "Layer 4": string;
};
  programmeAdequacyRatio: number;
}>;
  expectedFlags?: Array<{
  flag: string;
  layer?: string;
  adequacyRatio?: number;
  rolChangePct?: number;
  riskAdjustedRateChangePct?: number;
  issue?: string;
  loadPct?: number;
  accidentYear?: number;
  layerImpact?: string;
  sensitivity?: string;
  base?: string;
  sensitivity_result?: string;
}>;
}
