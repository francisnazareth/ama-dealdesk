import { SESSION_STORAGE_KEY } from "../auth";
import type { VisualiserSource } from "./visualisation/types";
import type {
  DocumentType,
  ExtractedUploadFile,
  FileStatusResponse,
  IntakeResult,
  SubmissionActivityEvent,
  SubmissionDraft,
  SubmissionDraftSummary,
  TreatyDetails,
  TreatyDetailsConfirmation,
  TreatyFieldExtractions,
} from "./types";

export interface SubmissionService {
  connectInbox?(onChange: () => void): () => void;
  getInputVisualisationSource?(submissionId: string, fileId: string): Promise<VisualiserSource>;
  createSubmission(): Promise<{
    submissionId: string;
    intakeResult?: IntakeResult;
  }>;
  listDrafts(): Promise<SubmissionDraftSummary[]>;
  getDraft(submissionId: string): Promise<SubmissionDraft>;
  deleteDraft(submissionId: string): Promise<void>;
  uploadFile(
    submissionId: string,
    file: File,
    documentType: DocumentType | undefined,
    onProgress: (progress: number) => void,
  ): Promise<{ fileId: string; extractedFiles?: ExtractedUploadFile[] }>;
  classifyFile(
    submissionId: string,
    fileId: string,
  ): Promise<{ documentType: DocumentType; confidence: number }>;
  classifyBundle?(
    submissionId: string,
    archiveFileId: string,
    fileIds: string[],
  ): Promise<{
    files: Array<{
      fileId: string;
      documentType: DocumentType;
      confidence: number;
    }>;
    missingDocuments: string[];
    intakeResult?: IntakeResult;
  }>;
  getFileStatus(submissionId: string, fileId: string): Promise<FileStatusResponse>;
  assignFileType(
    submissionId: string,
    fileId: string,
    documentType: Exclude<DocumentType, "unassigned">,
  ): Promise<void>;
  confirmTreatyDetails?(
    submissionId: string,
    confirmedBy: string,
  ): Promise<{
    intakeResult: IntakeResult;
    detailsConfirmed: TreatyDetailsConfirmation;
  }>;
  startUnderwriting?(
    submissionId: string,
    intakeResult: IntakeResult,
  ): Promise<{
    status: "exposure_reconstruction";
    orchestrationId: string;
    intakeResult: IntakeResult;
  }>;
  deleteFile(submissionId: string, fileId: string): Promise<void>;
  patchSubmission(
    submissionId: string,
    details: Partial<TreatyDetails>,
    markSaved?: boolean,
    fieldExtractions?: TreatyFieldExtractions,
  ): Promise<IntakeResult | void>;
  submitSubmission(
    submissionId: string,
  ): Promise<{ status: "intake" | "intake_exception" }>;
  connectEvents?(
    submissionId: string,
    onEvent: (event: SubmissionActivityEvent) => void,
  ): () => void;
}

interface MockFileRecord {
  file: File;
  documentType?: DocumentType;
  readyAt: number;
}

const demoResults: Record<
  string,
  {
    documentType: DocumentType;
    state: "ready" | "needs_review";
    facts: string[];
    issues?: string[];
    extracted?: Partial<TreatyDetails>;
  }
> = {
  "Sample Broker Slip - Property Catastrophe XoL Treaty 2027.docx": {
    documentType: "broker_slip",
    state: "ready",
    facts: [
      "4 layers, EUR 550m xs 50m",
      "Deposit premium EUR 32.5m",
      "Inception 1 Jan 2027",
      "12 clause references",
    ],
    extracted: {
      cedent: "Rheinland Mutual Versicherung AG",
      broker: "Meridian Re Brokers Ltd",
      umr: "B9999MRB2701234",
      lineOfBusiness: "Property Cat",
      inceptionDate: "2027-01-01",
      quoteDeadline: "2026-12-01",
    },
  },
  "Rheinland Mutual 2027 - Exposure Schedule.xlsx": {
    documentType: "exposure_schedule",
    state: "needs_review",
    facts: ["TIV EUR 434,000m (+6.0%)", "7 regions, 4 lines of business"],
    issues: [
      "Bavaria TIV +14.3%, above 10% escalation threshold",
      "Acquired Bavarian agricultural book (EUR 9,200m) has no LoB split or flood-zone data",
      "Rhineland-Palatinate agricultural: 8% of locations geocoded to postcode centroid",
    ],
  },
  "Rheinland Mutual 2027 - Cat Loss Triangles.xlsx": {
    documentType: "loss_triangles",
    state: "needs_review",
    facts: [
      "Accident years 2016-2025",
      "Incurred and paid triangles",
      "8 events above EUR 25m",
    ],
    issues: [
      "Accident year 2019 missing",
      "AY 2021 (Flood Bernd) shows late adverse incurred development",
    ],
  },
  "Rheinland Mutual 2027 - Cat Model Outputs.xlsx": {
    documentType: "cat_model_outputs",
    state: "needs_review",
    facts: [
      "2 vendor models + blended view",
      "1-in-100 OEP EUR 365m (blended)",
      "AAL EUR 44m (blended)",
    ],
    issues: [
      "Vendor model B does not model flood (12% broker load used)",
      "Vendor model B dropped 24,300 locations (EUR 2,200m TIV)",
    ],
  },
};

