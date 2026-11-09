// Generated from schemas/v1.5.0/exposure-reconstruction-document-request.schema.json. Do not edit.
export interface ExposureReconstructionRequestPriorYear {
  treatyId: string | null;
  exposureDatasetId: string | null;
  lookup: string;
}

export interface ExposureReconstructionRequestExposureSummary {
  tivTotal: number;
  tivTotalBrokerStatedPrior: number;
  granularity: string;
}

export interface ExposureReconstructionRequestEscalationThresholds {
  exposureDeltaPct: number;
}

export interface ExposureReconstructionRequestConfidenceByComponent {
  treatyTerms: number;
  exposure: number;
  lossHistory: number;
  catModel: number;
}

export interface ExposureReconstructionRequestConfidence {
  overall: number;
  byComponent: ExposureReconstructionRequestConfidenceByComponent;
}

export interface ExposureReconstructionRequestProvenance {
  agentName: string;
  agentVersion: string;
  modelDeployments: Array<string>;
  promptVersions: Array<string>;
  parserVersions: Array<string>;
}

export interface ExposureReconstructionRequest {
  id: string;
  docType: "ExposureReconstructionRequest";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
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
  priorYear: ExposureReconstructionRequestPriorYear;
  exposureSummary: ExposureReconstructionRequestExposureSummary;
  issuesCarriedForward: Array<string>;
  escalationThresholds: ExposureReconstructionRequestEscalationThresholds;
  confidence: ExposureReconstructionRequestConfidence;
  provenance: ExposureReconstructionRequestProvenance;
}
