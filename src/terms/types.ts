import type contractFields from "../../contracts/config/contract-fields.json";
import type { BindState, ProgrammeParticipation } from "../bind/types";

export type ContractFieldName = keyof typeof contractFields;
export type ContractFields = Partial<Record<ContractFieldName, string>>;
export type ContractSection = "letterhead" | "schedule" | "premium" | "loss" | "conditions" | "security" | "law" | "signing";

export type TermsDraftStatus =
  | "AWAITING_UNDERWRITER_APPROVAL"
  | "READY_FOR_RELEASE"
  | "RELEASED"
  | "BLOCKED_PRECONDITION"
  | "ERROR";

export interface TermsLayer {
  layer: string;
  limit: number;
  attachment: number;
  reinstatements: string;
  slipRateOnLine: number;
  agreedRateOnLine: number;
  technicalRateOnLine: number;
  agreedToTechnicalRatio: number;
  slipDepositPremium: number;
  depositPremium: number;
  adjustmentRateOfGnpi: number;
  underwriterAction: string;
  reason: string | null;
}

export interface TermsClause {
  clauseId: string;
  version: string;
  source: "slip" | "mandatory_added" | "replacement" | "manual_edit";
  replaces?: string;
  parameters?: Record<string, string | number> | null;
  title: string;
  text: string;
  houseStandardEquivalent?: string;
  houseStandardVersion?: string;
}

export interface TermsEscalation {
  rule: string;
  layer?: string;
  clauseId?: string;
  parameter?: string;
  agreed?: number;
  technical?: number;
  ratio?: number;
  standardAlternative?: string;
  note?: string;
  requiredAction: string;
}

export interface TermsApproval {
  approvalId: string;
  kind: "ESCALATION" | "RELEASE";
  escalationKey?: string;
  action: "APPROVE" | "REJECT";
  reason: string;
  alternativeClauseId?: string | null;
  rateOnLine?: number | null;
  decidedBy: string;
  actorRole: string;
  decidedAt: string;
}

export interface TermsDraft {
  id: string;
  docType: "TermsDraft";
  partitionKey: string;
  treatyId: string;
  requestId: string;
  correlationId: string;
  status: TermsDraftStatus;
  blockedReasons?: string[];
  draftVersion: string;
  supersedesDraftId?: string | null;
  clauseLibraryVersion: string;
  draftingRulesVersion: string;
  umr: string;
  layers: TermsLayer[];
  premium: {
    depositPremiumTotal: number;
    slipDepositPremiumTotal: number;
    minimumAndDeposit: number;
    gnpiEstimate: number;
    changePct: number;
  };
  clauses: TermsClause[];
  subjectivities: Array<{ source: string; text: string }>;
  changesVsSlip: Array<{
    target: string;
    fromValue: string;
    toValue: string;
    basis: string;
  }>;
  automaticActions: Array<Record<string, unknown> & { action: string }>;
  escalations: TermsEscalation[];
  notifications: Array<Record<string, unknown> & { rule: string }>;
  document: {
    fileName: string;
    redlineBaseline: string;
  };
  documentId: string | null;
  documentHash: string | null;
  approvals: TermsApproval[];
  releasedAt: string | null;
  ourProposedWrittenLinePct: number;
  coverNote?: string | null;
  contractFields?: ContractFields;
  provenance: {
    agentVersion: string;
    engineVersion: string;
    clauseLibraryId: string;
    draftingRulesId: string;
    inputRefs: Record<string, { id: string; contentHash: string }>;
    llm: {
      deployment: string;
      promptVersion: string;
      use: string;
    };
    timestamps: {
      requestedAt: string;
      completedAt: string;
    };
  };
}

export function termsEscalationKey(escalation: TermsEscalation) {
  return [
    escalation.rule,
    escalation.layer ?? "",
    escalation.clauseId ?? "",
    escalation.parameter ?? "",
  ].join(":");
}

export function isTermsEscalationResolved(draft: TermsDraft, escalation: TermsEscalation) {
  const approvals = draft.approvals.filter(approval =>
    approval.kind === "ESCALATION" && approval.escalationKey === termsEscalationKey(escalation));
  return escalation.rule === "contract_wording_edited"
    ? ["underwriter", "legal"].every(role => approvals.some(approval =>
      approval.action === "APPROVE" && approval.actorRole.toLowerCase().includes(role)))
    : approvals.length > 0;
}

export interface ContractPreviewData {
  binding?: BindState | null;
  fourEyesApproved?: boolean;
  participation?: ProgrammeParticipation;
  broker?: string;
  draft: TermsDraft;
  letterhead: {
    name: string | null;
    legalName: string | null;
    addressLines: string[];
    logoPath: string | null;
  };
  schedule: {
    contractType: string | null;
    programmeName: string | null;
    underwritingYear: number | null;
    reinsured: string | null;
    inception: string | null;
    expiry: string | null;
    basis: string | null;
    territory: string | null;
    perils: string | null;
    currency: string | null;
    interest: string | null;
  };
  layers: Array<Omit<TermsLayer, "adjustmentRateOfGnpi"> & {
    quotedRol: number;
    adjustmentRateOfGnpi: number | null;
  }>;
  clauses: Array<TermsClause & { group: "loss" | "conditions" | "security" | "law" }>;
  reviews: Array<TermsEscalation & { key: string; needsLegal?: boolean; status: string; open: boolean; detail: string }>;
  deviations: Array<{ item: string; type: string; detail: string; status: string }>;
  premium: {
    depositPremiumTotal: number;
    minimumAndDeposit: number | null;
    minimumAndDepositPct: number | null;
    gnpiEstimate: number | null;
    brokeragePct: number | null;
    instalments: string | null;
    paymentTerms: string | null;
    adjustment: string | null;
  };
  preparedBy: string;
  underwriters: string[];
  generatedAt: string;
  approved: boolean;
}
