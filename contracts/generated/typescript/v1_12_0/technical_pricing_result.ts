// Generated from schemas/v1.12.0/technical-pricing-result.schema.json. Do not edit.
export interface PricedTechnicalPricingResult {
  assumptionsVersion: string;
  auditEvents: Array<{
  agentVersion: string;
  assumptionsVersion: string;
  correlationId: string;
  details: {
  numericGuardFallback?: boolean;
  layer?: string;
  action?: string;
  agreedRateOnLine?: number | null;
  decidedBy?: string;
  reason?: string;
  termsDraftingRequestId?: string;
  nextAgent?: string;
  beforeQuotedRol?: number | null;
  afterQuotedRol?: number;
  brokerRol?: number;
  technicalRol?: number;
  adequacy?: number;
  decision?: "ACCEPT_BROKER_TERMS" | "COUNTER_OFFER" | "DECLINE";
  rule?: string;
  requiredRole?: string;
  programmeParticipation?: {
  ourLinePct: number;
  placementRole: "Lead" | "Follow";
  decidedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  decidedAt: string;
};
};
  engineVersion: string;
  eventId: string;
  eventType: string;
  occurredAt: string;
  requestId: string;
  treatyId: string;
  resultId?: string;
}>;
  completedAt: string;
  correlationId: string;
  createdAt: string;
  development: {
  cumulativeToUltimate: Array<number>;
  incurredAgeToAgeFactors: Array<number>;
};
  docType: "TechnicalPricingResult";
  engineVersion: string;
  eventsUsed: Array<{
  accidentYear: number;
  ageMonths: number | number | number | number | number | number | number | null;
  cdf: number;
  event: string;
  imputed: boolean;
  indexed: number;
  ultimate: number;
}>;
  exposureAdjustments: Array<{
  basis: string;
  factor: number;
  id: string;
  vendor: string;
}>;
  flags: Array<{
  adequacyRatio?: number;
  flag: string;
  layer?: string;
  riskAdjustedRateChangePct?: number;
  rolChangePct?: number;
  issue?: string;
  loadPct?: number;
  accidentYear?: number;
  layerImpact?: string;
  base?: string;
  sensitivity?: string;
  sensitivity_result?: string;
}>;
  id: string;
  inputRefs: {
  catModel: {
  contentHash: string;
  id: string;
};
  lossHistory: {
  contentHash: string;
  id: string;
};
  priorCatModel: {
  contentHash: string;
  id: string;
};
  priorTerms: {
  contentHash: string;
  id: string;
};
  terms: {
  contentHash: string;
  id: string;
};
};
  layers: Array<{
  adequacyRatio: number;
  attachment: number;
  capital: {
  allocatedCapital: number;
  groundUpLoss: number;
  layerLoss: number;
  returnPeriod: number;
};
  counterOfferRateOnLine: number | number | null | null;
  credibilityZ: number;
  expectedLoss: number;
  experience: {
  burningCost: number;
  eventsHittingLayer: number;
  recoveries: Array<{
  accidentYear: number;
  event: string;
  recovery: number;
}>;
  years: number;
};
  exposure: {
  dataQualityLoadPct: number;
  elBlendedAdjusted: number;
  elVendorA: number;
  elVendorB: number;
};
  layer: string;
  limit: number;
  lossOnLine: number;
  proposedPremium: number;
  proposedRateOnLine: number;
  recommendation: string;
  riskLoad: number;
  technicalPremium: number;
  technicalRateOnLine: number;
  calculation?: {
  currency: string;
  blendWeightVendorA: number;
  exposureShock: number;
  exposureBase: number;
  dataQualityUplift: number;
  diversificationFactor: number;
  costOfCapital: number;
  brokerage: number;
  internalExpense: number;
  netRequiredPremium: number;
  expenseGrossedPremium: number;
  reinstatementPremiumPct: number;
  reinstatementCreditFactor: number;
  indicatedPremium: number;
  minimumRateOnLine: number;
  minimumPremium: number;
  minimumApplied: boolean;
};
}>;
  narrative: string;
  partitionKey: string;
  programme: {
  adequacyRatio: number;
  proposedPremium: number;
  technicalPremium: number;
};
  provenance: {
  agentVersion: string;
  assumptionsVersion: string;
  engineVersion: string;
  narrative: {
  llmDeployment: string;
  promptVersion: string;
};
  timestamps: {
  completedAt: string;
  requestedAt: string;
};
};
  rateChangeVsPrior: Array<{
  currentLossOnLine: number;
  layer: string;
  lossOnLineChangePct: number;
  priorLossOnLine: number;
  priorRateOnLine: number;
  proposedRateOnLine: number;
  riskAdjustedRateChangePct: number;
  rolChangePct: number;
  structureChanged: boolean;
}>;
  requestId: string;
  resultId: string;
  resultVersion: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.12.0";
  sensitivities: Array<{
  id: string;
  label: string;
  programmeAdequacyRatio: number;
  recommendation: {
  "Layer 1": string;
  "Layer 2": string;
  "Layer 3": string;
  "Layer 4": string;
};
  technicalRateOnLine: {
  "Layer 1": number;
  "Layer 2": number;
  "Layer 3": number;
  "Layer 4": number;
};
}>;
  status: "PRICED";
  supersedesResultId: null | string | string;
  treatyId: string;
  underwriterDecision: null | {
  status: string;
  layers: Array<{
  decisionId: string;
  layer: string;
  action: string;
  agreedRateOnLine: number | null;
  reason: string;
  decidedBy: string;
  decidedAt: string;
  brokerRol?: number;
  technicalRol?: number;
  engineCounterOfferRol?: number | null;
  quotedRol?: number;
  quotedPremium?: number;
  adequacy?: number;
  decision?: "ACCEPT_BROKER_TERMS" | "COUNTER_OFFER" | "DECLINE";
  status?: "CONFIRMED" | "ESCALATED";
}>;
  completedAt: null;
  programme?: {
  totalQuotedPremium: number;
  totalTechnicalPremium: number;
  programmeAdequacy: number;
};
} | {
  status: string;
  layers: Array<{
  decisionId: string;
  layer: string;
  action: string;
  agreedRateOnLine: number | null;
  reason: string;
  decidedBy: string;
  decidedAt: string;
  brokerRol?: number;
  technicalRol?: number;
  engineCounterOfferRol?: number | null;
  quotedRol?: number;
  quotedPremium?: number;
  adequacy?: number;
  decision?: "ACCEPT_BROKER_TERMS" | "COUNTER_OFFER" | "DECLINE";
  status?: "CONFIRMED" | "ESCALATED";
}>;
  completedAt: string;
  programme?: {
  totalQuotedPremium: number;
  totalTechnicalPremium: number;
  programmeAdequacy: number;
};
};
  underwritingYear: number;
  termsDraftingRequestRef?: string;
  programmeParticipation?: {
  ourLinePct: number;
  placementRole: "Lead" | "Follow";
  decidedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  decidedAt: string;
};
}

