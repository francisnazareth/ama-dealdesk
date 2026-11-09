// Generated from schemas/v1.0.0/exposure-reconstruction-request.schema.json. Do not edit.
import type { ArtifactReference, Confidence, Issue } from "./common.js";

export interface ComponentConfidence {
  overall: Confidence;
  byComponent: {
  treatyTerms: Confidence;
  exposure: Confidence;
  lossHistory: Confidence;
  catModel: Confidence;
};
}

export interface HandoffProvenance {
  agentName: string;
  agentVersion: string;
  modelDeployments: Array<string>;
  promptVersions: Array<string>;
  parserVersions: Array<string>;
}

export interface ExposureReconstructionRequest {
  schemaName: "exposure-reconstruction-request";
  schemaVersion: "1.0.0";
  requestId: string;
  submissionId: string;
  treatyId: string;
  referenceContext?: {
  scenarioId: string;
  treatyLineageId: string;
  treatyId: string;
};
  intakeResultId: string;
  intakeResultVersion: number;
  correlationId: string;
  idempotencyKey: string;
  requestedAt: string;
  inputs: {
  treatyTerms: ArtifactReference;
  exposure: ArtifactReference;
  lossHistory: ArtifactReference;
  catModelResults: ArtifactReference;
  supportingEvidence?: ArtifactReference;
};
  exposureSummary: {
  totals: Record<string, number | boolean>;
};
  priorYear: {
  treatyId: string | null;
  exposureDatasetId: string | null;
};
  issuesCarriedForward: Array<Issue>;
  escalationThresholds: {
  exposureDeltaPct: number;
};
  confidence: ComponentConfidence;
  provenance: HandoffProvenance;
  sha256: string;
}
