// Generated from schemas/v1.3.0/terms-drafting-request.schema.json. Do not edit.
export interface TermsDraftingRequest {
  id: string;
  docType: "TermsDraftingRequest";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0";
  requestId: string;
  submissionId: string;
  technicalPricingResultId: string;
  correlationId: string;
  createdAt: string;
  treatyTermsRef: string;
  clauseLibraryRef: string;
  draftingRulesRef: string;
  slipClauseReferences: Array<string>;
  slipClauseParameters: Record<string, Record<string, string | number | boolean>>;
  layerDecisions: Array<{
  layer: string;
  proposedRateOnLine: number;
  technicalRateOnLine: number;
  recommendation: string;
  counterOfferRateOnLine: number | number | null | null;
  underwriterAction: string;
  agreedRateOnLine: number;
  reason: string | null | null | null;
  decidedBy: string;
  decidedAt: string;
}>;
  openIssues: Array<string>;
  imputedAccidentYears: Array<number>;
  ourProposedWrittenLinePct: number;
  output: {
  fileName: string;
  redlineBaseline: string;
  author: string;
};
  provenance: {
  agentName: string;
  agentVersion: string;
  engineVersion: string;
  assumptionsVersion: string;
};
}
