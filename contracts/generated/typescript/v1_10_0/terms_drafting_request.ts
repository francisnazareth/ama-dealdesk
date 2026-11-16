// Generated from schemas/v1.10.0/terms-drafting-request.schema.json. Do not edit.
export interface TermsDraftingDocumentRequestLayerDecisionsItem {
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
  quotedPremium?: number;
}

export interface TermsDraftingDocumentRequestOutput {
  fileName: string;
  redlineBaseline: string;
  author: string;
}

export interface TermsDraftingDocumentRequestProvenance {
  agentName: string;
  agentVersion: string;
  engineVersion: string;
  assumptionsVersion: string;
}

export interface TermsDraftingDocumentRequest {
  id: string;
  docType: "TermsDraftingRequest";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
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
  layerDecisions: Array<TermsDraftingDocumentRequestLayerDecisionsItem>;
  openIssues: Array<string>;
  imputedAccidentYears: Array<number>;
  ourProposedWrittenLinePct: number;
  output: TermsDraftingDocumentRequestOutput;
  provenance: TermsDraftingDocumentRequestProvenance;
  draftCreatedAt?: string;
}

export interface TermsDraftingHandoffRequestLayersItem {
  layer: string;
  action: string;
  agreedRateOnLine: number;
  technicalRateOnLine: number;
  proposedRateOnLine: number;
  deviationFromTechnical: number;
  reason: string;
  decidedBy: string;
  decidedAt: string;
}

export interface TermsDraftingHandoffRequestProvenance {
  agentName: string;
  agentVersion: string;
  engineVersion: string;
  assumptionsVersion: string;
}

export interface TermsDraftingHandoffRequest {
  id: string;
  docType: "TermsDraftingRequest";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0";
  requestId: string;
  treatyId: string;
  correlationId: string;
  technicalPricingResultRef: string;
  createdAt: string;
  status: string;
  layers: Array<TermsDraftingHandoffRequestLayersItem>;
  provenance: TermsDraftingHandoffRequestProvenance;
}

export interface TermsDraftingRequest {
  id: string;
  docType: "TermsDraftingRequest";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
}