const isTest = import.meta.env.MODE === "test";
const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));

function inferDocumentType(name: string): {
  documentType: DocumentType;
  confidence: number;
} {
  const demo = demoResults[name];
  if (demo) return { documentType: demo.documentType, confidence: 0.98 };
  const normalized = name.toLowerCase();
  if (normalized.includes("slip")) return { documentType: "broker_slip", confidence: 0.91 };
  if (normalized.includes("exposure")) return { documentType: "exposure_schedule", confidence: 0.88 };
  if (normalized.includes("triangle") || normalized.includes("loss")) {
    return { documentType: "loss_triangles", confidence: 0.84 };
  }
  if (normalized.includes("model") || normalized.includes("ep curve")) {
    return { documentType: "cat_model_outputs", confidence: 0.86 };
  }
  return { documentType: "unassigned", confidence: 0.55 };
}

export function createTestSubmissionService(): SubmissionService {
  const records = new Map<string, MockFileRecord>();
  const submissionId = `SUB-${crypto.randomUUID()}`;
  return {
    async createSubmission() {
      await wait(isTest ? 1 : 120);
      return { submissionId };
    },
    async listDrafts() {
      return [];
    },
    async getDraft(requestedSubmissionId) {
      return {
        submissionId: requestedSubmissionId,
        status: "draft",
        treatyDetails: {},
        fileCount: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        files: [],
      };
    },
    async deleteDraft() {},
    async uploadFile(_submissionId, file, documentType, onProgress) {
      const duration = isTest ? 8 : 1000 + Math.random() * 1000;
      const steps = 8;
      for (let step = 1; step <= steps; step += 1) {
        await wait(duration / steps);
        onProgress(Math.round((step / steps) * 100));
      }
      const fileId = crypto.randomUUID();
      records.set(fileId, {
        file,
        documentType,
        readyAt: Date.now() + (isTest ? 15 : 2000 + Math.random() * 2000),
      });
      return { fileId };
    },
    async classifyFile(_submissionId, fileId) {
      const record = records.get(fileId);
      if (!record) throw new Error("Uploaded file was not found.");
      return inferDocumentType(record.file.name);
    },
    async classifyBundle(_submissionId, _archiveFileId, fileIds) {
      return {
        files: fileIds.map((fileId) => ({
          fileId,
          documentType: "unassigned",
          confidence: 0.55,
        })),
        missingDocuments: [],
      };
    },
    async getFileStatus(_submissionId, fileId) {
      const record = records.get(fileId);
      if (!record) throw new Error("Uploaded file was not found.");
      if (Date.now() < record.readyAt) {
        return { state: "processing", facts: [], issues: [] };
      }
      const demo = demoResults[record.file.name];
      if (!demo) {
        return {
          state: "ready",
          facts: ["Document indexed", "Text extraction complete"],
          issues: [],
        };
      }
      return {
        state: demo.state,
        facts: demo.facts,
        issues: (demo.issues ?? []).map((message) => ({
          severity: "warning",
          message,
        })),
        extracted: demo.extracted,
        fieldExtractions: demo.extracted
          ? Object.fromEntries(
              Object.entries(demo.extracted).map(([field, value]) => [
                field,
                {
                  sourceFile: record.file.name,
                  sourceLocator: "Broker slip, Section 1: Risk Details",
                  extractedText: String(value),
                  confidence: 0.97,
                  conflict: false,
                  originalValue: String(value),
                  state: "ai",
                },
              ]),
            )
          : undefined,
      };
    },
    async assignFileType() {
      await wait(isTest ? 1 : 80);
    },
    async deleteFile(_submissionId, fileId) {
      records.delete(fileId);
    },
    async patchSubmission() {
      await wait(isTest ? 1 : 80);
    },
    async submitSubmission() {
      return { status: "intake_exception" };
    },
  };
}

