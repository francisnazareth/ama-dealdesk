import { describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSubmissionId,
  assertDraftAccess,
  assertManualAssignmentAllowed,
  assertNoBlockedWorkflow,
  deleteBlobsByPrefix,
  deleteSubmissionArtifacts,
  ensureDraftIntakeResult,
  extractZipToTemp,
  loadTermsDraft,
  normalizeDocumentType,
  resumePendingPricingResult,
  persistTermsDraft,
  publishSubmissionEvent,
  safeFileName,
  assertSubmissionDeletionAllowed,
  statusFromAnalysis,
  subscribeToSubmissionEvents,
  validateSerializedSession,
  validateArchiveEntryName,
  toSavedFile,
} from "./submission-api.mjs";
import { WorkflowReferenceError } from "./cosmos-workflow.mjs";

function jsonBlobContainer(initial: Record<string, unknown>) {
  const blobs = new Map(Object.entries(initial));
  const missing = () => Object.assign(new Error("Blob not found"), { statusCode: 404 });
  return {
    blobs,
    container: {
      getBlobClient(name: string) {
        return {
          async download() {
            if (!blobs.has(name)) throw missing();
            return {
              readableStreamBody: Readable.from([
                JSON.stringify(blobs.get(name)),
              ]),
            };
          },
        };
      },
      getBlockBlobClient(name: string) {
        return {
          async upload(body: string, _length: number, options?: {
            conditions?: { ifNoneMatch?: string };
          }) {
            if (options?.conditions?.ifNoneMatch === "*" && blobs.has(name)) {
              throw Object.assign(new Error("Blob already exists"), {
                statusCode: 409,
              });
            }
            blobs.set(name, JSON.parse(body));
          },
        };
      },
      async *listBlobsFlat({ prefix }: { prefix: string }) {
        for (const name of blobs.keys()) {
          if (name.startsWith(prefix)) yield { name };
        }
      },
    },
  };
}

