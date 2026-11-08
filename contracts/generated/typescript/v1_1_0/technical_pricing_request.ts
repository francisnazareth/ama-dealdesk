// Generated from schemas/v1.1.0/technical-pricing-request.schema.json. Do not edit.
export interface TechnicalPricingRequest {
  id: string;
  docType: "TechnicalPricingRequest";
  partitionKey: string;
  schemaVersion: "1.0.0";
  requestId: string;
  treatyId: string;
  exposureReconstructionResultRef: string;
  createdAt: string;
  status: "PENDING_IMPLEMENTATION";
  context: {
  currentTiv: number;
  priorBoundTiv: number;
  exposureDeltaPct: number;
  layerChanges: Array<string>;
  rateOnLineContext: Array<Record<string, unknown>>;
};
}