function requestHeaders(): HeadersInit {
  const session = localStorage.getItem(SESSION_STORAGE_KEY);
  return session ? { "X-Atlas-Demo-Session": session } : {};
}

async function assertOk(response: Response): Promise<Response> {
  if (!response.ok) {
    const message = await response.text();
    let apiError: unknown;
    try {
      apiError = (JSON.parse(message) as { error?: unknown }).error;
    } catch {
      apiError = undefined;
    }
    if (typeof apiError === "string") throw new Error(apiError);
    throw new Error(message || `Request failed with status ${response.status}.`);
  }
  return response;
}

export function createRealSubmissionService(): SubmissionService {
  return {
    async getInputVisualisationSource(submissionId, fileId) {
      const response = await assertOk(await fetch(
        `/api/submissions/${encodeURIComponent(submissionId)}/files/${encodeURIComponent(fileId)}/visualisation-source`,
        { credentials: "same-origin", headers: requestHeaders() },
      ));
      if (response.headers.get("Content-Type")?.includes("application/json")) {
        return response.json() as Promise<VisualiserSource>;
      }
      const file = await response.blob();
      if (response.headers.get("X-Atlas-Input-Type") === "exposure_schedule") {
        const geocodes = await assertOk(await fetch(
          `/api/submissions/${encodeURIComponent(submissionId)}/visualisation-geocodes`,
          { credentials: "same-origin", headers: requestHeaders() },
        ));
        return { file, ...await geocodes.json() as { geocodesCsv?: string } };
      }
      return { file };
    },
    async createSubmission() {
      const response = await assertOk(
        await fetch("/api/submissions", {
          method: "POST",
          credentials: "same-origin",
          headers: requestHeaders(),
        }),
      );
      return response.json() as Promise<{
        submissionId: string;
        intakeResult?: IntakeResult;
      }>;
    },
    async listDrafts() {
      const response = await assertOk(
        await fetch("/api/submissions", {
          credentials: "same-origin",
          headers: requestHeaders(),
        }),
      );
      const payload = await response.json() as { drafts: SubmissionDraftSummary[] };
      return payload.drafts;
    },
    async getDraft(submissionId) {
      const response = await assertOk(
        await fetch(`/api/submissions/${submissionId}`, {
          credentials: "same-origin",
          headers: requestHeaders(),
        }),
      );
      return response.json() as Promise<SubmissionDraft>;
    },
    async deleteDraft(submissionId) {
      await assertOk(
        await fetch(`/api/submissions/${submissionId}`, {
          method: "DELETE",
          credentials: "same-origin",
          headers: requestHeaders(),
        }),
      );
    },
    uploadFile(submissionId, file, documentType, onProgress) {
      return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("POST", `/api/submissions/${submissionId}/files`);
        request.withCredentials = true;
        const session = localStorage.getItem(SESSION_STORAGE_KEY);
        if (session) request.setRequestHeader("X-Atlas-Demo-Session", session);
        request.upload.addEventListener("progress", (event) => {
          if (event.lengthComputable) {
            onProgress(Math.round((event.loaded / event.total) * 100));
          }
        });
        request.addEventListener("load", () => {
          if (request.status >= 200 && request.status < 300) {
            resolve(
              JSON.parse(request.responseText) as {
                fileId: string;
                extractedFiles?: ExtractedUploadFile[];
              },
            );
          } else {
            reject(new Error(request.responseText || `Upload failed with status ${request.status}.`));
          }
        });
        request.addEventListener("error", () => reject(new Error("Upload failed.")));
        const body = new FormData();
        body.append("file", file);
        if (documentType) body.append("documentType", documentType);
        request.send(body);
      });
    },
    async classifyFile(submissionId, fileId) {
      const response = await assertOk(
        await fetch(`/api/submissions/${submissionId}/files/${fileId}/classify`, {
          method: "POST",
          credentials: "same-origin",
          headers: requestHeaders(),
        }),
      );
      return response.json() as Promise<{
        documentType: DocumentType;
        confidence: number;
      }>;
    },
    async classifyBundle(submissionId, archiveFileId, fileIds) {
      const response = await assertOk(
        await fetch(
          `/api/submissions/${submissionId}/files/${archiveFileId}/classify-bundle`,
          {
            method: "POST",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              ...requestHeaders(),
            },
            body: JSON.stringify({ fileIds }),
          },
        ),
      );
      return response.json() as Promise<{
        files: Array<{
          fileId: string;
          documentType: DocumentType;
          confidence: number;
        }>;
        missingDocuments: string[];
        intakeResult?: IntakeResult;
      }>;
    },
    async getFileStatus(submissionId, fileId) {
      const response = await assertOk(
        await fetch(`/api/submissions/${submissionId}/files/${fileId}/status`, {
          credentials: "same-origin",
          headers: requestHeaders(),
        }),
      );
      return response.json() as Promise<FileStatusResponse>;
    },
    async assignFileType(submissionId, fileId, documentType) {
      await assertOk(
        await fetch(`/api/submissions/${submissionId}/files/${fileId}`, {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", ...requestHeaders() },
          body: JSON.stringify({ documentType }),
        }),
      );
    },
    async deleteFile(submissionId, fileId) {
      await assertOk(
        await fetch(`/api/submissions/${submissionId}/files/${fileId}`, {
          method: "DELETE",
          credentials: "same-origin",
          headers: requestHeaders(),
        }),
      );
    },
    async patchSubmission(
      submissionId,
      details,
      markSaved = false,
      fieldExtractions,
    ) {
      const response = await assertOk(
        await fetch(`/api/submissions/${submissionId}`, {
          method: "PATCH",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(markSaved ? { "X-Atlas-Save-Draft": "true" } : {}),
            ...requestHeaders(),
          },
          body: JSON.stringify({ treatyDetails: details, fieldExtractions }),
        }),
      );
      if (response.status === 204) return;
      const payload = (await response.json()) as {
        intakeResult?: IntakeResult;
      };
      return payload.intakeResult;
    },
    async confirmTreatyDetails(submissionId, confirmedBy) {
      const response = await assertOk(
        await fetch(
          `/api/submissions/${submissionId}/confirm-treaty-details`,
          {
            method: "POST",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              ...requestHeaders(),
            },
            body: JSON.stringify({ confirmedBy }),
          },
        ),
      );
      return response.json() as Promise<{
        intakeResult: IntakeResult;
        detailsConfirmed: TreatyDetailsConfirmation;
      }>;
    },
    async startUnderwriting(submissionId, intakeResult) {
      const response = await assertOk(
        await fetch(
          `/api/submissions/${submissionId}/start-underwriting`,
          {
            method: "POST",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": `${submissionId}:${intakeResult.version}`,
              ...requestHeaders(),
            },
            body: JSON.stringify({
              intakeResultId: intakeResult.intakeResultId,
              intakeResultVersion: intakeResult.version,
            }),
          },
        ),
      );
      return response.json() as Promise<{
        status: "exposure_reconstruction";
        orchestrationId: string;
        intakeResult: IntakeResult;
      }>;
    },
    async submitSubmission(submissionId) {
      const response = await assertOk(
        await fetch(`/api/submissions/${submissionId}/submit`, {
          method: "POST",
          credentials: "same-origin",
          headers: requestHeaders(),
        }),
      );
      return response.json() as Promise<{
        status: "intake" | "intake_exception";
      }>;
    },
    connectInbox(onChange) {
      return connectSocket("/api/submissions/events", event => {
        if (event && typeof event === "object" && "type" in event &&
          ["submission.received", "submission.updated", "submission.connected"].includes(String(event.type))) onChange();
      });
    },
    connectEvents(submissionId, onEvent) {
      return connectSocket(`/api/submissions/${encodeURIComponent(submissionId)}/events`, value => {
        const event = value as SubmissionActivityEvent | null;
        if (event?.submissionId === submissionId && ["submission.activity", "submission.connected"].includes(event.type)) onEvent(event);
      });
    },
  };
}

function connectSocket(path: string, onEvent: (event: unknown) => void) {
      let stopped = false;
      let retryTimer: number | undefined;
      let socket: WebSocket | undefined;
      const connect = () => {
        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        socket = new WebSocket(
          `${protocol}//${window.location.host}${path}`,
        );
        socket.addEventListener("open", () => {
          socket?.send(
            JSON.stringify({
              type: "authenticate",
              session: localStorage.getItem(SESSION_STORAGE_KEY),
            }),
          );
        });
        socket.addEventListener("message", (message) => {
          let event: unknown;
          try {
            event = JSON.parse(String(message.data));
          } catch {
            console.warn("Atlas received a malformed submission event.");
            return;
          }
          onEvent(event);
        });
        socket.addEventListener("close", () => {
          if (!stopped) retryTimer = window.setTimeout(connect, 1500);
        });
      };
      connect();
      return () => {
        stopped = true;
        window.clearTimeout(retryTimer);
        socket?.close();
      };
}

export const submissionService = createRealSubmissionService();
