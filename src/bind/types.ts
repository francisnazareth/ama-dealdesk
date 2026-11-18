import type { ContractPreviewData, TermsDraft } from "../terms/types";

export interface BindUser {
  userId: string;
  upn: string;
  displayName: string;
  roles: string[];
  profileId?: string;
  canResetDemo?: boolean;
  quoteAuthority?: QuoteAuthority | null;
}
export interface QuoteAuthority {
  version: string;
  currency: string;
  maxLinePerProgrammeEur: number;
  minAdequacyRatio: number;
  assignedApprover: { displayName: string; upn: string };
}
export interface ProgrammeParticipation {
  ourLinePct: number;
  placementRole: "Lead" | "Follow";
  decidedBy: BindUser;
  decidedAt: string;
}
export interface BindMetrics {
  ourLinePct: number;
  exposureEur: number;
  premiumShareEur: number;
  layers: Array<{ layer: string; limit: number; quotedRol: number; technicalRol: number; quotedPremium: number; adequacy: number }>;
}
export interface BindDecision {
  action: "APPROVE" | "REJECT";
  decidedBy: BindUser;
  decidedAt: string;
  comment: string;
}
export interface BindState {
  id: string;
  partitionKey: string;
  revision: number;
  status: "DRAFT" | "PENDING_FOUR_EYES" | "QUOTE_APPROVED" | "QUOTE_RELEASED" | "FIRM_ORDER_RECEIVED" | "BOUND";
  currentApprovalId: string | null;
  requestedBy: BindUser | null;
  requestedAt: string | null;
  decision: BindDecision | null;
  approvedTermsHash: string | null;
  quoteRelease: {
    releasedBy: BindUser; releasedAt: string; termsHash: string;
    channel: "outlook-draft" | "clipboard"; messageId: string | null; webLink: string | null;
  } | null;
  firmOrder: { date: string; brokerReference: string; recordedBy: BindUser; recordedAt: string; termsHash: string } | null;
  boundBy: BindUser | null;
  boundAt: string | null;
  reapprovalRequired: boolean;
}
export interface AuthorityBreach {
  type: "LINE_EXPOSURE" | "PRICING_ADEQUACY";
  layer?: string;
  actual: number;
  limit: number;
  message: string;
}
export interface BindApproval {
  id: string;
  partitionKey: string;
  treatyId: string;
  stateId: string;
  termsHash: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "VOID";
  requestedBy: BindUser;
  requestedAt: string;
  assignedApprover: { role: "SeniorUnderwriter"; displayName: string; upn: string };
  breaches: AuthorityBreach[];
  decision: BindDecision | null;
  snapshot: {
    draft: TermsDraft;
    preview: ContractPreviewData;
    participation: ProgrammeParticipation;
    metrics: BindMetrics;
    treaty: { treatyId: string; umr: string; cedent: string; broker: string; programmeName: string };
  };
}
export interface BindContext {
  state: BindState | null;
  metrics: BindMetrics | null;
  readinessError: string | null;
  participation: ProgrammeParticipation | null;
  participationRequired: boolean;
  breaches: AuthorityBreach[];
  referrals: Array<{ key: string; clauseId: string; rule: string; status: "OPEN" }>;
  assignedApprover: BindApproval["assignedApprover"];
  approval: BindApproval | null;
  termsHash: string | null;
  user: BindUser;
  canRequest: boolean;
  canReset: boolean;
  precheck: { action: "approval" | "quote" | "firm-order" | "bind" | null; label: string; disabled: boolean; reason: string | null };
}

export interface QuotePreview {
  to: string; cc: string; subject: string; body: string; termsHash: string;
  graph: { available: boolean; reason: string };
  state: BindState;
}
export interface QuoteMessage {
  to: string; cc: string; subject: string; body: string; termsHash: string;
  attachment?: { name: string; contentBytes: string };
}
export interface FirmOrderInput {
  termsHash: string; date: string; brokerReference: string; ourLinePct: number;
  layers: Array<{ layer: string; quotedRol: number }>;
}
