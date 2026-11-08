export type ReconstructionStatus =
  | "AWAITING_UNDERWRITER_REVIEW"
  | "COMPLETED_NO_ESCALATIONS"
  | "BLOCKED_MISSING_PRIOR_DATA"
  | "BLOCKED"
  | "READY_FOR_PRICING";

export type ReconstructionFindingStatus =
  | "OPEN"
  | "ACCEPTED"
  | "QUERY_BROKER"
  | "OVERRIDDEN"
  | "INFORMATIONAL";

export interface ReconstructionFinding {
  findingId: string;
  rule: `R${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;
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
}

export type EscalationResolutionAction =
  | "ACCEPTED"
  | "QUERY_BROKER"
  | "OVERRIDDEN";