export interface BlockedTechnicalPricingResult {
  assumptionsVersion: string;
  auditEvents: Array<{
  agentVersion: string;
  assumptionsVersion: string;
  correlationId: string;
  details: {
  numericGuardFallback?: boolean;
  layer?: string;
  action?: string;
  agreedRateOnLine?: number;
  decidedBy?: string;
  reason?: string;
  termsDraftingRequestId?: string;
  nextAgent?: string;
  failures?: Array<string>;
  programmeParticipation?: {
  ourLinePct: number;
  placementRole: "Lead" | "Follow";
  decidedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  decidedAt: string;
};
};
  engineVersion: string;
  eventId: string;
  eventType: string;
  occurredAt: string;
  requestId: string;
  treatyId: string;
  resultId?: string;
}>;
  completedAt: string;
  correlationId: string;
  createdAt: string;
  docType: "TechnicalPricingResult";
  engineVersion: string;
  id: string;
  layers: Array<{
  adequacyRatio: number;
  attachment: number;
  capital: {
  allocatedCapital: number;
  groundUpLoss: number;
  layerLoss: number;
  returnPeriod: number;
};
  counterOfferRateOnLine: number | number | null | null;
  credibilityZ: number;
  expectedLoss: number;
  experience: {
  burningCost: number;
  eventsHittingLayer: number;
  recoveries: Array<{
  accidentYear: number;
  event: string;
  recovery: number;
}>;
  years: number;
};
  exposure: {
  dataQualityLoadPct: number;
  elBlendedAdjusted: number;
  elVendorA: number;
  elVendorB: number;
};
  layer: string;
  limit: number;
  lossOnLine: number;
  proposedPremium: number;
  proposedRateOnLine: number;
  recommendation: string;
  riskLoad: number;
  technicalPremium: number;
  technicalRateOnLine: number;
  calculation?: {
  currency: string;
  blendWeightVendorA: number;
  exposureShock: number;
  exposureBase: number;
  dataQualityUplift: number;
  diversificationFactor: number;
  costOfCapital: number;
  brokerage: number;
  internalExpense: number;
  netRequiredPremium: number;
  expenseGrossedPremium: number;
  reinstatementPremiumPct: number;
  reinstatementCreditFactor: number;
  indicatedPremium: number;
  minimumRateOnLine: number;
  minimumPremium: number;
  minimumApplied: boolean;
};
}>;
  partitionKey: string;
  provenance: {
  agentVersion: string;
  assumptionsVersion: string;
  engineVersion: string;
  narrative: {
  llmDeployment: string;
  promptVersion: string;
};
  timestamps: {
  completedAt: string;
  requestedAt: string;
};
};
  requestId: string;
  resultId: string;
  resultVersion: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.12.0";
  status: "BLOCKED_PRECONDITION";
  supersedesResultId: null | string | string;
  treatyId: string;
  underwriterDecision: null;
  underwritingYear: number;
  blockedReasons: Array<string>;
  reasons: Array<string>;
  preconditionFailures: Array<string>;
  programmeParticipation?: {
  ourLinePct: number;
  placementRole: "Lead" | "Follow";
  decidedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  decidedAt: string;
};
}

