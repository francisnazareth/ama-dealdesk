import type { IncomingMessage, ServerResponse } from "node:http";
import type { DocumentType, IntakeResult, TreatyDetails, TreatyFieldExtractions } from "../src/submission/types";

export interface SubmissionBundle {
  submissionId: string;
  source: "upload" | "email";
  umr?: string;
  receivedAt: string;
  sender?: { address: string; displayName: string; company: string };
  subject?: string;
  emailBodyHtml?: string;
  files: { fileId: string; name: string; contentType: string; size: number; blobPath: string; role: DocumentType }[];
}
export function startIntake(bundle: SubmissionBundle, context: {
  actor: { userId: string; email: string }; archiveFileId: string;
}): Promise<{
  files: { fileId: string; documentType: DocumentType; confidence: number }[];
  missingDocuments: string[]; intakeResult: IntakeResult;
}>;
export function publishIntakeEvent(
  bundle: SubmissionBundle & { sender: NonNullable<SubmissionBundle["sender"]> },
  actor: { userId: string }, type: "submission.received" | "submission.updated",
): void;
export function mergeEmailExtraction(
  draft: { treatyDetails?: Partial<TreatyDetails>; fieldExtractions?: TreatyFieldExtractions },
  files: { extracted?: Partial<TreatyDetails>; fieldExtractions?: TreatyFieldExtractions }[],
): { treatyDetails: Partial<TreatyDetails>; fieldExtractions: TreatyFieldExtractions };

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string);
}

export function validateSerializedSession(
  serialized: string,
): { userId: string; email: string } | null;
export function subscribeToSubmissionEvents(
  submissionId: string,
  socket: { readyState: number; send(message: string): void },
): () => void;
export function publishSubmissionEvent(
  submissionId: string,
  event: Record<string, unknown>,
): void;
export function createSubmissionId(): string;
export function startEmailIntakeWorker(): () => void;
export function safeFileName(value: string): string;
export function validateArchiveEntryName(value: string): string;
export function extractZipToTemp(content: Buffer, options?: { ignoreInlineImages?: boolean }): Promise<
  Array<{
    fileName: string;
    content: Buffer;
    contentType: string;
    sha256: string;
    size: number;
  }>
>;
export function normalizeDocumentType(agentType: string): string;
export function statusFromAnalysis(analysis: unknown, fileName?: string): {
  state: "ready" | "needs_review";
  facts: string[];
  issues: Array<{
    severity: "critical" | "warning" | "info";
    message: string;
    evidenceRefs: string[];
  }>;
  extracted?: Record<string, string | null>;
  fieldExtractions?: Record<
    string,
    {
      sourceFile: string;
      sourceLocator: string;
      extractedText: string;
      confidence: number;
      conflict: boolean;
      originalValue: string;
      state: "ai";
    }
  >;
};
export function assertManualAssignmentAllowed(
  confidence: unknown,
  documentType: unknown,
): void;
export function handleSubmissionApi(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
): Promise<boolean>;
