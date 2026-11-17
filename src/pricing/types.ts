import type { PricedTechnicalPricingResult as PricingContract } from "../../contracts/generated/typescript/v1_7_0/technical_pricing_result";

export type PricingRecommendation =
  | "ACCEPT"
  | "ACCEPT_WITH_NOTE"
  | "COUNTER_OFFER";

export type PricingLayerAction =
  | "ACCEPT_RECOMMENDATION"
  | "EDIT"
  | "REJECT";

export interface PricingRecovery {
  event: string;
  accidentYear: number;
  recovery: number;
}

export interface PricingLayer {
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
    recoveries: PricingRecovery[];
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
  calculation?: PricingContract["layers"][number]["calculation"];
  technicalPremium: number;
  technicalRateOnLine: number;
  proposedRateOnLine: number;
  proposedPremium: number;
  adequacyRatio: number;
  recommendation: PricingRecommendation;
  counterOfferRateOnLine: number | null;
}

export interface PricingLayerDecision {
  decisionId: string;
  layer: string;
  action: PricingLayerAction;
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
  decision?: QuotedLayerInput["decision"];
  status?: "CONFIRMED" | "ESCALATED";
}

export interface QuotedLayerInput {
  quotedRol: number;
  decision: "ACCEPT_BROKER_TERMS" | "COUNTER_OFFER" | "DECLINE";
  reason: string;
  programmeParticipation?: { ourLinePct: number; placementRole: "Lead" | "Follow" };
}

export interface PricedTechnicalPricingResult {
  programmeParticipation?: import("../bind/types").ProgrammeParticipation;
  participationDefaults?: { ourLinePct: number; placementRole: "Lead" | "Follow" };
  id: string;
  docType: "TechnicalPricingResult";
  partitionKey: string;
  resultId: string;
  resultVersion: number;
  treatyId: string;
  requestId: string;
  correlationId: string;
  status: "PRICED";
  engineVersion: string;
  assumptionsVersion: string;
  inputRefs: Record<string, { id: string; contentHash: string }>;
  development: {
    incurredAgeToAgeFactors: number[];
    cumulativeToUltimate: number[];
  };
  eventsUsed: Array<{
    event: string;
    accidentYear: number;
    indexed: number;
    ageMonths: number | null;
    cdf: number;
    ultimate: number;
    imputed: boolean;
  }>;
  exposureAdjustments: Array<{
    id: string;
    vendor: string;
    factor: number;
    basis: string;
  }>;
  layers: PricingLayer[];
  programme: {
    technicalPremium: number;
    proposedPremium: number;
    adequacyRatio: number;
  };
  rateChangeVsPrior: Array<{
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
  sensitivities: Array<{
    id: string;
    label: string;
    technicalRateOnLine: Record<string, number>;
    recommendation: Record<string, PricingRecommendation>;
    programmeAdequacyRatio: number;
  }>;
  flags: Array<Record<string, unknown> & { flag: string; layer?: string }>;
  narrative: string;
  underwriterDecision: {
    status: "IN_PROGRESS" | "COMPLETE" | "ESCALATED";
    layers: PricingLayerDecision[];
    completedAt: string | null;
    programme?: { totalQuotedPremium: number; totalTechnicalPremium: number; programmeAdequacy: number };
  } | null;
  auditEvents: Array<{
    eventId: string;
    eventType: string;
    occurredAt: string;
    correlationId: string;
    treatyId: string;
    requestId: string;
    resultId: string;
    engineVersion: string;
    assumptionsVersion: string;
    details: Record<string, unknown>;
  }>;
  provenance: {
    agentVersion: string;
    engineVersion: string;
    assumptionsVersion: string;
    narrative: {
      llmDeployment: string;
      promptVersion: string;
    };
    timestamps: {
      requestedAt: string;
      completedAt: string;
    };
  };
  termsDraftingRequestRef?: string | null;
}

export type UnpricedTechnicalPricingResult = Pick<
  PricedTechnicalPricingResult,
  "id" | "docType" | "partitionKey" | "resultId" | "resultVersion" |
  "treatyId" | "requestId" | "correlationId" | "engineVersion" |
  "assumptionsVersion" | "auditEvents" | "provenance"
> & {
  status: "BLOCKED_PRECONDITION" | "ERROR";
  blockedReasons: string[];
  preconditionFailures?: string[];
  reasons?: string[];
  processingErrors?: string[];
  layers: [];
  underwriterDecision: null;
};

export type TechnicalPricingResult =
  | PricedTechnicalPricingResult
  | UnpricedTechnicalPricingResult;

export interface BiAdjustmentReview {
  sourceResultId: string;
  sourceRequestId: string;
  sourceRequestHash: string;
  modelId: string;
  modelHash: string;
  currency: string;
  modelledTiv: number;
  biTivExcluded: number;
  scheduleTiv: number;
  droppedLocationTiv: number;
  biFactor: number;
  tivFactor: number;
  combinedFactor: number;
  method: "PRO_RATA_ADDITIONAL";
}

export interface BiAdjustmentApproval {
  sourceRequestHash: string;
  modelHash: string;
  method: "PRO_RATA_ADDITIONAL";
  confirmAdditional: boolean;
  comment: string;
}
