import type { DemoUser } from "../domain";
import type { UnderwritingWizardStep } from "../workflow/UnderwritingWizard";

export type DocumentType =
  | "broker_slip"
  | "exposure_schedule"
  | "loss_triangles"
  | "cat_model_outputs"
  | "supporting"
  | "unassigned";

export type FileProcessingState =
  | "uploading"
  | "processing"
  | "ready"
  | "needs_review"
  | "failed"
  | "missing";

export interface SubmissionIssue {
  severity: "critical" | "warning" | "info";
  message: string;
  evidenceRefs?: string[];
}

export interface SubmissionIssueNotification extends SubmissionIssue {
  id: string;
  documentType: DocumentType;
  fileName: string;
}

export type IntakeStatus =
  | "INCOMPLETE_AWAITING_DOCUMENTS"
  | "BLOCKED_HUMAN_REVIEW"
  | "INTAKE_COMPLETE"
  | "READY_FOR_EXPOSURE_RECONSTRUCTION";

export interface IntakeStatusReason {
  code: string;
  message: string;
  evidenceRefs: string[];
}

export interface IntakeResult {
  schemaName: "intake-result";
  schemaVersion: "1.0.0";
  intakeResultId: string;
  submissionId: string;
  version: number;
  status: IntakeStatus;
  statusReasons: IntakeStatusReason[];
  createdAt: string;
  treatyDetailsConfirmed: boolean;
  overallConfidence: number;
  sha256: string;
}

export interface ExposureReconstructionState {
  requestId: string;
  state: "queued" | "pending_implementation";
  blobUrl: string;
  sha256: string;
  startedAt: string;
}

export interface ProcessingProvenance {
  agentName?: string;
  agentVersion?: string;
  modelDeployment?: string;
  fileHash?: string;
  extractionMethod?:
    | "azure_document_intelligence"
    | "spreadsheet_cached_values"
    | "openxml_document";
}

export interface TreatyDetails {
  cedent: string;
  broker: string;
  umr: string;
  lineOfBusiness: "Property Cat" | "Specialty" | "Casualty" | "";
  inceptionDate: string;
  quoteDeadline: string;
  assignedUnderwriter: string;
}

export type TreatyField = keyof TreatyDetails;

export interface TreatyFieldExtraction {
  sourceFile: string;
  sourceLocator: string;
  extractedText: string;
  confidence: number;
  conflict: boolean;
  originalValue: string;
  state: "ai" | "edited";
}

export type TreatyFieldExtractions = Partial<
  Record<TreatyField, TreatyFieldExtraction>
>;

export interface TreatyDetailsConfirmation {
  by: string;
  at: string;
  fieldsAiFilled: TreatyField[];
  fieldsEdited: TreatyField[];
}

export interface SubmissionFile {
  localId: string;
  fileId?: string;
  file: File;
  displayName?: string;
  displaySize?: number;
  retryable?: boolean;
  documentType: DocumentType;
  state: FileProcessingState;
  progress: number;
  confidence?: number;
  facts: string[];
  issues: SubmissionIssue[];
  error?: string;
  hash?: string;
  activity?: string;
  provenance?: ProcessingProvenance;
}

export interface ExtractedUploadFile {
  fileId: string;
  fileName: string;
  size: number;
  contentType: string;
  sha256: string;
}

export interface SavedSubmissionFile {
  fileId: string;
  fileName: string;
  size: number;
  contentType: string;
  sha256: string;
  documentType: DocumentType;
  state: FileProcessingState;
  confidence?: number;
  facts: string[];
  issues: SubmissionIssue[];
  error?: string;
  provenance?: ProcessingProvenance;
}

