import { describe, expect, it } from "vitest";
import {
  createSupportingEvidenceRecord,
  importSupportingEvidence,
} from "./supporting-evidence.mjs";

const context = {
  scenarioId: "agri-agravis",
  treatyLineageId: "RMV-AGRI-CAT-XOL",
  treatyId: "TR-2027-RMV-AGR-001",
  umr: "B9999MRB2701301",
  underwritingYear: 2027,
};

function artifact() {
  return {
    schemaName: "supporting-evidence",
    schemaVersion: "1.6.0",
    submissionId: "import-preview",
    umr: context.umr,
    asOfDate: "2026-11-09",
    usage: "demonstration",
    reviewStatus: "pending_review",
    sourceFiles: [{
      fileName: "Agravis Site Geocodes 2027.csv",
      sha256: "a".repeat(64),
      contentType: "text/csv",
    }],
    siteGeocodes: [],
    lossConfirmation: null,
    hailResistance: [],
    riskSurveys: [],
    issues: [],
  };
}

function fakeContainer(initial?: Record<string, unknown>, conflict = false) {
  let stored = initial && structuredClone(initial);
  let creates = 0;
  return {
    get creates() { return creates; },
    item: () => ({
      read: async () => ({ resource: stored && { ...structuredClone(stored), _etag: "test" } }),
    }),
    items: {
      create: async (record: Record<string, unknown>) => {
        creates++;
        if (conflict) {
          stored = structuredClone(record);
          throw Object.assign(new Error("Already exists"), { code: 409 });
        }
        stored = structuredClone(record);
      },
    },
  };
}

describe("versioned supporting evidence", () => {
  it("binds exact programme scope without turning receipt into approval", () => {
    const record = createSupportingEvidenceRecord(artifact(), context);
    expect(record).toMatchObject({
      docType: "SupportingEvidence",
      partitionKey: context.treatyLineageId,
      treatyId: context.treatyId,
      reviewStatus: "pending_review",
      usage: "demonstration",
    });
    expect(record).not.toHaveProperty("submissionId");
    expect(record).not.toHaveProperty("schemaName");
    expect(() => createSupportingEvidenceRecord(artifact(), { ...context, umr: "OTHER" }))
      .toThrow("UMR");
  });

  it("uses the same immutable identity for subsequent uploads", () => {
    const original = artifact();
    const uploaded = { ...original, submissionId: "actual-upload" };
    expect(createSupportingEvidenceRecord(uploaded, context))
      .toEqual(createSupportingEvidenceRecord(original, context));
    const revised = { ...original, asOfDate: "2026-11-10" };
    expect(createSupportingEvidenceRecord(revised, context).id)
      .not.toBe(createSupportingEvidenceRecord(original, context).id);
  });

  it("creates, verifies and skips exactly identical records", async () => {
    const record = createSupportingEvidenceRecord(artifact(), context);
    const container = fakeContainer();
    expect(await importSupportingEvidence(container, record, { verify: true }))
      .toMatchObject({ created: 1, skipped: 0, verified: 1, sourceFiles: 1 });
    expect(await importSupportingEvidence(container, record, { verify: true }))
      .toMatchObject({ created: 0, skipped: 1, verified: 1 });
    expect(container.creates).toBe(1);
  });

  it("rejects conflicting contents before any writes", async () => {
    const record = createSupportingEvidenceRecord(artifact(), context);
    const container = fakeContainer({ ...record, asOfDate: "2026-11-10" });
    await expect(importSupportingEvidence(container, record)).rejects.toThrow("Immutable");
    expect(container.creates).toBe(0);
  });

  it("verifies concurrent creates rather than overwriting them", async () => {
    const record = createSupportingEvidenceRecord(artifact(), context);
    const container = fakeContainer(undefined, true);
    expect(await importSupportingEvidence(container, record, { verify: true }))
      .toMatchObject({ created: 0, skipped: 1, verified: 1 });
  });

  it("rejects unapproved changes to the demo/review contract", () => {
    expect(() => createSupportingEvidenceRecord({ ...artifact(), reviewStatus: "approved" }, context))
      .toThrow("contract validation");
    expect(() => createSupportingEvidenceRecord({ ...artifact(), usage: "production" }, context))
      .toThrow("contract validation");
  });
});
