// Generated from schemas/v1.0.0/intake-result.schema.json. Do not edit.
import type { ArtifactReference, Confidence, Issue } from "./common.js";

export interface StatusReason {
  code: string;
  message: string;
  evidenceRefs: Array<string>;
}

export interface NormalizedArtifacts {
  treatyTerms?: ArtifactReference;
  exposure?: ArtifactReference;
  lossHistory?: ArtifactReference;
  catModelResults?: ArtifactReference;
  supportingEvidence?: ArtifactReference;
}

export interface IntakeResult {
  schemaName: "intake-result";
  schemaVersion: "1.0.0";
  intakeResultId: string;
  submissionId: string;
  version: number;
  status: "INCOMPLETE_AWAITING_DOCUMENTS" | "BLOCKED_HUMAN_REVIEW" | "INTAKE_COMPLETE" | "READY_FOR_EXPOSURE_RECONSTRUCTION";
  statusReasons: Array<StatusReason>;
  createdAt: string;
  previousIntakeResultId: string | null;
  treatyDetailsConfirmed: boolean;
  normalizedArtifacts: NormalizedArtifacts;
  issues: Array<Issue>;
  overallConfidence: Confidence;
  sha256: string;
}
