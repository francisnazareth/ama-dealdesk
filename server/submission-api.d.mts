import type { IncomingMessage, ServerResponse } from "node:http";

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
