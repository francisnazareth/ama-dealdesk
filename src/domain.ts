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
  | "Senior Underwriter"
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
  photoUrl?: string;
}

export interface ProvenanceReference {
  artifact: string;
  locator: string;
  capturedAt: string;
  extractor?: string;
}

export interface ExtractedField {
  label: string;
  value: string | null;
  confidence: number | null;
  source: ProvenanceReference;
}

export interface TreatySubmission {
  isSample?: boolean;
  id: string;
  insured: string;
  broker: string;
  territory: string;
  peril: string;
  structure: string;
  owner: string;
  status: TreatyStatus;
  premium: number | null;
  premiumDisplay?: string;
  currency: string | null;
  confidence: number | null;
  umr?: string;
  inceptionDate?: string;
  expiryDate?: string;
  receivedAt?: string;
  attachments?: string[];
  totalLimit?: number | null;
  premiumChangePct?: number | null;
  layers?: { name: string; limit: number | null; attachment: number | null; premium: number | null }[];
  exceptions: number;
  renewalDate: string;
  updatedAt: string;
  fields: ExtractedField[];
  orchestrationId?: string;
}

export interface PricingScenario {
  isSample?: boolean;
  name: string;
  expectedLoss: number;
  capitalLoad: number;
  expenseLoad: number;
  technicalPremium: number;
  rateOnLine: number;
  selected?: boolean;
}

export interface ExceptionCase {
  isSample?: boolean;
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
  isSample?: boolean;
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
  isSample?: boolean;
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
