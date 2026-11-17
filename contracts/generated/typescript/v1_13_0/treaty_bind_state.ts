// Generated from schemas/v1.13.0/treaty-bind-state.schema.json. Do not edit.
export interface TreatyBindState {
  id: string;
  docType: "TreatyBindState";
  schemaVersion: "1.13.0";
  partitionKey: string;
  treatyId: string;
  requestId: string;
  revision: number;
  approvalSequence: number;
  status: "DRAFT" | "PENDING_FOUR_EYES" | "QUOTE_APPROVED" | "QUOTE_RELEASED" | "FIRM_ORDER_RECEIVED" | "BOUND";
  currentDraft: {
  id: string;
  docType: "TermsDraft";
  partitionKey: string;
  treatyId: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0";
  requestId: string;
  correlationId: string;
  status: string;
  draftVersion: string;
  clauseLibraryVersion: string;
  draftingRulesVersion: string;
  umr: string;
  layers: Array<{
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
  reason: string | null | null | null;
}>;
  premium: {
  depositPremiumTotal: number;
  slipDepositPremiumTotal: number;
  minimumAndDeposit: number;
  gnpiEstimate: number;
  changePct: number;
};
  clauses: Array<{
  clauseId: string;
  version: string;
  source: string;
  title: string;
  text: string;
  parameters?: null | null | null | {
  windstorm_hours: number;
  flood_hours: number;
  earthquake_hours: number;
} | {
  threshold_m: number;
  days: number;
} | {
  min_rating: string;
} | null | null | null | null | null;
  replaces?: string;
}>;
  subjectivities: Array<{
  source: string;
  text: string;
}>;
  changesVsSlip: Array<{
  target: string;
  fromValue: string;
  toValue: string;
  basis: string;
}>;
  automaticActions: Array<{
  action: string;
  fromClause?: string;
  toClause?: string;
  toVersion?: string;
  clause?: string;
  version?: string;
  source?: string;
}>;
  escalations: Array<{
  rule: string;
  layer?: string;
  agreed?: number;
  technical?: number;
  ratio?: number;
  requiredAction: string;
  clauseId?: string;
  standardAlternative?: string;
  note?: string;
  parameter?: string;
}>;
  notifications: Array<{
  rule: string;
  layer?: string;
  ratio?: number;
  fromClause?: string;
  toClause?: string;
  clauseId?: string;
}>;
  document: {
  fileName: string;
  redlineBaseline: string;
};
  ourProposedWrittenLinePct: number;
  approvals?: Array<{
  approvalId: string;
  kind: string;
  escalationKey?: string;
  action: string;
  reason: string;
  alternativeClauseId?: null | null | string | null | null;
  rateOnLine?: null;
  decidedBy: string;
  actorRole: string;
  decidedAt: string;
}>;
  auditEvents?: Array<{
  agentVersion: string;
  clauseLibraryVersion: string;
  correlationId: string;
  details: {
  draftId?: string;
  documentHash?: string;
  documentId?: string;
  escalationKey?: string;
  action?: string;
  decidedBy?: string;
  reason?: string;
  releasedBy?: string;
  modelGovernanceRequestId?: string;
  nextAgent?: string;
  contractFieldChanges?: Array<{
  field: "legalName" | "address" | "logoPath" | "contractType" | "programmeName" | "underwritingYear" | "reinsured" | "inception" | "expiry" | "basis" | "territory" | "perils" | "interest" | "instalments" | "paymentTerms" | "adjustment" | "ultimateNetLoss" | "lossOccurrence" | "conditions" | "security" | "subscription" | "law" | "leadFollow" | "subscribers";
  before: string | null;
  after: string | null;
}>;
  decidedByUserId?: string;
};
  draftingRulesVersion: string;
  eventId: string;
  eventType: string;
  occurredAt: string;
  requestId: string;
  treatyId: string;
  documentHash?: string;
  draftId?: string;
}>;
  documentHash?: string | string | null | string | string;
  documentId?: string | string | null | string | string;
  provenance?: {
  agentVersion: string;
  clauseLibraryId: string;
  draftingRulesId: string;
  engineVersion: string;
  inputRefs: {
  clauseLibrary: {
  contentHash: string;
  id: string;
};
  draftingRules: {
  contentHash: string;
  id: string;
};
  request: {
  contentHash: string;
  id: string;
};
  treatyTerms: {
  contentHash: string;
  id: string;
};
};
  llm: {
  deployment: string;
  promptVersion: string;
  use: string;
};
  timestamps: {
  completedAt: string;
  requestedAt: string;
};
};
  releasedAt?: null | null | null | null | string;
  supersedesDraftId?: string;
  modelGovernanceRequestRef?: string;
  contractFields?: {
  legalName?: string;
  address?: string;
  logoPath?: string;
  contractType?: string;
  programmeName?: string;
  underwritingYear?: string;
  reinsured?: string;
  inception?: string;
  expiry?: string;
  basis?: string;
  territory?: string;
  perils?: string;
  interest?: string;
  instalments?: string;
  paymentTerms?: string;
  adjustment?: string;
  ultimateNetLoss?: string;
  lossOccurrence?: string;
  conditions?: string;
  security?: string;
  subscription?: string;
  law?: string;
  leadFollow?: string;
  subscribers?: string;
};
  referralResolutions?: Array<{
  key: string;
  clauseId: string;
  status: "RESOLVED_BY_STANDARD_CLAUSE";
  resolvedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  resolvedAt: string;
  fromClauseId: string;
  toClauseId: string;
  toVersion: string;
}>;
};
  currentApprovalId: string | null;
  requestedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
} | null;
  requestedAt: string | null;
  decision: {
  action: "APPROVE" | "REJECT";
  decidedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  decidedAt: string;
  comment: string;
} | null;
  boundSnapshot: {
  draft: {
  id: string;
  docType: "TermsDraft";
  partitionKey: string;
  treatyId: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0";
  requestId: string;
  correlationId: string;
  status: string;
  draftVersion: string;
  clauseLibraryVersion: string;
  draftingRulesVersion: string;
  umr: string;
  layers: Array<{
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
  reason: string | null | null | null;
}>;
  premium: {
  depositPremiumTotal: number;
  slipDepositPremiumTotal: number;
  minimumAndDeposit: number;
  gnpiEstimate: number;
  changePct: number;
};
  clauses: Array<{
  clauseId: string;
  version: string;
  source: string;
  title: string;
  text: string;
  parameters?: null | null | null | {
  windstorm_hours: number;
  flood_hours: number;
  earthquake_hours: number;
} | {
  threshold_m: number;
  days: number;
} | {
  min_rating: string;
} | null | null | null | null | null;
  replaces?: string;
}>;
  subjectivities: Array<{
  source: string;
  text: string;
}>;
  changesVsSlip: Array<{
  target: string;
  fromValue: string;
  toValue: string;
  basis: string;
}>;
  automaticActions: Array<{
  action: string;
  fromClause?: string;
  toClause?: string;
  toVersion?: string;
  clause?: string;
  version?: string;
  source?: string;
}>;
  escalations: Array<{
  rule: string;
  layer?: string;
  agreed?: number;
  technical?: number;
  ratio?: number;
  requiredAction: string;
  clauseId?: string;
  standardAlternative?: string;
  note?: string;
  parameter?: string;
}>;
  notifications: Array<{
  rule: string;
  layer?: string;
  ratio?: number;
  fromClause?: string;
  toClause?: string;
  clauseId?: string;
}>;
  document: {
  fileName: string;
  redlineBaseline: string;
};
  ourProposedWrittenLinePct: number;
  approvals?: Array<{
  approvalId: string;
  kind: string;
  escalationKey?: string;
  action: string;
  reason: string;
  alternativeClauseId?: null | null | string | null | null;
  rateOnLine?: null;
  decidedBy: string;
  actorRole: string;
  decidedAt: string;
}>;
  auditEvents?: Array<{
  agentVersion: string;
  clauseLibraryVersion: string;
  correlationId: string;
  details: {
  draftId?: string;
  documentHash?: string;
  documentId?: string;
  escalationKey?: string;
  action?: string;
  decidedBy?: string;
  reason?: string;
  releasedBy?: string;
  modelGovernanceRequestId?: string;
  nextAgent?: string;
  contractFieldChanges?: Array<{
  field: "legalName" | "address" | "logoPath" | "contractType" | "programmeName" | "underwritingYear" | "reinsured" | "inception" | "expiry" | "basis" | "territory" | "perils" | "interest" | "instalments" | "paymentTerms" | "adjustment" | "ultimateNetLoss" | "lossOccurrence" | "conditions" | "security" | "subscription" | "law" | "leadFollow" | "subscribers";
  before: string | null;
  after: string | null;
}>;
  decidedByUserId?: string;
};
  draftingRulesVersion: string;
  eventId: string;
  eventType: string;
  occurredAt: string;
  requestId: string;
  treatyId: string;
  documentHash?: string;
  draftId?: string;
}>;
  documentHash?: string | string | null | string | string;
  documentId?: string | string | null | string | string;
  provenance?: {
  agentVersion: string;
  clauseLibraryId: string;
  draftingRulesId: string;
  engineVersion: string;
  inputRefs: {
  clauseLibrary: {
  contentHash: string;
  id: string;
};
  draftingRules: {
  contentHash: string;
  id: string;
};
  request: {
  contentHash: string;
  id: string;
};
  treatyTerms: {
  contentHash: string;
  id: string;
};
};
  llm: {
  deployment: string;
  promptVersion: string;
  use: string;
};
  timestamps: {
  completedAt: string;
  requestedAt: string;
};
};
  releasedAt?: null | null | null | null | string;
  supersedesDraftId?: string;
  modelGovernanceRequestRef?: string;
  contractFields?: {
  legalName?: string;
  address?: string;
  logoPath?: string;
  contractType?: string;
  programmeName?: string;
  underwritingYear?: string;
  reinsured?: string;
  inception?: string;
  expiry?: string;
  basis?: string;
  territory?: string;
  perils?: string;
  interest?: string;
  instalments?: string;
  paymentTerms?: string;
  adjustment?: string;
  ultimateNetLoss?: string;
  lossOccurrence?: string;
  conditions?: string;
  security?: string;
  subscription?: string;
  law?: string;
  leadFollow?: string;
  subscribers?: string;
};
  referralResolutions?: Array<{
  key: string;
  clauseId: string;
  status: "RESOLVED_BY_STANDARD_CLAUSE";
  resolvedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  resolvedAt: string;
  fromClauseId: string;
  toClauseId: string;
  toVersion: string;
}>;
};
  preview: Record<string, unknown>;
  pricingResultId: string;
  participation: {
  ourLinePct: number;
  placementRole: "Lead" | "Follow";
  decidedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  decidedAt: string;
};
  metrics: {
  ourLinePct: number;
  exposureEur: number;
  premiumShareEur: number;
  layers: Array<{
  layer: string;
  limit: number;
  quotedRol: number;
  technicalRol: number;
  quotedPremium: number;
  adequacy: number;
}>;
};
  authorityVersion: string;
  treaty: {
  treatyId: string;
  umr: string;
  cedent: string;
  broker: string;
  programmeName: string;
};
  openLegalReferrals: Array<{
  key: string;
  clauseId: string;
  rule: string;
  status: "OPEN";
}>;
  quoteTerms?: {
  validUntil: string;
  firmOrderRequiredBy: string;
};
} | null;
  auditEvents: Array<{
  eventId: string;
  seq: number;
  timestamp: string;
  treatyId: string;
  correlationId: string;
  type: string;
  actor: unknown;
  agent: string | null;
  payload: Record<string, unknown>;
  llm?: {
  deployment: string;
  region: string;
  promptVersion: string;
};
  versions?: Record<string, string>;
  catModels?: Array<{
  vendor: string;
  version: string;
}>;
  inputs?: Array<{
  ref: string;
  hash: string;
}>;
  outputs?: Array<{
  ref: string;
  hash: string;
}>;
}>;
  approvedSnapshot: {
  draft: {
  id: string;
  docType: "TermsDraft";
  partitionKey: string;
  treatyId: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0";
  requestId: string;
  correlationId: string;
  status: string;
  draftVersion: string;
  clauseLibraryVersion: string;
  draftingRulesVersion: string;
  umr: string;
  layers: Array<{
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
  reason: string | null | null | null;
}>;
  premium: {
  depositPremiumTotal: number;
  slipDepositPremiumTotal: number;
  minimumAndDeposit: number;
  gnpiEstimate: number;
  changePct: number;
};
  clauses: Array<{
  clauseId: string;
  version: string;
  source: string;
  title: string;
  text: string;
  parameters?: null | null | null | {
  windstorm_hours: number;
  flood_hours: number;
  earthquake_hours: number;
} | {
  threshold_m: number;
  days: number;
} | {
  min_rating: string;
} | null | null | null | null | null;
  replaces?: string;
}>;
  subjectivities: Array<{
  source: string;
  text: string;
}>;
  changesVsSlip: Array<{
  target: string;
  fromValue: string;
  toValue: string;
  basis: string;
}>;
  automaticActions: Array<{
  action: string;
  fromClause?: string;
  toClause?: string;
  toVersion?: string;
  clause?: string;
  version?: string;
  source?: string;
}>;
  escalations: Array<{
  rule: string;
  layer?: string;
  agreed?: number;
  technical?: number;
  ratio?: number;
  requiredAction: string;
  clauseId?: string;
  standardAlternative?: string;
  note?: string;
  parameter?: string;
}>;
  notifications: Array<{
  rule: string;
  layer?: string;
  ratio?: number;
  fromClause?: string;
  toClause?: string;
  clauseId?: string;
}>;
  document: {
  fileName: string;
  redlineBaseline: string;
};
  ourProposedWrittenLinePct: number;
  approvals?: Array<{
  approvalId: string;
  kind: string;
  escalationKey?: string;
  action: string;
  reason: string;
  alternativeClauseId?: null | null | string | null | null;
  rateOnLine?: null;
  decidedBy: string;
  actorRole: string;
  decidedAt: string;
}>;
  auditEvents?: Array<{
  agentVersion: string;
  clauseLibraryVersion: string;
  correlationId: string;
  details: {
  draftId?: string;
  documentHash?: string;
  documentId?: string;
  escalationKey?: string;
  action?: string;
  decidedBy?: string;
  reason?: string;
  releasedBy?: string;
  modelGovernanceRequestId?: string;
  nextAgent?: string;
  contractFieldChanges?: Array<{
  field: "legalName" | "address" | "logoPath" | "contractType" | "programmeName" | "underwritingYear" | "reinsured" | "inception" | "expiry" | "basis" | "territory" | "perils" | "interest" | "instalments" | "paymentTerms" | "adjustment" | "ultimateNetLoss" | "lossOccurrence" | "conditions" | "security" | "subscription" | "law" | "leadFollow" | "subscribers";
  before: string | null;
  after: string | null;
}>;
  decidedByUserId?: string;
};
  draftingRulesVersion: string;
  eventId: string;
  eventType: string;
  occurredAt: string;
  requestId: string;
  treatyId: string;
  documentHash?: string;
  draftId?: string;
}>;
  documentHash?: string | string | null | string | string;
  documentId?: string | string | null | string | string;
  provenance?: {
  agentVersion: string;
  clauseLibraryId: string;
  draftingRulesId: string;
  engineVersion: string;
  inputRefs: {
  clauseLibrary: {
  contentHash: string;
  id: string;
};
  draftingRules: {
  contentHash: string;
  id: string;
};
  request: {
  contentHash: string;
  id: string;
};
  treatyTerms: {
  contentHash: string;
  id: string;
};
};
  llm: {
  deployment: string;
  promptVersion: string;
  use: string;
};
  timestamps: {
  completedAt: string;
  requestedAt: string;
};
};
  releasedAt?: null | null | null | null | string;
  supersedesDraftId?: string;
  modelGovernanceRequestRef?: string;
  contractFields?: {
  legalName?: string;
  address?: string;
  logoPath?: string;
  contractType?: string;
  programmeName?: string;
  underwritingYear?: string;
  reinsured?: string;
  inception?: string;
  expiry?: string;
  basis?: string;
  territory?: string;
  perils?: string;
  interest?: string;
  instalments?: string;
  paymentTerms?: string;
  adjustment?: string;
  ultimateNetLoss?: string;
  lossOccurrence?: string;
  conditions?: string;
  security?: string;
  subscription?: string;
  law?: string;
  leadFollow?: string;
  subscribers?: string;
};
  referralResolutions?: Array<{
  key: string;
  clauseId: string;
  status: "RESOLVED_BY_STANDARD_CLAUSE";
  resolvedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  resolvedAt: string;
  fromClauseId: string;
  toClauseId: string;
  toVersion: string;
}>;
};
  preview: Record<string, unknown>;
  pricingResultId: string;
  participation: {
  ourLinePct: number;
  placementRole: "Lead" | "Follow";
  decidedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  decidedAt: string;
};
  metrics: {
  ourLinePct: number;
  exposureEur: number;
  premiumShareEur: number;
  layers: Array<{
  layer: string;
  limit: number;
  quotedRol: number;
  technicalRol: number;
  quotedPremium: number;
  adequacy: number;
}>;
};
  authorityVersion: string;
  treaty: {
  treatyId: string;
  umr: string;
  cedent: string;
  broker: string;
  programmeName: string;
};
  openLegalReferrals: Array<{
  key: string;
  clauseId: string;
  rule: string;
  status: "OPEN";
}>;
  quoteTerms?: {
  validUntil: string;
  firmOrderRequiredBy: string;
};
} | null;
  approvedTermsHash: string | null;
  quoteRelease: {
  releasedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  releasedAt: string;
  termsHash: string;
  channel: "outlook-draft" | "clipboard";
  messageId: string | null;
  webLink: string | null;
} | null;
  firmOrder: {
  date: string;
  brokerReference: string;
  recordedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  recordedAt: string;
  snapshot: {
  draft: {
  id: string;
  docType: "TermsDraft";
  partitionKey: string;
  treatyId: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0";
  requestId: string;
  correlationId: string;
  status: string;
  draftVersion: string;
  clauseLibraryVersion: string;
  draftingRulesVersion: string;
  umr: string;
  layers: Array<{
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
  reason: string | null | null | null;
}>;
  premium: {
  depositPremiumTotal: number;
  slipDepositPremiumTotal: number;
  minimumAndDeposit: number;
  gnpiEstimate: number;
  changePct: number;
};
  clauses: Array<{
  clauseId: string;
  version: string;
  source: string;
  title: string;
  text: string;
  parameters?: null | null | null | {
  windstorm_hours: number;
  flood_hours: number;
  earthquake_hours: number;
} | {
  threshold_m: number;
  days: number;
} | {
  min_rating: string;
} | null | null | null | null | null;
  replaces?: string;
}>;
  subjectivities: Array<{
  source: string;
  text: string;
}>;
  changesVsSlip: Array<{
  target: string;
  fromValue: string;
  toValue: string;
  basis: string;
}>;
  automaticActions: Array<{
  action: string;
  fromClause?: string;
  toClause?: string;
  toVersion?: string;
  clause?: string;
  version?: string;
  source?: string;
}>;
  escalations: Array<{
  rule: string;
  layer?: string;
  agreed?: number;
  technical?: number;
  ratio?: number;
  requiredAction: string;
  clauseId?: string;
  standardAlternative?: string;
  note?: string;
  parameter?: string;
}>;
  notifications: Array<{
  rule: string;
  layer?: string;
  ratio?: number;
  fromClause?: string;
  toClause?: string;
  clauseId?: string;
}>;
  document: {
  fileName: string;
  redlineBaseline: string;
};
  ourProposedWrittenLinePct: number;
  approvals?: Array<{
  approvalId: string;
  kind: string;
  escalationKey?: string;
  action: string;
  reason: string;
  alternativeClauseId?: null | null | string | null | null;
  rateOnLine?: null;
  decidedBy: string;
  actorRole: string;
  decidedAt: string;
}>;
  auditEvents?: Array<{
  agentVersion: string;
  clauseLibraryVersion: string;
  correlationId: string;
  details: {
  draftId?: string;
  documentHash?: string;
  documentId?: string;
  escalationKey?: string;
  action?: string;
  decidedBy?: string;
  reason?: string;
  releasedBy?: string;
  modelGovernanceRequestId?: string;
  nextAgent?: string;
  contractFieldChanges?: Array<{
  field: "legalName" | "address" | "logoPath" | "contractType" | "programmeName" | "underwritingYear" | "reinsured" | "inception" | "expiry" | "basis" | "territory" | "perils" | "interest" | "instalments" | "paymentTerms" | "adjustment" | "ultimateNetLoss" | "lossOccurrence" | "conditions" | "security" | "subscription" | "law" | "leadFollow" | "subscribers";
  before: string | null;
  after: string | null;
}>;
  decidedByUserId?: string;
};
  draftingRulesVersion: string;
  eventId: string;
  eventType: string;
  occurredAt: string;
  requestId: string;
  treatyId: string;
  documentHash?: string;
  draftId?: string;
}>;
  documentHash?: string | string | null | string | string;
  documentId?: string | string | null | string | string;
  provenance?: {
  agentVersion: string;
  clauseLibraryId: string;
  draftingRulesId: string;
  engineVersion: string;
  inputRefs: {
  clauseLibrary: {
  contentHash: string;
  id: string;
};
  draftingRules: {
  contentHash: string;
  id: string;
};
  request: {
  contentHash: string;
  id: string;
};
  treatyTerms: {
  contentHash: string;
  id: string;
};
};
  llm: {
  deployment: string;
  promptVersion: string;
  use: string;
};
  timestamps: {
  completedAt: string;
  requestedAt: string;
};
};
  releasedAt?: null | null | null | null | string;
  supersedesDraftId?: string;
  modelGovernanceRequestRef?: string;
  contractFields?: {
  legalName?: string;
  address?: string;
  logoPath?: string;
  contractType?: string;
  programmeName?: string;
  underwritingYear?: string;
  reinsured?: string;
  inception?: string;
  expiry?: string;
  basis?: string;
  territory?: string;
  perils?: string;
  interest?: string;
  instalments?: string;
  paymentTerms?: string;
  adjustment?: string;
  ultimateNetLoss?: string;
  lossOccurrence?: string;
  conditions?: string;
  security?: string;
  subscription?: string;
  law?: string;
  leadFollow?: string;
  subscribers?: string;
};
  referralResolutions?: Array<{
  key: string;
  clauseId: string;
  status: "RESOLVED_BY_STANDARD_CLAUSE";
  resolvedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  resolvedAt: string;
  fromClauseId: string;
  toClauseId: string;
  toVersion: string;
}>;
};
  preview: Record<string, unknown>;
  pricingResultId: string;
  participation: {
  ourLinePct: number;
  placementRole: "Lead" | "Follow";
  decidedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  decidedAt: string;
};
  metrics: {
  ourLinePct: number;
  exposureEur: number;
  premiumShareEur: number;
  layers: Array<{
  layer: string;
  limit: number;
  quotedRol: number;
  technicalRol: number;
  quotedPremium: number;
  adequacy: number;
}>;
};
  authorityVersion: string;
  treaty: {
  treatyId: string;
  umr: string;
  cedent: string;
  broker: string;
  programmeName: string;
};
  openLegalReferrals: Array<{
  key: string;
  clauseId: string;
  rule: string;
  status: "OPEN";
}>;
  quoteTerms?: {
  validUntil: string;
  firmOrderRequiredBy: string;
};
};
  baseTermsHash: string;
  termsHash: string;
} | null;
  outlookDraft: {
  pending: boolean;
  termsHash: string;
  requestedBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
};
  messageId: string | null;
  webLink: string | null;
} | null;
  boundBy: {
  userId: string;
  upn: string;
  displayName: string;
  roles: Array<string>;
} | null;
  boundAt: string | null;
  reapprovalRequired: boolean;
}
