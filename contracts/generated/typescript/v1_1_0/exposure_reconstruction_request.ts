// Generated from schemas/v1.1.0/exposure-reconstruction-request.schema.json. Do not edit.
export interface ExposureReconstructionRequest {
  id: string;
  docType: "ExposureReconstructionRequest";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0";
  requestId: string;
  submissionId: string;
  intakeResultId: string;
  intakeResultVersion: number;
  correlationId: string;
  createdAt: string;
  treatyTermsRef: string;
  exposureRef: string;
  lossHistoryRef: string;
  catModelResultsRef: string;
  priorYear: {
  treatyId: null;
  exposureDatasetId: null;
  lookup: string;
};
  exposureSummary: {
  tivTotal: number;
  tivTotalBrokerStatedPrior: number;
  granularity: string;
};
  issuesCarriedForward: Array<string>;
  escalationThresholds: {
  exposureDeltaPct: number;
};
  confidence: {
  overall: number;
  byComponent: {
  treatyTerms: number;
  exposure: number;
  lossHistory: number;
  catModel: number;
};
};
  provenance: {
  agentName: string;
  agentVersion: string;
  modelDeployments: Array<string>;
  promptVersions: Array<string>;
  parserVersions: Array<string>;
};
}
