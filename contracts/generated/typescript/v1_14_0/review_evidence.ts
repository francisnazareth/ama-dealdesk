// Generated from schemas/v1.14.0/review-evidence.schema.json. Do not edit.
export interface ReviewActor {
  type: "Agent" | "Human" | "System";
  name: string | null;
  userId: string | null;
  upn: string | null;
  roles: Array<string>;
}

export interface ReviewModel {
  kind: "DETERMINISTIC" | "MODEL" | "NOT_CAPTURED";
  deployment: string | null;
  version: string | null;
  promptVersion: string | null;
}

export interface ValueSource {
  documentId?: string;
  fileName?: string;
  location?: string;
  excerpt?: string;
  documentUrl?: string;
  contentHash?: string;
  recordId?: string;
  engine?: string;
  engineVersion?: string;
  assumptionsVersion?: string;
  description?: string;
  inputs?: Array<string>;
  approvalRef?: string;
  approvedBy?: string;
}

export interface HumanValueChange {
  actor: ReviewActor;
  before: unknown;
  after: unknown;
  reason: string | null;
}

export interface ValueProvenance {
  schemaVersion: "1.14.0";
  valueId: string;
  treatyId: string;
  runId: string;
  artifactId: string;
  path: string;
  label: string;
  value: unknown;
  unit: string | null;
  sourceType: "DOCUMENT" | "ENGINE" | "PRIOR_YEAR_RECORD" | "UNDERWRITER_INPUT" | "CONFIG" | null;
  sourceStatus: "CAPTURED" | "PARTIAL" | "NOT_CAPTURED";
  source: ValueSource;
  producedBy: {
  name: string | null;
  autonomyLevel: string | null;
};
  model: ReviewModel;
  confidence: number | null;
  producedAt: string | null;
  human: HumanValueChange | null;
}

export interface GovernanceRuleResult {
  rule: string;
  result: string;
  message: string;
}

export interface DecisionTrailEvent {
  schemaVersion: "1.14.0";
  eventId: string;
  treatyId: string;
  runId: string;
  sequence: number;
  occurredAt: string;
  recordedAt: string;
  actor: ReviewActor;
  action: string;
  objectId: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  model: ReviewModel;
  governance: Array<GovernanceRuleResult>;
  valueIds: Array<string>;
  legacy: boolean;
  previousHash: string;
  eventHash: string;
}

export interface ReviewRun {
  runId: string;
  submissionId: string | null;
  firstRecordedAt: string;
}

export interface TrailVerification {
  verified: boolean;
  eventCount: number;
  headHash: string;
  brokenAt: number | null;
  legacyEventCount: number;
  scope: "Integrity since capture; imported history is not retroactively attested.";
}

export interface TreatyReviewEvidence {
  schemaVersion: "1.14.0";
  treatyId: string;
  runs: Array<ReviewRun>;
  events: Array<DecisionTrailEvent>;
  verification: TrailVerification;
}
