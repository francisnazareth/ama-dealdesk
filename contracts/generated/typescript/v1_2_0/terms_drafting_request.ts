// Generated from schemas/v1.2.0/terms-drafting-request.schema.json. Do not edit.
export interface TermsDraftingRequest {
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
  layers: Array<{
  layer: string;
  action: string;
  agreedRateOnLine: number;
  technicalRateOnLine: number;
  proposedRateOnLine: number;
  deviationFromTechnical: number;
  reason: string;
  decidedBy: string;
  decidedAt: string;
}>;
  provenance: {
  agentName: string;
  agentVersion: string;
  engineVersion: string;
  assumptionsVersion: string;
};
}
