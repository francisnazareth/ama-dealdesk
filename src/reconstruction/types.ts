export type ReconstructionStatus =
  | "AWAITING_UNDERWRITER_REVIEW"
  | "COMPLETED_NO_ESCALATIONS"
  | "BLOCKED_MISSING_PRIOR_DATA"
  | "BLOCKED"
  | "READY_FOR_PRICING";

export type ReconstructionFindingStatus =
  | "OPEN"
  | "NOTED"
  | "LOAD_IN_PRICING"
  | "ASK_BROKER"
  | "SUBJECTIVITY";

export interface ReconstructionFinding {
  findingId: string;
  rule: `R${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;
  category: string;
  level: string;
  dimension?: string | null;
  region?: string | null;
  regionCode?: string | null;
  lineOfBusiness?: string | null;
  accountName?: string | null;
  metric?: string | null;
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
  status: ReconstructionFindingStatus;
  sourceRefs: string[];
}

export interface ReconstructionAction {
  actionId: string;
  rule: string;
  actionType: "RESTATED" | "IMPUTED" | "RECONCILED" | "COMPUTED";
  description: string;
  sourceRef?: string | null;
  outputRef?: string | null;
}

export interface ReconstructionAuditEvent {
  eventId: string;
  eventType: string;
  occurredAt: string;
  treatyId: string;
  requestId: string;
  findingId?: string | null;
  agent: { name: string; version: string };
  details: Record<string, unknown>;
}

export interface ExposureReconstructionResult {
  id: string;
  resultId: string;
  resultVersion: number;
  requestId: string;
  treatyId: string;
  underwritingYear: number;
  submissionId?: string | null;
  status: ReconstructionStatus;
  blockedReason?: string | null;
  createdAt: string;
  completedAt?: string | null;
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
  findings: ReconstructionFinding[];
  actions: ReconstructionAction[];
  auditEvents: ReconstructionAuditEvent[];
  pricingHandoffRef?: string | null;
  reviewConfig?: {
    bulkNoteMaxGrowthPct: number;
    modelWeights: { modelA: number; modelB: number };
    pricingUsesConfirmedBasis?: boolean;
  };
  exposureBasis?: ExposureBasis;
}

export type EscalationResolutionAction = ReconstructionFindingStatus;

export interface ExposureBasisInput {
  baseline: "BOUND_RECORDS" | "BROKER_STATED_EXPIRING";
  modelWeights: { modelA: number; modelB: number };
  loadings: Array<{ findingId: string; percentage: number | null }>;
  reason: string;
}

export interface ExposureBasis extends ExposureBasisInput {
  baselineTiv: number;
  currentTiv: number;
  actor: { userId: string; email: string; displayName?: string };
  confirmedAt: string;
}

export interface ReconstructionBulkReview {
  result: ExposureReconstructionResult;
  heldBack: Array<{ findingId: string; reason: string }>;
}
