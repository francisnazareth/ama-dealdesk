// Generated from schemas/v1.9.0/exposure-reconstruction-result.schema.json. Do not edit.
export interface ExposureReconstructionResult {
  id: string;
  docType: "ExposureReconstructionResult";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.9.0";
  resultId: string;
  resultVersion: number;
  requestId: string;
  treatyId: string;
  underwritingYear: number;
  submissionId?: string | null;
  intakeResultId?: string | null;
  intakeResultVersion?: number | null;
  supersedesResultId?: string | null;
  status: "AWAITING_UNDERWRITER_REVIEW" | "COMPLETED_NO_ESCALATIONS" | "BLOCKED_MISSING_PRIOR_DATA" | "BLOCKED" | "READY_FOR_PRICING";
  blockedReason?: string | null;
  createdAt: string;
  completedAt?: string | null;
  inputRefs: Record<string, string>;
  summary: {
  currency?: string;
  currentTiv: number;
  priorBoundTiv: number;
  brokerStatedPriorTiv?: number | null;
  deltaPct: number;
  findingCount: number;
  escalationCount: number;
  openEscalationCount: number;
};
  findings: Array<{
  findingId: string;
  rule: "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "R7" | "R8" | "R9";
  category: string;
  level: string;
  dimension?: string | null;
  severity: "critical" | "warning" | "info";
  title: string;
  detail?: string | null;
  baseline?: number | string | null;
  current?: number | string | null;
  brokerStated?: number | null;
  bound?: number | null;
  deltaPct?: number | null;
  thresholdPct?: number | null;
  currency?: string | null;
  escalate: boolean;
  status: "OPEN" | "ACCEPTED" | "QUERY_BROKER" | "OVERRIDDEN" | "INFORMATIONAL" | "NOTED" | "LOAD_IN_PRICING" | "ASK_BROKER" | "SUBJECTIVITY";
  sourceRefs?: Array<string>;
  region?: string | null;
  regionCode?: string | null;
  lineOfBusiness?: string | null;
  metric?: string | null;
  accountName?: string | null;
}>;
  actions: Array<{
  actionId: string;
  rule: string;
  actionType: "RESTATED" | "IMPUTED" | "RECONCILED" | "COMPUTED";
  description: string;
  sourceRef?: string | null;
  outputRef?: string | null;
}>;
  auditEvents: Array<{
  eventId: string;
  eventType: "er_request_received" | "prior_resolved" | "rule_evaluated" | "action_taken" | "escalation_created" | "escalation_resolved" | "result_saved" | "pricing_handoff_published" | "FindingStatusChanged" | "ExposureBasisConfirmed";
  occurredAt: string;
  treatyId: string;
  requestId: string;
  findingId?: string | null;
  agent: {
  name: string;
  version: string;
};
  details?: Record<string, unknown>;
}>;
  pricingHandoffRef?: string | null;
  exposureBasis?: {
  baseline: "BOUND_RECORDS" | "BROKER_STATED_EXPIRING";
  baselineTiv: number;
  currentTiv: number;
  modelWeights: {
  modelA: number;
  modelB: number;
};
  loadings: Array<{
  findingId: string;
  percentage: number | null;
}>;
  reason: string;
  actor: {
  userId: string;
  email: string;
  displayName?: string;
};
  confirmedAt: string;
};
  reviewConfig?: {
  bulkNoteMaxGrowthPct: number;
  modelWeights: {
  modelA: number;
  modelB: number;
};
  pricingUsesConfirmedBasis?: boolean;
};
}
