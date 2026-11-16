// Generated from schemas/v1.9.0/technical-pricing-request.schema.json. Do not edit.
export interface TechnicalPricingDocumentRequestEscalationResolutionsItem {
  rule: string;
  scope: string;
  underwriterAction: string;
  note: string;
  resolvedBy: string;
  resolvedAt: string;
}

export interface TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionVendorBFloodReplacement {
  apply: boolean;
  reason: string;
}

export interface TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionVendorBTivGrossUp {
  apply: boolean;
  modelledTiv: number;
  scheduleTiv: number;
  basis?: string;
}

export interface TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionLossHistoryBackfillsItem {
  accidentYear: number;
  restatedIndexed: number;
  imputed: boolean;
  source: string;
  event?: string;
}

export interface TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionVendorBBiGrossUp {
  apply: boolean;
  modelledTiv: number;
  biTivExcluded: number;
}

export interface TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstruction {
  vendorBFloodReplacement: TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionVendorBFloodReplacement;
  vendorBTivGrossUp: TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionVendorBTivGrossUp;
  lossHistoryBackfills: Array<TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionLossHistoryBackfillsItem>;
  openIssues: Array<string>;
  vendorBBiGrossUp?: TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionVendorBBiGrossUp;
}

export interface TechnicalPricingDocumentRequestExposureSummaryKeyAccount {
  name: string;
  tivTotal: number;
  shareOfTiv: number;
}

export interface TechnicalPricingDocumentRequestExposureSummary {
  tivTotal: number;
  tivPriorBound: number;
  tivDeltaPct: number;
  keyAccount?: TechnicalPricingDocumentRequestExposureSummaryKeyAccount;
}

export interface TechnicalPricingDocumentRequestProvenance {
  agentName: string;
  agentVersion: string;
  rulesetVersion: string;
}

export interface TechnicalPricingDocumentRequest {
  id: string;
  docType: "TechnicalPricingRequest";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  requestId: string;
  submissionId: string;
  exposureReconstructionResultId: string;
  exposureReconstructionResultVersion: number;
  correlationId: string;
  createdAt: string;
  treatyTermsRef: string;
  catModelResultsRef: string;
  lossHistoryRef: string;
  priorTreatyTermsRef: string;
  priorCatModelResultsRef: string;
  pricingAssumptionsRef: string;
  escalationResolutions: Array<TechnicalPricingDocumentRequestEscalationResolutionsItem>;
  adjustmentsFromExposureReconstruction: TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstruction;
  blockingIssues: Array<string>;
  exposureSummary: TechnicalPricingDocumentRequestExposureSummary;
  provenance: TechnicalPricingDocumentRequestProvenance;
  exposureBasis?: {
  baseline: "BOUND_RECORDS" | "BROKER_STATED_EXPIRING";
  baselineTiv: number;
  currentTiv: number;
  modelWeights: {
  modelA: number;
  modelB: number;
};
  loadings: Array<{
  findingId: string;
  percentage: number | null;
}>;
  reason: string;
  actor: {
  userId: string;
  email: string;
  displayName?: string;
};
  confirmedAt: string;
};
}

export interface TechnicalPricingHandoffRequestContextRateOnLineContextItem {
  layer: string;
  proposedRateOnLine: number;
  priorRateOnLine: number;
  rateChangePct: number;
}

export interface TechnicalPricingHandoffRequestContext {
  currentTiv: number;
  priorBoundTiv: number;
  exposureDeltaPct: number;
  layerChanges: Array<string>;
  rateOnLineContext: Array<TechnicalPricingHandoffRequestContextRateOnLineContextItem>;
}

export interface TechnicalPricingHandoffRequest {
  id: string;
  docType: "TechnicalPricingRequest";
  partitionKey: string;
  schemaVersion: "1.0.0";
  requestId: string;
  treatyId: string;
  exposureReconstructionResultRef: string;
  createdAt: string;
  status: "PENDING_IMPLEMENTATION";
  context: TechnicalPricingHandoffRequestContext;
}

export type TechnicalPricingRequest = TechnicalPricingDocumentRequest | TechnicalPricingHandoffRequest;
