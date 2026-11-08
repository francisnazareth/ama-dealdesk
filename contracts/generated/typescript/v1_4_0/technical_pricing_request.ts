// Generated from schemas/v1.4.0/technical-pricing-request.schema.json. Do not edit.
export interface TechnicalPricingRequest {
  id: string;
  docType: "TechnicalPricingRequest";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0";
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
  escalationResolutions: Array<{
  rule: string;
  scope: string;
  underwriterAction: string;
  note: string;
  resolvedBy: string;
  resolvedAt: string;
}>;
  adjustmentsFromExposureReconstruction: {
  vendorBFloodReplacement: {
  apply: boolean;
  reason: string;
};
  vendorBTivGrossUp: {
  apply: boolean;
  modelledTiv: number;
  scheduleTiv: number;
};
  lossHistoryBackfills: Array<{
  accidentYear: number;
  restatedIndexed: number;
  imputed: boolean;
  source: string;
}>;
  openIssues: Array<string>;
};
  blockingIssues: Array<unknown>;
  exposureSummary: {
  tivTotal: number;
  tivPriorBound: number;
  tivDeltaPct: number;
};
  provenance: {
  agentName: string;
  agentVersion: string;
  rulesetVersion: string;
};
}