export interface SubmissionOrigin {
  source?: "upload" | "email";
  sender?: { address: string; displayName: string; company: string };
  receivedAt?: string;
  intakeTimeline?: { id: string; source: "email" | "system"; evidenceRef?: string; message: string; occurredAt: string; durationSeconds?: number }[];
}
export interface SubmissionDraftSummary extends SubmissionOrigin {
  submissionId: string;
  status: "draft";
  treatyDetails: Partial<TreatyDetails>;
  fileCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SubmissionDraft extends SubmissionDraftSummary {
  files: SavedSubmissionFile[];
  submissionBrief?: SubmissionCardBrief;
  missingDocuments?: string[];
  fieldExtractions?: TreatyFieldExtractions;
  treatyDetailsConfirmed?: boolean;
  detailsConfirmed?: TreatyDetailsConfirmation;
  intakeResult?: IntakeResult;
  exposureReconstructionRequest?: ExposureReconstructionState | null;
}

export interface SubmissionCardBrief {
  status: string;
  submissionId?: string;
  parties?: { cedent?: string | { name?: string }; broker?: string | { name?: string } };
  programme?: { type?: string; territory?: string };
  umr?: string;
  currency?: string;
  dates?: { inception?: string; expiry?: string };
  layers?: { name?: string; limit?: number | null; attachment?: number | null; depositPremium?: number | null }[];
  totals?: { limit?: number | null; depositPremium?: number | null; expiringPremium?: number | null; premiumChangePct?: number | null };
}

export interface SubmissionState {
  files: SubmissionFile[];
  missingTypes: DocumentType[];
}

export interface FileStatusResponse {
  state: "processing" | "ready" | "needs_review" | "failed";
  facts: string[];
  issues: SubmissionIssue[];
  extracted?: Partial<TreatyDetails>;
  fieldExtractions?: TreatyFieldExtractions;
  error?: string;
  provenance?: ProcessingProvenance;
  documentType?: DocumentType;
  confidence?: number;
  intakeResult?: IntakeResult;
  missingDocuments?: string[];
}

export interface SubmissionAuditRecord {
  who: string;
  what: string;
  when: string;
  fileHash?: string;
  agentName: string;
  agentVersion: string;
  modelDeployment?: string;
  extractionMethod?: ProcessingProvenance["extractionMethod"];
}

export interface SubmissionActivityEvent {
  id: string;
  type: "submission.activity" | "submission.connected";
  submissionId: string;
  timestamp: string;
  stage?: string;
  status?: "active" | "complete" | "error";
  message?: string;
  fileId?: string;
  fileName?: string;
  documentType?: DocumentType;
  confidence?: number;
  agentName?: string;
  agentVersion?: string;
  modelDeployment?: string;
  fileHash?: string;
  extractionMethod?: ProcessingProvenance["extractionMethod"];
}

export interface SubmissionResult {
  submissionId: string;
  draft?: SubmissionDraft;
  details: TreatyDetails;
  needsReviewCount: number;
  auditRecords: SubmissionAuditRecord[];
  orchestrationId?: string;
  workflowStatus?: "exposure_reconstruction";
}

export interface NewSubmissionPageProps {
  currentUser: DemoUser;
  submissionId?: string;
  onCancel: () => void;
  onSaved?: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onIssuesChange?: (issues: SubmissionIssueNotification[]) => void;
  onSubmissionIdChange?: (id: string | undefined) => void;
  onDraftBrokerQuery?: (submissionId: string) => void;
  onSubmitted: (result: SubmissionResult) => void;
  onStepSelect?: (step: UnderwritingWizardStep) => void;
}

export const REQUIRED_DOCUMENT_TYPES: DocumentType[] = [
  "broker_slip",
  "exposure_schedule",
  "loss_triangles",
  "cat_model_outputs",
];

export const DOCUMENT_LABELS: Record<DocumentType, string> = {
  broker_slip: "Broker slip",
  exposure_schedule: "Exposure schedule",
  loss_triangles: "Loss triangles",
  cat_model_outputs: "Cat model outputs",
  supporting: "Supporting documents",
  unassigned: "Unassigned",
};

export const DOCUMENT_ACCEPTS: Record<DocumentType, string[]> = {
  broker_slip: [".pdf", ".docx"],
  exposure_schedule: [".xlsx", ".xls", ".csv"],
  loss_triangles: [".xlsx", ".xls", ".csv"],
  cat_model_outputs: [".xlsx", ".xls", ".csv", ".zip"],
  supporting: [".pdf", ".docx", ".xlsx", ".xls", ".csv", ".zip"],
  unassigned: [".pdf", ".docx", ".xlsx", ".xls", ".csv", ".zip"],
};

export const EMPTY_TREATY_DETAILS = (): TreatyDetails => ({
  cedent: "",
  broker: "",
  umr: "",
  lineOfBusiness: "",
  inceptionDate: "",
  quoteDeadline: "",
  assignedUnderwriter: "",
});