export interface FailedTechnicalPricingResult {
  assumptionsVersion: string;
  auditEvents: Array<{
  agentVersion: string;
  assumptionsVersion: string;
  correlationId: string;
  details: {
  numericGuardFallback?: boolean;
  layer?: string;
  action?: string;
  agreedRateOnLine?: number;
  decidedBy?: string;
  reason?: string;
  termsDraftingRequestId?: string;
  nextAgent?: string;
  programmeParticipation?: {
  ourLinePct: number;
  placementRole: "Lead" | "Follow";
  decidedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  decidedAt: string;
};
};
  engineVersion: string;
  eventId: string;
  eventType: string;
  occurredAt: string;
  requestId: string;
  treatyId: string;
  resultId?: string;
}>;
  completedAt: string;
  correlationId: string;
  createdAt: string;
  docType: "TechnicalPricingResult";
  engineVersion: string;
  id: string;
  layers: Array<{
  adequacyRatio: number;
  attachment: number;
  capital: {
  allocatedCapital: number;
  groundUpLoss: number;
  layerLoss: number;
  returnPeriod: number;
};
  counterOfferRateOnLine: number | number | null | null;
  credibilityZ: number;
  expectedLoss: number;
  experience: {
  burningCost: number;
  eventsHittingLayer: number;
  recoveries: Array<{
  accidentYear: number;
  event: string;
  recovery: number;
}>;
  years: number;
};
  exposure: {
  dataQualityLoadPct: number;
  elBlendedAdjusted: number;
  elVendorA: number;
  elVendorB: number;
};
  layer: string;
  limit: number;
  lossOnLine: number;
  proposedPremium: number;
  proposedRateOnLine: number;
  recommendation: string;
  riskLoad: number;
  technicalPremium: number;
  technicalRateOnLine: number;
  calculation?: {
  currency: string;
  blendWeightVendorA: number;
  exposureShock: number;
  exposureBase: number;
  dataQualityUplift: number;
  diversificationFactor: number;
  costOfCapital: number;
  brokerage: number;
  internalExpense: number;
  netRequiredPremium: number;
  expenseGrossedPremium: number;
  reinstatementPremiumPct: number;
  reinstatementCreditFactor: number;
  indicatedPremium: number;
  minimumRateOnLine: number;
  minimumPremium: number;
  minimumApplied: boolean;
};
}>;
  partitionKey: string;
  provenance: {
  agentVersion: string;
  assumptionsVersion: string;
  engineVersion: string;
  narrative: {
  llmDeployment: string;
  promptVersion: string;
};
  timestamps: {
  completedAt: string;
  requestedAt: string;
};
};
  requestId: string;
  resultId: string;
  resultVersion: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.12.0";
  status: "ERROR";
  supersedesResultId: null | string | string;
  treatyId: string;
  underwriterDecision: null;
  underwritingYear: number;
  blockedReasons: Array<string>;
  processingErrors: Array<string>;
  programmeParticipation?: {
  ourLinePct: number;
  placementRole: "Lead" | "Follow";
  decidedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  decidedAt: string;
};
}

export type TechnicalPricingResult = PricedTechnicalPricingResult | BlockedTechnicalPricingResult | FailedTechnicalPricingResult;