describe("submission API helpers", () => {
  it("returns the worker's newly persisted blocked pricing result instead of trapping Step 3", async () => {
    const request = {
      id: "pricing-request", requestId: "pricing-request", docType: "TechnicalPricingRequest",
      submissionId: "SUB-1", treatyId: "TR-1",
    };
    const blocked = {
      id: "pricing-result", resultId: "pricing-result", docType: "TechnicalPricingResult",
      submissionId: "SUB-1", treatyId: "TR-1", resultVersion: 1,
      status: "BLOCKED_PRECONDITION",
    };
    const { container, blobs } = jsonBlobContainer({
      "technical-pricing/TR-1/pricing-request.json": request,
    });
    const publish = vi.fn(async () => {
      blobs.set("technical-pricing/TR-1/pricing-result.json", blocked);
      throw new WorkflowReferenceError("BI adjustment needs review.");
    });
    await expect(resumePendingPricingResult(container, "SUB-1", publish)).resolves.toEqual(blocked);
    expect(publish).toHaveBeenCalledOnce();
    blobs.delete("technical-pricing/TR-1/pricing-result.json");
    await expect(resumePendingPricingResult(container, "SUB-1", async () => {
      throw new WorkflowReferenceError("Missing prior data.");
    })).rejects.toThrow("Missing prior data.");
    await expect(resumePendingPricingResult(container, "SUB-1", async () => {
      throw new Error("Dispatch connection failed.");
    })).rejects.toThrow("Dispatch connection failed.");
  });

  it("surfaces the worker's terminal reason instead of requeueing blocked stages", async () => {
    const { container } = jsonBlobContainer({
      "orchestration/SUB-1/pricing-1.json": {
        state: "blocked", reason: "Unsupported AGRAVIS history schema.",
      },
    });
    await expect(
      assertNoBlockedWorkflow(container, "SUB-1", "pricing-1"),
    ).rejects.toThrow("Unsupported AGRAVIS history schema.");
    await expect(assertNoBlockedWorkflow(container, "SUB-1")).rejects.toThrow(
      "Unsupported AGRAVIS history schema.",
    );
    await expect(
      assertNoBlockedWorkflow(container, "SUB-2"),
    ).resolves.toBeUndefined();
    await expect(
      assertNoBlockedWorkflow(container, "SUB-1", "not-started"),
    ).resolves.toBeUndefined();
  });

  it("recovers the latest terms draft when a submission pointer is stale", async () => {
    const requestId = "terms-request-SUB-20261109-TEST0001";
    const initial = {
      id: "td-SUB-20261109-TEST0001-v1",
      docType: "TermsDraft",
      treatyId: "TR-2027-RMV-001",
      requestId,
      draftVersion: "0.1",
    };
    const latest = {
      ...initial,
      id: "td-SUB-20261109-TEST0001-v0-2",
      draftVersion: "0.2",
    };
    const { container } = jsonBlobContainer({
      "terms-drafting/SUB-20261109-TEST0001/latest.json": {
        blobName: "terms-drafting/TR-2027-RMV-001/drafts/0-1-initial.json",
      },
      "terms-drafting/TR-2027-RMV-001/drafts/0-1-initial.json": initial,
      "terms-drafting/TR-2027-RMV-001/drafts/0-2-latest.json": latest,
    });

    await expect(
      loadTermsDraft("SUB-20261109-TEST0001", container),
    ).resolves.toMatchObject({
      id: latest.id,
      draftVersion: "0.2",
    });
  });

  it("advances the submission pointer when persisting a terms draft", async () => {
    const directory = await mkdtemp(join(tmpdir(), "atlas-terms-pointer-"));
    vi.stubEnv("DATA_PROVIDER", "json");
    vi.stubEnv("STORAGE_BLOB_ENDPOINT", "");
    vi.stubEnv("DATA_RUNS_DIR", directory);
    const requestId = "terms-request-SUB-20261109-TEST0001";
    const draft = {
      id: "td-SUB-20261109-TEST0001-v0-2",
      docType: "TermsDraft",
      treatyId: "TR-2027-RMV-001",
      requestId,
      draftVersion: "0.2",
      clauses: [],
      auditEvents: [],
      provenance: { timestamps: { completedAt: "2026-11-18T04:30:00Z" } },
    };
    const { blobs, container } = jsonBlobContainer({
      [`terms-drafting/TR-2027-RMV-001/${requestId}.json`]: {
        id: requestId,
        requestId,
        docType: "TermsDraftingRequest",
        treatyId: "TR-2027-RMV-001",
        submissionId: "SUB-20261109-TEST0001",
      },
    });

    try {
      await persistTermsDraft(draft, container);

      expect(
        blobs.get("terms-drafting/SUB-20261109-TEST0001/latest.json"),
      ).toMatchObject({
        draftId: draft.id,
        draftVersion: "0.2",
      });
      expect(blobs.get(`terms-drafting/${requestId}/latest.json`)).toMatchObject({
        draftId: draft.id, draftVersion: "0.2",
      });
      await expect(loadTermsDraft(requestId, container)).resolves.toEqual(draft);
    } finally {
      vi.unstubAllEnvs();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("does not discard a saved approval through a stale worker request pointer", async () => {
    const requestId = "terms-request-SUB-NMA";
    const initial = {
      id: "td-initial", docType: "TermsDraft", treatyId: "TR-NMA",
      requestId, draftVersion: "0.1", status: "AWAITING_UNDERWRITER_APPROVAL", approvals: [],
    };
    const approved = {
      ...initial, id: "td-approved", draftVersion: "0.2", status: "READY_FOR_RELEASE",
      approvals: [{ kind: "ESCALATION", escalationKey: "non_standard_clause::CL-EXC-021:" }],
    };
    const { container } = jsonBlobContainer({
      "terms-drafting/SUB-NMA/latest.json": { blobName: "terms-drafting/TR-NMA/drafts/approved.json" },
      [`terms-drafting/${requestId}/latest.json`]: { blobName: "terms-drafting/TR-NMA/drafts/initial.json" },
      "terms-drafting/TR-NMA/drafts/initial.json": initial,
      "terms-drafting/TR-NMA/drafts/approved.json": approved,
    });
    await expect(loadTermsDraft("SUB-NMA", container)).resolves.toEqual(approved);
  });

  it("creates storage-safe, human-readable submission IDs", () => {
    expect(createSubmissionId()).toMatch(/^SUB-\d{8}-[A-F0-9]{8}$/);
  });

  it("normalizes source file names and rejects an empty result", () => {
    expect(safeFileName("../Broker: Slip?.docx")).toBe("Broker- Slip-.docx");
    expect(() => safeFileName("...")).toThrow("file name is invalid");
  });

  it("maps intake agent document types to UI card types", () => {
    expect(normalizeDocumentType("slip")).toBe("broker_slip");
    expect(normalizeDocumentType("loss_run")).toBe("loss_triangles");
    expect(normalizeDocumentType("other")).toBe("unassigned");
    for (const kind of ["risk_survey", "risk_survey_report", "site_geocodes", "hail_resistance", "loss_confirmation"]) {
      expect(normalizeDocumentType(kind)).toBe("supporting");
    }
  });

  it("authenticates and publishes submission-scoped WebSocket events", () => {
    expect(
      validateSerializedSession(
        JSON.stringify({ userId: "usr-underwriter", email: "maya.chen@alpenkreuz.ch" }),
      ),
    ).toEqual({
      userId: "usr-underwriter",
      email: "maya.chen@alpenkreuz.ch",
    });

    expect(validateSerializedSession("{}")).toBeNull();
    expect(validateSerializedSession(JSON.stringify({
      userId: "usr-underwriter", email: "maya.chen@atlas.ch",
    }))).toBeNull();

    const send = vi.fn();
    const unsubscribe = subscribeToSubmissionEvents("SUB-20261105-TEST0001", {
      readyState: 1,
      send,
    });
    publishSubmissionEvent("SUB-20261105-TEST0001", {
      stage: "analysing",
      status: "active",
      message: "Analysing with Azure OpenAI",
    });
    expect(send).toHaveBeenCalledOnce();
    expect(JSON.parse(send.mock.calls[0][0])).toMatchObject({
      type: "submission.activity",
      submissionId: "SUB-20261105-TEST0001",
      stage: "analysing",
    });
    unsubscribe();
  });

  it("allows manual assignment only after low-confidence classification", () => {
    expect(() =>
      assertManualAssignmentAllowed(0.69, "broker_slip"),
    ).not.toThrow();
    expect(() =>
      assertManualAssignmentAllowed(undefined, "broker_slip"),
    ).toThrow("still in progress");
    expect(() =>
      assertManualAssignmentAllowed(0.7, "broker_slip"),
    ).toThrow("below 70%");
    expect(() =>
      assertManualAssignmentAllowed(0.2, "unassigned"),
    ).toThrow("valid document type");
  });

  it("restricts draft access to its creator and maps saved files", () => {
    const actor = { userId: "usr-underwriter", email: "maya.chen@alpenkreuz.ch" };
    expect(() =>
      assertDraftAccess(
        { status: "draft", createdBy: actor },
        actor,
      ),
    ).not.toThrow();
    expect(() =>
      assertDraftAccess(
        {
          status: "draft",
          createdBy: { userId: "another-user" },
        },
        actor,
      ),
    ).toThrow("not found");
    expect(
      toSavedFile({
        fileId: "file-1",
        fileName: "slip.pdf",
        size: 1200,
        contentType: "application/pdf",
        sha256: "abc",
        documentType: "broker_slip",
        state: "ready",
        facts: ["Fact"],
      }),
    ).toMatchObject({
      fileId: "file-1",
      documentType: "broker_slip",
      state: "ready",
      facts: ["Fact"],
      issues: [],
    });
  });

  it("allows the shared underwriter team but not other roles to access an underwriter's draft", () => {
    const draft = { status: "draft", createdBy: { userId: "usr-underwriter" } };
    expect(() => assertDraftAccess(draft, {
      userId: "usr-colin", email: "colinb@caldova27253403.onmicrosoft.com",
    })).not.toThrow();
    expect(() => assertDraftAccess(draft, { userId: "usr-pricing", email: "noah.williams@alpenkreuz.ch" })).toThrow("not found");
    expect(validateSerializedSession(JSON.stringify({
      userId: "usr-colin", email: "COLINB@CALDOVA27253403.ONMICROSOFT.COM",
    }))).toEqual({ userId: "usr-colin", email: "colinb@caldova27253403.onmicrosoft.com" });
    expect(validateSerializedSession(JSON.stringify({
      userId: "usr-colin", email: "unknown@caldova27253403.onmicrosoft.com",
    }))).toBeNull();
  });

  it("deletes every blob under an exact draft prefix", async () => {
    const deleteBlob = vi.fn(async () => undefined);
    const container = {
      async *listBlobsFlat({ prefix }: { prefix: string }) {
        expect(prefix).toBe("SUB-20261108-TEST0001/");
        yield { name: `${prefix}draft.json` };
        yield { name: `${prefix}files/file-1.json` };
      },
      deleteBlob,
    };

    await expect(
      deleteBlobsByPrefix(container, "SUB-20261108-TEST0001/"),
    ).resolves.toBe(2);
    expect(deleteBlob).toHaveBeenCalledTimes(2);
    expect(deleteBlob).toHaveBeenCalledWith(
      "SUB-20261108-TEST0001/draft.json",
      { deleteSnapshots: "include" },
    );
  });

  it("allows published submissions to be deleted but blocks active publishing", () => {
    expect(() =>
      assertSubmissionDeletionAllowed({
        exposureReconstructionRequest: { requestId: "EXPOSURE-1" },
        startOperations: {
          published: { state: "published" },
        },
      }),
    ).not.toThrow();

    expect(() =>
      assertSubmissionDeletionAllowed({
        startOperations: {
          publishing: { state: "publishing" },
        },
      }),
    ).toThrow("currently starting");
  });

  it("deletes submission-scoped intake and workflow artifacts", async () => {
    const resultPrefixes: string[] = [];
    const submissionPrefixes: string[] = [];
    const createContainer = (prefixes: string[]) => ({
      listBlobsFlat({ prefix }: { prefix: string }) {
        prefixes.push(prefix);
        return {
          [Symbol.asyncIterator]() {
            return {
              async next() {
                return { done: true as const, value: undefined };
              },
            };
          },
        };
      },
      deleteBlob: vi.fn(),
    });

    await deleteSubmissionArtifacts(
      {
        results: createContainer(resultPrefixes),
        submissions: createContainer(submissionPrefixes),
      },
      "SUB-20261108-TEST0001",
    );

    expect(resultPrefixes).toEqual([
      "submission-intake/SUB-20261108-TEST0001/",
      "SUB-20261108-TEST0001/",
      "exposure-reconstruction/SUB-20261108-TEST0001/",
      "reconstruction/SUB-20261108-TEST0001/",
      "technical-pricing/SUB-20261108-TEST0001/",
      "pricing/SUB-20261108-TEST0001/",
      "terms-drafting/SUB-20261108-TEST0001/",
      "terms/SUB-20261108-TEST0001/",
    ]);
    expect(submissionPrefixes).toEqual(["SUB-20261108-TEST0001/", ".intake/jobs/SUB-20261108-TEST0001/"]);
  });

  it("backfills intake only for legacy drafts without a result", async () => {
    const existing = { intakeResultId: "INTAKE-existing" };
    const createIntakeResult = vi.fn(async () => ({
      intakeResultId: "INTAKE-created",
    }));

    await expect(
      ensureDraftIntakeResult(existing, createIntakeResult),
    ).resolves.toBe(existing);
    expect(createIntakeResult).not.toHaveBeenCalled();

    await expect(
      ensureDraftIntakeResult(null, createIntakeResult),
    ).resolves.toEqual({ intakeResultId: "INTAKE-created" });
    expect(createIntakeResult).toHaveBeenCalledOnce();
  });

  it("extracts supported ZIP entries through a temporary directory", async () => {
    const archive = Buffer.from(
      "UEsDBBQAAAAIALNhZV060mbSCwAAAAkAAAANAAAAZG9jcy9zbGlwLnBkZlMNcHHTLUktLgEAUEsDBBQAAAAIALNhZV0oz63QCwAAAAkAAAANAAAAZXhwb3N1cmUueGxzeKvIKa7QLUktLgEAUEsBAhQAFAAAAAgAs2FlXTrSZtILAAAACQAAAA0AAAAAAAAAAAAAAIABAAAAAGRvY3Mvc2xpcC5wZGZQSwECFAAUAAAACACzYWVdKM+t0AsAAAAJAAAADQAAAAAAAAAAAAAAgAE2AAAAZXhwb3N1cmUueGxzeFBLBQYAAAAAAgACAHYAAABsAAAAAAA=",
      "base64",
    );
    const files = await extractZipToTemp(archive);
    expect(files.map((file) => file.fileName)).toEqual([
      "docs-slip.pdf",
      "exposure.xlsx",
    ]);
    expect(files.every((file) => file.sha256.length === 64)).toBe(true);
  });

  it("rejects traversal, nested archives and unsupported entries", () => {
    expect(() => validateArchiveEntryName("../slip.pdf")).toThrow("unsafe path");
    expect(() => validateArchiveEntryName("nested/archive.zip")).toThrow(
      "Nested archive",
    );
    expect(() => validateArchiveEntryName("script.exe")).toThrow(
      "not a supported document type",
    );
  });

  it("maps agent facts, issues and extracted fields to file status", () => {
    const status = statusFromAnalysis({
        documents: [
          {
            file_name: "broker-slip.docx",
            confidence: 0.97,
            facts: ["4 layers", "EUR 550m xs 50m"],
            issues: ["Clause reference requires review"],
            missing_fields: [],
            extracted: {
              cedent: "Rheinland Mutual Versicherung AG",
              lineOfBusiness: "Property",
              inceptionDate: "2027-01-01",
            },
            field_provenance: {
              cedent: {
                source_locator: "Section 1: Risk Details",
                extracted_text: "Rheinland Mutual Versicherung AG",
                confidence: 0.99,
                conflict: false,
              },
            },
          },
        ],
      });

    expect(status).toMatchObject({
      state: "needs_review",
      facts: ["4 layers", "EUR 550m xs 50m"],
      issues: [
        {
          severity: "warning",
          message: "Clause reference requires review",
          evidenceRefs: [],
        },
      ],
      extracted: {
        cedent: "Rheinland Mutual Versicherung AG",
        lineOfBusiness: "Property Cat",
        inceptionDate: "2027-01-01",
      },
    });
    expect(status.fieldExtractions?.cedent).toEqual({
      sourceFile: "broker-slip.docx",
      sourceLocator: "Section 1: Risk Details",
      extractedText: "Rheinland Mutual Versicherung AG",
      confidence: 0.99,
      confidenceCaptured: true,
      conflict: false,
      originalValue: "Rheinland Mutual Versicherung AG",
      state: "ai",
    });
    expect(status.fieldExtractions?.lineOfBusiness.originalValue).toBe(
      "Property Cat",
    );
    expect(status.fieldExtractions?.lineOfBusiness).toMatchObject({
      sourceLocator: "", extractedText: "", confidenceCaptured: false,
    });
  });

  it("targets and severity-ranks cross-document findings", () => {
    const status = statusFromAnalysis(
      {
        documents: [
          {
            file_name: "schedule.xlsx",
            facts: ["TIV EUR 434bn"],
            issues: [
              {
                severity: "warning",
                message: "Bavaria TIV increased 14.3%",
                evidence_refs: ["schedule-ref"],
              },
            ],
            missing_fields: [],
          },
          {
            file_name: "model.xlsx",
            facts: ["Model B insured value EUR 431.8bn"],
            issues: [],
            missing_fields: [],
          },
        ],
        cross_document_checks: [
          {
            status: "critical",
            message: "Model B covers EUR 2,200m less than the exposure schedule",
            affected_files: ["schedule.xlsx", "model.xlsx"],
            evidence_refs: ["schedule-ref", "model-ref"],
          },
        ],
      },
      "schedule.xlsx",
    );

    expect(status.facts).toEqual(["TIV EUR 434bn"]);
    expect(status.issues.map((issue) => issue.severity)).toEqual([
      "critical",
      "warning",
    ]);
    expect(status.issues[0].message).toContain("EUR 2,200m less");
  });
});
