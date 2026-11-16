// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applyEscalationResolution, buildTechnicalPricingRequest, bulkNoteHoldReason,
  confirmExposureBasis, normalizeReconstructionResult, reviewReconstructionFindings,
} from "./reconstruction-workflow.mjs";
import { validateContract } from "./contract-validator.mjs";

const actor = { userId: "underwriter-1", email: "reviewer@alpenkreuz.ch" };
const reason = "Reviewed against the underlying submission records.";
const timestamp = "2026-11-16T15:00:00Z";
function result() {
  const example = JSON.parse(readFileSync(new URL("../contracts/examples/v1.1.0/exposure-reconstruction-result.json", import.meta.url), "utf8"));
  return {
    ...example,
    inputRefs: {
      lineage: "lineage-TR-2027-001", current_terms: "terms-current", current_model: "model-current",
      current_loss: "loss-current", prior_terms: "terms-prior", prior_model: "model-prior",
    },
    findings: [
      { ...example.findings[0], findingId: "normal", severity: "warning", status: "OPEN" },
      { ...example.findings[0], findingId: "info", severity: "info", status: "OPEN", escalate: false },
    ],
    summary: { ...example.summary, openEscalationCount: 1 },
  };
}
describe("reconstruction finding decisions", () => {
  it("migrates accepted values to noted without rewriting historical audit events", () => {
    const original = result();
    original.findings[0].status = "ACCEPTED";
    original.auditEvents.push({ ...original.auditEvents[0], eventId: "historic", eventType: "escalation_resolved", details: { action: "ACCEPTED", comment: reason } });
    const migrated = normalizeReconstructionResult(original);
    expect(migrated.findings[0].status).toBe("NOTED");
    expect(migrated.auditEvents).toEqual(original.auditEvents);
    expect(original.findings[0].status).toBe("ACCEPTED");
    expect(migrated.status).toBe("AWAITING_UNDERWRITER_REVIEW");
    expect(() => validateContract("exposure-reconstruction-result", migrated)).not.toThrow();
  });

  it("requires ten characters except for Noted on Info, recording old/new status and authenticated actor", () => {
    const original = result();
    expect(() => applyEscalationResolution({ result: original, findingId: "normal", action: "NOTED", comment: "Too short", actor })).toThrow("10 characters");
    const { updated, resolution } = applyEscalationResolution({
      result: original, findingId: "normal", action: "SUBJECTIVITY", comment: reason, actor, occurredAt: timestamp,
    });
    expect(original.findings[0].status).toBe("OPEN");
    expect(updated.resultVersion).toBe(original.resultVersion + 1);
    expect(updated.status).toBe("AWAITING_UNDERWRITER_REVIEW");
    expect(updated.auditEvents.at(-1)).toMatchObject({
      eventType: "FindingStatusChanged", findingId: "normal", occurredAt: timestamp,
      details: { actor, oldStatus: "OPEN", newStatus: "SUBJECTIVITY", reason },
    });
    expect(() => validateContract("escalation-resolution", resolution)).not.toThrow();
    expect(() => validateContract("exposure-reconstruction-result", updated)).not.toThrow();
    expect(() => applyEscalationResolution({ result: original, findingId: "info", action: "NOTED", comment: "", actor })).not.toThrow();
    expect(() => applyEscalationResolution({ result: original, findingId: "info", action: "ASK_BROKER", comment: "", actor })).toThrow("10 characters");
  });

  it("bulk-notes the agricultural seed except exactly its protected R4 and +37.12% R2 rows", () => {
    const seed = JSON.parse(readFileSync(new URL("../sample-documents/agravis/agravis-seed-data/90_expected_findings.json", import.meta.url), "utf8"));
    const original = result();
    original.findings = seed.findings.map((item: { rule: string; note?: string; deltaPct?: number; escalate: boolean }, index: number) => ({
      ...original.findings[0], ...item, findingId: `seed-${index}`,
      rule: item.rule === "exposure_delta" ? "R2" : item.rule === "modelled_loss_delta" ? "R4" : "R1",
      title: item.rule, detail: item.note ?? "", severity: item.escalate ? "warning" : "info", status: "OPEN",
    }));
    const reviewed = reviewReconstructionFindings({
      result: original, findingIds: original.findings.map((item: { findingId: string }) => item.findingId),
      action: "NOTED", comment: reason, actor, bulk: true,
    });
    expect(reviewed.heldBack).toHaveLength(2);
    const held = reviewed.updated.findings.filter((item: { status: string }) => item.status === "OPEN");
    expect(held).toHaveLength(2);
    expect(held.some((item: { rule: string; deltaPct: number }) => item.rule === "R2" && item.deltaPct === .3712)).toBe(true);
    expect(held.some((item: { rule: string; detail: string }) => item.rule === "R4" && item.detail.includes("outpaces TIV"))).toBe(true);
    expect(reviewed.resolutions).toHaveLength(original.findings.length - 2);
    for (const item of held) {
      expect(applyEscalationResolution({ result: reviewed.updated, findingId: item.findingId, action: "LOAD_IN_PRICING", comment: reason, actor }).updated
        .findings.find((finding: { findingId: string }) => finding.findingId === item.findingId).status).toBe("LOAD_IN_PRICING");
    }
    expect(bulkNoteHoldReason({ rule: "R2", deltaPct: .30, title: "" }, 30)).toBe("");
    expect(bulkNoteHoldReason({ rule: "R2", deltaPct: .3712, title: "" }, 40)).toBe("");
  });

  it("confirms only after warnings are decided and passes the auditable basis into pricing", () => {
    const original = result();
    const input = {
      baseline: "BOUND_RECORDS", modelWeights: { modelA: 70, modelB: 30 },
      loadings: [{ findingId: "normal", percentage: 3 }], reason,
    };
    expect(() => confirmExposureBasis({ result: original, input, actor })).toThrow("open warning");
    const { updated } = applyEscalationResolution({ result: original, findingId: "normal", action: "LOAD_IN_PRICING", comment: reason, actor });
    expect(() => confirmExposureBasis({ result: updated, input: { ...input, modelWeights: { modelA: 70, modelB: 40 } }, actor })).toThrow("summing to 100");
    expect(() => confirmExposureBasis({ result: updated, input: { ...input, loadings: [] }, actor })).toThrow("each pricing-loading");
    const confirmed = confirmExposureBasis({ result: updated, input, actor, occurredAt: timestamp });
    expect(confirmed.status).toBe("READY_FOR_PRICING");
    expect(confirmed.auditEvents.at(-1)).toMatchObject({ eventType: "ExposureBasisConfirmed", details: { ...input, actor, confirmedAt: timestamp } });
    const request = buildTechnicalPricingRequest(confirmed);
    expect(request.exposureBasis).toEqual(confirmed.exposureBasis);
    expect(request.exposureBasis.baselineTiv).toBe(original.summary.priorBoundTiv);
    expect(() => validateContract("technical-pricing-request", request)).not.toThrow();
    expect(() => validateContract("exposure-reconstruction-result", confirmed)).not.toThrow();
  });
});
