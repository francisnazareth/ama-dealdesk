export type TreatyStatus =
  | "Draft"
  | "Pricing review"
  | "Exposure reconstruction"
  | "Awaiting review"
  | "Ready for pricing"
  | "Intake exception"
  | "Authority review"
  | "Ready for bind";

export type Severity = "critical" | "warning" | "info" | "success";

export type UserRole =
  | "Treaty Underwriter"
  | "Underwriting Manager"
  | "Pricing Actuary"
  | "Model Risk Reviewer"
  | "Compliance Reviewer"
  | "Platform Administrator";

export interface DemoUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  initials: string;
}

export interface ProvenanceReference {
  artifact: string;
  locator: string;
  capturedAt: string;
}

export interface ExtractedField {
  label: string;
  value: string | null;
  confidence: number;
  source: ProvenanceReference;
}

export interface TreatySubmission {
  id: string;
  insured: string;
  broker: string;
  territory: string;
  peril: string;
  structure: string;
  owner: string;
  status: TreatyStatus;
  premium: number;
  premiumDisplay?: string;
  currency: "USD" | "EUR" | "GBP";
  confidence: number;
  exceptions: number;
  renewalDate: string;
  updatedAt: string;
  fields: ExtractedField[];
  orchestrationId?: string;
}

export interface PricingScenario {
  name: string;
  expectedLoss: number;
  capitalLoad: number;
  expenseLoad: number;
  technicalPremium: number;
  rateOnLine: number;
  selected?: boolean;
}

export interface ExceptionCase {
  id: string;
  treatyId: string;
  title: string;
  detail: string;
  severity: Severity;
  owner: string;
  due: string;
  status: "Open" | "In review" | "Resolved";
}

export interface AuditEvent {
  id: string;
  treatyId: string;
  actor: string;
  actorType: "Agent" | "Human" | "System";
  action: string;
  detail: string;
  timestamp: string;
  modelVersion?: string;
  confidence?: number;
  fileHash?: string;
  agentName?: string;
  agentVersion?: string;
  source?: "email" | "system";
  evidenceRef?: string;
}

export interface GovernanceCheck {
  control: string;
  status: "Passing" | "Attention" | "Blocked";
  evidence: string;
  lastRun: string;
}

export interface BindDecision {
  treatyId: string;
  decision: "Bound by human" | "Declined by human";
  actor: string;
  rationale: string;
  timestamp: string;
  coApprover?: string;
}
