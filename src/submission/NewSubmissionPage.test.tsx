import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoUsers } from "../auth";
import { NewSubmissionPage } from "./NewSubmissionPage";
import { createTestSubmissionService } from "./submissionService";
import type { SubmissionService } from "./submissionService";
import type { DocumentType, FileStatusResponse, SubmissionIssueNotification } from "./types";

let id = 0;
Object.defineProperty(globalThis, "crypto", {
  configurable: true,
  value: {
    randomUUID: () => `test-${++id}`,
    subtle: {
      digest: async () => new Uint8Array(32).buffer,
    },
  },
});

if (!File.prototype.arrayBuffer) {
  File.prototype.arrayBuffer = async () => new ArrayBuffer(0);
}

async function waitFor(assertion: () => void, timeout = 2000) {
  const started = Date.now();
  while (true) {
    try {
      assertion();
      return;
    } catch (error) {
      if (Date.now() - started > timeout) throw error;
      await act(async () => {
        await new Promise((resolve) => window.setTimeout(resolve, 10));
      });
    }
  }
}

describe("NewSubmissionPage", () => {
  const containers: HTMLDivElement[] = [];

  afterEach(() => {
    containers.splice(0).forEach((container) => container.remove());
  });

  it("classifies the four demo files, shows final states and auto-fills treaty fields", async () => {
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);
    const onSubmitted = vi.fn();
    const onDraftBrokerQuery = vi.fn();

    await act(async () => {
      root.render(
        <NewSubmissionPage
          currentUser={demoUsers[0]}
          onCancel={vi.fn()}
          onDirtyChange={vi.fn()}
          onDraftBrokerQuery={onDraftBrokerQuery}
          onSubmitted={onSubmitted}
          service={createTestSubmissionService()}
        />,
      );
    });
    await waitFor(() => {
      expect(container.textContent).toContain("Draft · SUB-test-");
    });

    const files = [
      new File(["slip"], "Sample Broker Slip - Property Catastrophe XoL Treaty 2027.docx"),
      new File(["exposure"], "Rheinland Mutual 2027 - Exposure Schedule.xlsx"),
      new File(["loss"], "Rheinland Mutual 2027 - Cat Loss Triangles.xlsx"),
      new File(["models"], "Rheinland Mutual 2027 - Cat Model Outputs.xlsx"),
    ];
    const dropZone = container.querySelector(
      '[aria-label="Upload the whole broker bundle"]',
    );
    expect(dropZone).not.toBeNull();
    const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: { files },
    });

    await act(async () => {
      dropZone!.dispatchEvent(dropEvent);
    });

    await waitFor(() => {
      expect(container.querySelectorAll(".state-ready")).toHaveLength(1);
      expect(container.querySelectorAll(".state-needs_review")).toHaveLength(3);
    });

    const inputs = Array.from(
      container.querySelectorAll<HTMLInputElement>(".treaty-form input"),
    );
    expect(inputs[0].value).toBe("Rheinland Mutual Versicherung AG");
    expect(inputs[1].value).toBe("Meridian Re Brokers Ltd");
    expect(inputs[2].value).toBe("B9999MRB2701234");
    expect(inputs[3].value).toBe("1 Jan 2027");
    expect(inputs[4].value).toBe("1 Dec 2026");
    expect(inputs[5].value).toBe("");
    expect(container.querySelectorAll(".field-provenance-marker")).toHaveLength(6);
    expect(container.textContent).toContain("6 fields auto-filled from");
    expect(container.querySelectorAll(".required-tag")).toHaveLength(0);

    const confirmDetails = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.includes("Confirm treaty details"),
    );
    await act(async () => {
      confirmDetails?.click();
    });
    await waitFor(() => {
      const start = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
        (button) => button.textContent?.includes("Start underwriting"),
      );
      expect(start?.disabled).toBe(false);
    });
    const start = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.includes("Start underwriting"),
    );
    await act(async () => {
      start?.click();
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.textContent).toContain(
      "Continue to Exposure Reconstruction?",
    );
    expect(container.textContent).toContain("Go back and fix");
    expect(container.textContent).toContain(
      "Continue to Exposure Reconstruction",
    );
    const dialogButtons = [...container.querySelectorAll<HTMLButtonElement>(
      ".submission-issues-dialog .modal-actions button",
    )];
    expect(dialogButtons.map(button => button.textContent?.trim())).toEqual([
      "Draft Email", "Go back and fix", "Continue to Exposure Reconstruction",
    ]);
    const activeSubmissionId = container.querySelector(".submission-draft-id")!.textContent!.replace("Draft · ", "");
    await act(async () => dialogButtons[0].click());
    expect(onDraftBrokerQuery).toHaveBeenCalledExactlyOnceWith(activeSubmissionId);
    expect(onSubmitted).not.toHaveBeenCalled();
    expect(container.querySelector(".submission-issues-dialog")).toBeNull();
    expect(container.querySelectorAll(".state-needs_review")).toHaveLength(3);

    await act(async () => start!.click());
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>(".submission-issues-dialog button")]
        .find(button => button.textContent?.trim() === "Go back and fix")!.click();
    });
    expect(container.querySelector(".submission-issues-dialog")).toBeNull();
    expect(onSubmitted).not.toHaveBeenCalled();

    await act(async () => start!.click());
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) =>
          button.textContent?.includes("Continue to Exposure Reconstruction"),
        )
        ?.click();
    });
    await waitFor(() => {
      expect(onSubmitted).toHaveBeenCalledOnce();
    });
    expect(onSubmitted.mock.calls[0][0].details.assignedUnderwriter).toBe("");

    await act(async () => root.unmount());
  });

  it("places documents extracted from a ZIP bundle into separate cards", async () => {
    const documentTypes = {
      slip: "broker_slip",
      exposure: "exposure_schedule",
      loss: "loss_triangles",
      model: "cat_model_outputs",
    } as const;
    const classifyBundle = vi.fn(async (
      _submissionId: string,
      _archiveFileId: string,
      fileIds: string[],
    ) => ({
      files: fileIds.map((fileId) => ({
        fileId,
        documentType: documentTypes[fileId as keyof typeof documentTypes],
        confidence: 0.98,
      })),
      missingDocuments: ["Underwriting guidelines statement"],
    }));
    const service: SubmissionService = {
      async createSubmission() {
        return { submissionId: "SUB-20261105-ZIPTEST1" };
      },
      async listDrafts() {
        return [];
      },
      async getDraft() {
        throw new Error("Not used by this test.");
      },
      async deleteDraft() {},
      async uploadFile(_submissionId, _file, _documentType, onProgress) {
        onProgress(100);
        return {
          fileId: "archive",
          extractedFiles: Object.keys(documentTypes).map((fileId) => ({
            fileId,
            fileName: `${fileId}.xlsx`,
            size: 1024,
            contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            sha256: fileId.padEnd(64, "0"),
          })),
        };
      },
      async classifyFile(_submissionId, fileId) {
        return {
          documentType: documentTypes[fileId as keyof typeof documentTypes],
          confidence: 0.98,
        };
      },
      classifyBundle,
      async getFileStatus(_submissionId, fileId) {
        return {
          state: fileId === "slip" ? "ready" : "needs_review",
          facts: [`${fileId} extracted`],
          issues:
            fileId === "slip"
              ? []
              : fileId === "exposure"
                ? [
                    {
                      severity: "info",
                      message: "Regional split supplied",
                    },
                    {
                      severity: "critical",
                      message: "Bavaria TIV increased 14.3%",
                    },
                    {
                      severity: "warning",
                      message: "Flood-zone data is missing",
                    },
                  ]
                : [{ severity: "warning", message: `${fileId} requires review` }],
          extracted:
            fileId === "slip"
              ? {
                  cedent: "Rheinland Mutual Versicherung AG",
                  inceptionDate: "2027-01-01",
                }
              : undefined,
        };
      },
      async assignFileType() {},
      async deleteFile() {},
      async patchSubmission() {},
      async submitSubmission() {
        return { status: "intake_exception" };
      },
    };
    const container = document.createElement("div");
    const onIssuesChange = vi.fn();
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <NewSubmissionPage
          currentUser={demoUsers[0]}
          onCancel={vi.fn()}
          onDirtyChange={vi.fn()}
          onIssuesChange={onIssuesChange}
          onSubmitted={vi.fn()}
          service={service}
        />,
      );
    });
    const dropZone = container.querySelector(
      '[aria-label="Upload the whole broker bundle"]',
    );
    const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: {
        files: [
          new File(["bundle"], "Rheinland Mutual 2027.zip", {
            type: "application/zip",
          }),
        ],
      },
    });
    await act(async () => {
      dropZone!.dispatchEvent(dropEvent);
    });
    await waitFor(() => {
      expect(container.querySelectorAll(".state-ready")).toHaveLength(1);
      expect(container.querySelectorAll(".state-needs_review")).toHaveLength(3);
      expect(container.textContent).toContain("slip.xlsx");
      expect(container.textContent).toContain("exposure.xlsx");
      expect(container.textContent).toContain("loss.xlsx");
      expect(container.textContent).toContain("model.xlsx");
      expect(container.textContent).toContain("Underwriting guidelines statement");
    });
    expect(classifyBundle).toHaveBeenCalledOnce();
    expect(classifyBundle).toHaveBeenCalledWith(
      "SUB-20261105-ZIPTEST1",
      "archive",
      ["slip", "exposure", "loss", "model"],
    );
    const issuesButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("View all 3 issues"),
    );
    expect(issuesButton).toBeDefined();
    expect(container.textContent!.indexOf("Bavaria TIV increased 14.3%")).toBeLessThan(
      container.textContent!.indexOf("Flood-zone data is missing"),
    );
    expect(container.textContent).not.toContain("Regional split supplied");
    const notifications: SubmissionIssueNotification[] =
      onIssuesChange.mock.calls.at(-1)?.[0] ?? [];
    expect(notifications).toHaveLength(4);
    expect(notifications.every((issue) => issue.severity !== "info")).toBe(true);
    expect(notifications.map((issue) => issue.documentType)).toEqual([
      "exposure_schedule",
      "exposure_schedule",
      "loss_triangles",
      "cat_model_outputs",
    ]);
    await act(async () => issuesButton!.click());
    expect(container.textContent).toContain("Regional split supplied");
    await act(async () => root.unmount());
  });

  it("shows live submission activity and disconnects on unmount", async () => {
    let emitEvent: Parameters<NonNullable<SubmissionService["connectEvents"]>>[1] =
      () => undefined;
    const disconnect = vi.fn();
    const service: SubmissionService = {
      ...createTestSubmissionService(),
      connectEvents(_submissionId, onEvent) {
        emitEvent = onEvent;
        return disconnect;
      },
    };
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <NewSubmissionPage
          currentUser={demoUsers[0]}
          onCancel={vi.fn()}
          onDirtyChange={vi.fn()}
          onSubmitted={vi.fn()}
          service={service}
        />,
      );
    });
    await waitFor(() => {
      expect(container.textContent).toContain("Draft · SUB-test-");
    });
    await act(async () => {
      emitEvent({
        id: "connected-1",
        type: "submission.connected",
        submissionId: "SUB-test",
        timestamp: new Date().toISOString(),
      });
      emitEvent({
        id: "activity-1",
        type: "submission.activity",
        submissionId: "SUB-test",
        timestamp: new Date().toISOString(),
        stage: "extracting_archive",
        status: "active",
        message: "Extracting ZIP bundle...",
      });
      emitEvent({
        id: "activity-2",
        type: "submission.activity",
        submissionId: "SUB-test",
        timestamp: new Date().toISOString(),
        stage: "parsing_documents",
        status: "active",
        message: "Validating and indexing extracted documents",
      });
      emitEvent({
        id: "activity-3",
        type: "submission.activity",
        submissionId: "SUB-test",
        timestamp: new Date(2026, 10, 9, 22, 10).toISOString(),
        stage: "extracting_contents",
        status: "active",
        fileId: "slip-file",
        fileName: "Sample Broker Slip.docx",
        message: "Extracting contents from Sample Broker Slip.docx with Document Intelligence",
      });
    });
    expect(container.textContent).toContain("Submission processing");
    expect(container.textContent).toContain("Processing 1 document…");
    expect(container.textContent).toContain("Sample Broker Slip.docx");
    expect(container.textContent).toContain(
      "Understanding document",
    );
    expect(container.textContent).not.toContain("Understanding Document");
    expect(
      container.querySelector(".activity-document-toggle time")?.textContent,
    ).toBe("10.10 PM");
    expect(container.textContent).not.toContain("Extracting ZIP bundle...");
    expect(
      container.querySelector('[aria-label="Upload the whole broker bundle"]'),
    ).toBeNull();
    expect(container.querySelector(".activity-document")).not.toBeNull();
    expect(container.querySelector(".activity-step-list")).not.toBeNull();
    expect(container.textContent).not.toContain(
      "Prepared for document extraction",
    );

    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.includes("Technical details"))
        ?.click();
    });
    expect(container.textContent).toContain("Extracting ZIP bundle...");
    container.querySelectorAll(".activity-technical-details time").forEach((time) => {
      expect(time.textContent).toMatch(/^\d{1,2}\.\d{2} (AM|PM)$/);
    });

    await act(async () => {
      emitEvent({
        id: "activity-4",
        type: "submission.activity",
        submissionId: "SUB-test",
        timestamp: new Date().toISOString(),
        stage: "classified",
        status: "complete",
        fileId: "slip-file",
        fileName: "Sample Broker Slip.docx",
        documentType: "broker_slip",
        confidence: 0.98,
        message: "Classified Sample Broker Slip.docx as broker_slip",
      });
    });
    await waitFor(() => {
      expect(
        container.querySelector('[aria-label="Expand submission processing"]'),
      ).not.toBeNull();
    });
    expect(container.querySelector(".activity-content")).toBeNull();
    expect(container.textContent).toContain("1 document processed");
    expect(container.textContent).toMatch(
      /\d{1,2}-[A-Z][a-z]{2}-\d{4} \d{1,2}\.\d{2}(AM|PM)/,
    );

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(
          '[aria-label="Expand submission processing"]',
        )!
        .click();
    });
    expect(container.querySelector(".activity-content")).not.toBeNull();
    expect(
      container.querySelector('[aria-label="Collapse submission processing"]'),
    ).not.toBeNull();

    await act(async () => root.unmount());
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("offers manual assignment only after a low-confidence AI result", async () => {
    let resolveClassification:
      | ((value: { documentType: "unassigned"; confidence: number }) => void)
      | undefined;
    const assignFileType = vi.fn(async () => undefined);
    const service: SubmissionService = {
      ...createTestSubmissionService(),
      classifyFile() {
        return new Promise((resolve) => {
          resolveClassification = resolve;
        });
      },
      assignFileType,
    };
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <NewSubmissionPage
          currentUser={demoUsers[0]}
          onCancel={vi.fn()}
          onDirtyChange={vi.fn()}
          onSubmitted={vi.fn()}
          service={service}
        />,
      );
    });
    const dropZone = container.querySelector(
      '[aria-label="Upload the whole broker bundle"]',
    );
    const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: { files: [new File(["unknown"], "Unclear submission.pdf")] },
    });
    await act(async () => {
      dropZone!.dispatchEvent(dropEvent);
    });
    await waitFor(() => {
      expect(resolveClassification).toBeTypeOf("function");
    });
    expect(container.querySelector(".unassigned-tray")).toBeNull();

    await act(async () => {
      resolveClassification!({
        documentType: "unassigned",
        confidence: 0.55,
      });
    });
    await waitFor(() => {
      expect(container.querySelector(".unassigned-tray")).not.toBeNull();
    });
    const assignment = container.querySelector<HTMLSelectElement>(
      '[aria-label="Assign Unclear submission.pdf"]',
    );
    await act(async () => {
      assignment!.value = "broker_slip";
      assignment!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await waitFor(() => {
      expect(assignFileType).toHaveBeenCalledWith(
        expect.stringContaining("SUB-test-"),
        expect.any(String),
        "broker_slip",
      );
    });

    await act(async () => root.unmount());
  });

  it("reopens a saved draft and saves it before closing", async () => {
    const patchSubmission = vi.fn(async () => undefined);
    const onSaved = vi.fn();
    const baseService = createTestSubmissionService();
    const service: SubmissionService = {
      ...baseService,
      async getDraft(submissionId) {
        return {
          submissionId,
          status: "draft",
          treatyDetails: {
            cedent: "Saved Mutual",
            broker: "Saved Broker",
            lineOfBusiness: "Property Cat",
            inceptionDate: "2027-01-01",
          },
          fileCount: 1,
          createdAt: "2026-11-05T10:00:00.000Z",
          updatedAt: "2026-11-05T11:00:00.000Z",
          files: [
            {
              fileId: "saved-slip",
              fileName: "Saved Broker Slip.pdf",
              size: 2048,
              contentType: "application/pdf",
              sha256: "saved-hash",
              documentType: "broker_slip",
              state: "ready",
              confidence: 0.99,
              facts: ["Saved fact"],
              issues: [],
            },
          ],
        };
      },
      patchSubmission,
    };
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <NewSubmissionPage
          currentUser={demoUsers[0]}
          submissionId="SUB-20261105-SAVED001"
          onCancel={vi.fn()}
          onSaved={onSaved}
          onDirtyChange={vi.fn()}
          onSubmitted={vi.fn()}
          service={service}
        />,
      );
    });

    await waitFor(() => {
      expect(container.textContent).toContain("Edit submission");
      expect(container.textContent).toContain("Saved Broker Slip.pdf");
      expect(container.querySelector<HTMLInputElement>('input[value="Saved Mutual"]')).not.toBeNull();
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Save and close"))!
        .click();
    });
    await waitFor(() => {
      expect(patchSubmission).toHaveBeenCalledWith(
        "SUB-20261105-SAVED001",
        expect.objectContaining({ cedent: "Saved Mutual" }),
        true,
        {},
      );
      expect(onSaved).toHaveBeenCalledOnce();
    });

    await act(async () => root.unmount());
  });

  it("persists displayed treaty fields before confirming rather than racing the autosave timer", async () => {
    const submissionId = "SUB-CONFIRM";
    const intakeResult = {
      schemaName: "intake-result" as const, schemaVersion: "1.0.0" as const,
      intakeResultId: "INTAKE-CONFIRM", submissionId, version: 1,
      status: "INTAKE_COMPLETE" as const, statusReasons: [],
      createdAt: "2026-11-09T20:00:00Z", treatyDetailsConfirmed: false,
      overallConfidence: 1, sha256: "a".repeat(64),
    };
    const details = {
      cedent: "Saved Mutual", broker: "Saved Broker", umr: "B9999SAVED001",
      lineOfBusiness: "Property Cat" as const, inceptionDate: "2027-01-01",
      quoteDeadline: "2026-12-01", assignedUnderwriter: "Maya Chen",
    };
    const patchSubmission = vi.fn(async () => undefined);
    const confirmTreatyDetails = vi.fn(async () => {
      expect(patchSubmission).toHaveBeenCalledWith(submissionId, details, false, {});
      return {
        intakeResult: { ...intakeResult, treatyDetailsConfirmed: true },
        detailsConfirmed: {
          by: "Maya Chen", at: "2026-11-09T20:00:01Z",
          fieldsAiFilled: [], fieldsEdited: [],
        },
      };
    });

    const service: SubmissionService = {
      ...createTestSubmissionService(), patchSubmission, confirmTreatyDetails,
      async getDraft() {
        return {
          submissionId, status: "draft", treatyDetails: details, fileCount: 0,
          createdAt: "2026-11-09T20:00:00Z", updatedAt: "2026-11-09T20:00:00Z",
          files: [], intakeResult,
        };
      },
    };
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<NewSubmissionPage currentUser={demoUsers[0]}
        submissionId={submissionId} onCancel={vi.fn()} onDirtyChange={vi.fn()}
        onSubmitted={vi.fn()} service={service} />);
    });
    await waitFor(() => {
      expect(container.querySelector<HTMLInputElement>("#treaty-umr")?.value).toBe(details.umr);
    });
    expect(patchSubmission).not.toHaveBeenCalled();
    const confirm = [...container.querySelectorAll("button")]
      .find(button => button.textContent === "Confirm details");
    expect(confirm?.disabled).toBe(false);
    await act(async () => { confirm!.click(); });
    await waitFor(() => { expect(confirmTreatyDetails).toHaveBeenCalledOnce(); });
    expect(patchSubmission).toHaveBeenCalledOnce();
    await act(async () => root.unmount());
  });

  it("keeps an accepted five-document ZIP pending until late canonical results arrive", async () => {
    const roles: Record<string, DocumentType> = {
      slip: "broker_slip", exposure: "exposure_schedule", loss: "loss_triangles",
      model: "cat_model_outputs", survey: "supporting",
    };
    const pending = new Map<string, (value: FileStatusResponse) => void>();
    const getFileStatus = vi.fn((_submissionId: string, fileId: string) =>
      new Promise<FileStatusResponse>(resolve => pending.set(fileId, resolve)));
    const service: SubmissionService = {
      ...createTestSubmissionService(),
      async uploadFile(_submissionId, _file, _type, onProgress) {
        onProgress(100);
        return { fileId: "archive", extractedFiles: Object.keys(roles).map(fileId => ({
          fileId, fileName: `${fileId}.docx`, size: 1024, contentType: "application/docx", sha256: "a".repeat(64),
        })) };
      },
      async classifyBundle(_submissionId, _archiveId, fileIds) { return { status: "processing", fileIds }; },
      getFileStatus,
    };
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<NewSubmissionPage currentUser={demoUsers[0]} onCancel={vi.fn()}
      onDirtyChange={vi.fn()} onSubmitted={vi.fn()} service={service} />));
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { files: [new File(["zip"], "five.zip", { type: "application/zip" })] } });
    await act(async () => container.querySelector('[aria-label="Upload the whole broker bundle"]')!.dispatchEvent(event));
    await waitFor(() => expect(pending.size).toBe(5));
    expect(container.querySelector(".state-failed")).toBeNull();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 181_000);
      await act(async () => {
        for (const [fileId, resolve] of pending) resolve({
          state: "needs_review", documentType: roles[fileId], confidence: 0.98, facts: ["Extracted"], issues: [],
          intakeResult: {
            schemaName: "intake-result", schemaVersion: "1.0.0", intakeResultId: "INTAKE-LATE-v1",
            submissionId: "SUB-LATE", version: 1, status: "INTAKE_COMPLETE", statusReasons: [],
            createdAt: new Date().toISOString(), treatyDetailsConfirmed: false, overallConfidence: 0.98, sha256: "a".repeat(64),
          },
          missingDocuments: [],
        });
      });
      await waitFor(() => {
        expect(container.textContent).toContain("4 of 4 documents ready");
        expect(container.textContent).toContain("Intake complete");
      });
      expect(container.querySelector(".state-failed")).toBeNull();
    } finally {
      vi.useRealTimers();
      await act(async () => root.unmount());
    }
  });

  it("resumes saved pending files by polling without classifying the batch again", async () => {
    const classifyFile = vi.fn(async () => ({ documentType: "broker_slip" as const, confidence: 0.98 }));
    const getFileStatus = vi.fn(async () => ({
      state: "ready" as const, documentType: "broker_slip" as const, confidence: 0.98, facts: ["Extracted"], issues: [],
    }));
    const service: SubmissionService = {
      ...createTestSubmissionService(), classifyFile, getFileStatus,
      async getDraft(submissionId) {
        return { submissionId, status: "draft", treatyDetails: {}, fileCount: 1,
          createdAt: "2026-11-13T20:00:00Z", updatedAt: "2026-11-13T20:00:00Z",
          files: [{ fileId: "pending", fileName: "Broker Slip.docx", size: 1024, contentType: "application/docx",
            sha256: "a".repeat(64), documentType: "unassigned", state: "processing", facts: [], issues: [] }] };
      },
    };
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<NewSubmissionPage currentUser={demoUsers[0]} submissionId="SUB-PENDING"
      onCancel={vi.fn()} onDirtyChange={vi.fn()} onSubmitted={vi.fn()} service={service} />));
    await waitFor(() => expect(container.querySelector(".state-ready")).not.toBeNull());
    expect(getFileStatus).toHaveBeenCalledOnce();
    expect(classifyFile).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });

  it("hydrates an emailed supporting survey as an extra document, not a checklist error", async () => {
    const service: SubmissionService = {
      ...createTestSubmissionService(),
      async getDraft(submissionId) {
        return {
          submissionId, status: "draft", source: "email", treatyDetails: { umr: "B9999MRB2701401" },
          fileCount: 1, createdAt: "2026-12-07T13:05:00Z", updatedAt: "2026-12-07T13:05:00Z",
          files: [{ fileId: "survey", fileName: "NMA-007 Risk Survey Report - Feed Mill Emmerich.docx",
            size: 1024, contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            sha256: "a".repeat(64), documentType: "supporting", state: "ready", facts: ["Supporting evidence"], issues: [] }],
        };
      },
    };
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<NewSubmissionPage currentUser={demoUsers[0]} submissionId="SUB-EMAIL"
      onCancel={vi.fn()} onDirtyChange={vi.fn()} onSubmitted={vi.fn()} service={service} />));
    await waitFor(() => expect(container.querySelector(".supporting-card")).not.toBeNull());
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Expand supporting documents"]')!.click());
    const supporting = container.querySelector(".supporting-card")!;
    expect(supporting.textContent).toContain("NMA-007 Risk Survey Report - Feed Mill Emmerich.docx");
    expect(supporting.querySelector(".state-ready")).not.toBeNull();
    expect(supporting.querySelector(".state-failed, .supporting-missing-notice")).toBeNull();
    await act(async () => root.unmount());
  });

  it("starts underwriting from a reopened confirmed draft without rewriting it", async () => {
    const intakeResult = {
      schemaName: "intake-result" as const,
      schemaVersion: "1.0.0" as const,
      intakeResultId: "INTAKE-SAVED001-v5",
      submissionId: "SUB-20261105-SAVED001",
      version: 5,
      status: "INTAKE_COMPLETE" as const,
      statusReasons: [],
      createdAt: "2026-11-08T20:25:00.000Z",
      treatyDetailsConfirmed: true,
      overallConfidence: 0.96,
      sha256: "saved-intake-hash",
    };
    const patchSubmission = vi.fn(async () => undefined);
    const startUnderwriting = vi.fn(async () => ({
      status: "exposure_reconstruction" as const,
      orchestrationId: "ORCH-SAVED001",
      intakeResult,
    }));
    const onSubmitted = vi.fn();
    const baseService = createTestSubmissionService();
    const service: SubmissionService = {
      ...baseService,
      async getDraft(submissionId) {
        return {
          submissionId,
          status: "draft",
          treatyDetails: {
            cedent: "Saved Mutual",
            broker: "Saved Broker",
            umr: "B9999SAVED001",
            lineOfBusiness: "Property Cat",
            inceptionDate: "2027-01-01",
            quoteDeadline: "2026-12-01",
            assignedUnderwriter: "Maya Chen",
          },
          fileCount: 4,
          submissionBrief: { status: "briefReady", submissionId, currency: "GBP",
            totals: { limit: 87_000_000, depositPremium: 3_400_000 } },
          createdAt: "2026-11-05T10:00:00.000Z",
          updatedAt: "2026-11-08T20:25:00.000Z",
          files: [
            ["saved-slip", "Saved Broker Slip.pdf", "broker_slip"],
            ["saved-exposure", "Saved Exposure.xlsx", "exposure_schedule"],
            ["saved-losses", "Saved Loss Triangles.xlsx", "loss_triangles"],
            ["saved-model", "Saved Cat Model.xlsx", "cat_model_outputs"],
          ].map(([fileId, fileName, documentType]) => ({
            fileId,
            fileName,
            size: 2048,
            contentType: "application/octet-stream",
            sha256: `${fileId}-hash`,
            documentType: documentType as
              | "broker_slip"
              | "exposure_schedule"
              | "loss_triangles"
              | "cat_model_outputs",
            state: "ready" as const,
            confidence: 0.99,
            facts: ["Saved fact"],
            issues: [],
          })),
          treatyDetailsConfirmed: true,
          detailsConfirmed: {
            by: "Maya Chen",
            at: "2026-11-08T20:25:00.000Z",
            fieldsAiFilled: ["cedent", "broker", "umr"],
            fieldsEdited: [],
          },
          intakeResult,
        };
      },
      patchSubmission,
      startUnderwriting,
    };
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <NewSubmissionPage
          currentUser={demoUsers[0]}
          submissionId="SUB-20261105-SAVED001"
          onCancel={vi.fn()}
          onDirtyChange={vi.fn()}
          onSubmitted={onSubmitted}
          service={service}
        />,
      );
    });

    let startButton: HTMLButtonElement | undefined;
    await waitFor(() => {
      startButton = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.includes("Start underwriting"));
      expect(startButton?.disabled).toBe(false);
    });
    expect(patchSubmission).not.toHaveBeenCalled();

    await act(async () => {
      startButton?.click();
    });
    await waitFor(() => {
      expect(startUnderwriting).toHaveBeenCalledWith(
        "SUB-20261105-SAVED001",
        intakeResult,
      );
      expect(onSubmitted).toHaveBeenCalledOnce();
    });
    expect(onSubmitted.mock.lastCall?.[0].draft).toMatchObject({
      submissionBrief: { currency: "GBP", totals: { limit: 87_000_000, depositPremium: 3_400_000 } },
      intakeResult: { overallConfidence: .96 },
      files: expect.arrayContaining([expect.objectContaining({ fileName: "Saved Broker Slip.pdf" })]),
    });

    await act(async () => root.unmount());
  });

  it.each(["READY_FOR_EXPOSURE_RECONSTRUCTION", "INTAKE_COMPLETE"] as const)(
    "enables saved-intake step navigation only after handoff (%s)",
    async status => {
      const base = createTestSubmissionService();
      const patchSubmission = vi.fn(async () => undefined);
      const onStepSelect = vi.fn();
      const service: SubmissionService = {
        ...base,
        patchSubmission,
        async getDraft(submissionId) {
          return {
            ...await base.getDraft(submissionId),
            intakeResult: {
              schemaName: "intake-result", schemaVersion: "1.0.0",
              intakeResultId: "INTAKE-NAVIGATION", submissionId, version: 1,
              status, statusReasons: [], createdAt: "2026-11-11T09:00:00Z",
              treatyDetailsConfirmed: true, overallConfidence: 1, sha256: "a".repeat(64),
            },
          };
        },
      };
      const container = document.createElement("div");
      containers.push(container);
      document.body.append(container);
      const root = createRoot(container);
      await act(async () => root.render(<NewSubmissionPage currentUser={demoUsers[0]}
        submissionId="SUB-NAVIGATION" onCancel={vi.fn()} onDirtyChange={vi.fn()}
        onSubmitted={vi.fn()} onStepSelect={onStepSelect} service={service} />));
      const buttons = [...container.querySelectorAll<HTMLButtonElement>(".underwriting-wizard button")];
      expect(buttons).toHaveLength(5);
      expect(buttons.every(button => button.disabled)).toBe(status !== "READY_FOR_EXPOSURE_RECONSTRUCTION");
      await act(async () => buttons[2].click());
      if (status === "READY_FOR_EXPOSURE_RECONSTRUCTION") {
        expect(onStepSelect).toHaveBeenCalledWith("pricing");
      } else {
        expect(onStepSelect).not.toHaveBeenCalled();
      }
      expect(patchSubmission).not.toHaveBeenCalled();
      await act(async () => root.unmount());
    },
  );

  it("does not overwrite a manually filled field when AI extraction finishes later", async () => {
    let finishExtraction:
      | ((status: Awaited<ReturnType<SubmissionService["getFileStatus"]>>) => void)
      | undefined;
    const extraction = new Promise<
      Awaited<ReturnType<SubmissionService["getFileStatus"]>>
    >((resolve) => {
      finishExtraction = resolve;
    });
    const service: SubmissionService = {
      ...createTestSubmissionService(),
      getFileStatus: vi.fn(() => extraction),
    };
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <NewSubmissionPage
          currentUser={demoUsers[0]}
          onCancel={vi.fn()}
          onDirtyChange={vi.fn()}
          onSubmitted={vi.fn()}
          service={service}
        />,
      );
    });
    await waitFor(() => {
      expect(container.textContent).toContain("Draft · SUB-test-");
    });

    const dropZone = container.querySelector(
      '[aria-label="Upload the whole broker bundle"]',
    )!;
    const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: {
        files: [
          new File(
            ["slip"],
            "Sample Broker Slip - Property Catastrophe XoL Treaty 2027.docx",
          ),
        ],
      },
    });
    await act(async () => {
      dropZone.dispatchEvent(dropEvent);
    });

    const cedentInput =
      container.querySelector<HTMLInputElement>("#treaty-cedent")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(cedentInput, "Manual Mutual");
      cedentInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      finishExtraction?.({
        state: "ready",
        facts: [],
        issues: [],
        extracted: { cedent: "AI Mutual" },
        fieldExtractions: {
          cedent: {
            sourceFile: "Sample Broker Slip.docx",
            sourceLocator: "Section 1: Risk Details",
            extractedText: "AI Mutual",
            confidence: 0.99,
            conflict: false,
            originalValue: "AI Mutual",
            state: "ai",
          },
        },
      });
      await extraction;
    });

    await waitFor(() => {
      expect(
        container.querySelector<HTMLInputElement>("#treaty-cedent")?.value,
      ).toBe("Manual Mutual");
    });
    expect(
      container.querySelector('[aria-label="Cedent AI extraction details"]'),
    ).toBeNull();

    await act(async () => root.unmount());
  });
});
