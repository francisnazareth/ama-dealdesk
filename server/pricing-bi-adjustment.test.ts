import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  approveBiAdjustment,
  biAdjustmentRequestId,
  biAdjustmentReview,
  saveBiAdjustmentRequest,
} from "./pricing-bi-adjustment.mjs";
import { WorkflowReferenceError } from "./cosmos-workflow.mjs";
import { validateContract } from "./contract-validator.mjs";

async function fixture() {
  const directory = join("sample-documents", "agravis", "agravis-seed-data");
  const sourceRequest = JSON.parse(await readFile(join(directory, "50_technical_pricing_request.json"), "utf8"));
  const model = JSON.parse(await readFile(join(directory, "22_current_2027_cat_model_results_from_intake.json"), "utf8"));
  delete sourceRequest.adjustmentsFromExposureReconstruction.vendorBBiGrossUp;
  sourceRequest.escalationResolutions = sourceRequest.escalationResolutions.filter(
    (item: { rule: string }) => item.rule !== "model_coverage_gap",
  );
  const result = {
    resultId: "blocked-live-result", requestId: sourceRequest.requestId,
    treatyId: sourceRequest.treatyId, status: "BLOCKED_PRECONDITION",
  };
  return { result, sourceRequest, model };
}

describe("explicit BI adjustment approval", () => {
  let context: Awaited<ReturnType<typeof fixture>>;
  const actor = { userId: "usr-underwriter", email: "maya.chen@alpenkreuz.ch" };
  const approvedAt = "2026-11-09T19:30:00Z";
  beforeEach(async () => { context = await fixture(); });

  function input() {
    const review = biAdjustmentReview(context);
    return {
      modelHash: review.modelHash, sourceRequestHash: review.sourceRequestHash,
      method: "PRO_RATA_ADDITIONAL", confirmAdditional: true,
      comment: "  Separate BI exposure verified against the model coverage.  ",
    };
  }

  it("uses the exact live model and shows separate BI and existing TIV multipliers", () => {
    const review = biAdjustmentReview(context);
    expect(review.modelledTiv).toBe(64_380_000_000);
    expect(review.biTivExcluded).toBe(1_450_000_000);
    expect(review.droppedLocationTiv).toBe(820_000_000);
    expect(review.biFactor).toBe((64_380_000_000 + 1_450_000_000) / 64_380_000_000);
    expect(review.combinedFactor).toBe(review.biFactor * (65_200_000_000 / 64_380_000_000));
  });

  it("builds a schema-valid new request with attributed approval and leaves originals untouched", () => {
    const before = structuredClone(context);
    const request = approveBiAdjustment(context, input(), actor, approvedAt);
    expect(validateContract("technical-pricing-request", request)).toBe(request);
    expect(context).toEqual(before);
    expect(request.id).not.toBe(context.sourceRequest.id);
    expect(request.id).toBe(biAdjustmentRequestId(context.result.resultId));
    expect(request.submissionId).toBe(context.sourceRequest.submissionId);
    expect(request.catModelResultsRef).toBe(context.model.id);
    expect(request.adjustmentsFromExposureReconstruction.vendorBBiGrossUp).toEqual({
      apply: true, modelledTiv: 64_380_000_000, biTivExcluded: 1_450_000_000,
    });
    expect(request.escalationResolutions.at(-1)).toMatchObject({
      rule: "model_coverage_gap", scope: "Vendor B business interruption",
      underwriterAction: "OVERRIDE", resolvedBy: actor.userId, resolvedAt: approvedAt,
    });
    expect(request.escalationResolutions.at(-1).note).toContain("no overlap assumed");
    expect(request.escalationResolutions.at(-1).note).toContain(input().modelHash);
    expect(request.adjustmentsFromExposureReconstruction.vendorBTivGrossUp)
      .toEqual(context.sourceRequest.adjustmentsFromExposureReconstruction.vendorBTivGrossUp);
  });

  it.each([
    { comment: "" }, { comment: " " }, { comment: "x".repeat(4001) },
    { confirmAdditional: false }, { method: "ASSUME_OVERLAP" },
  ])("rejects incomplete or unapproved treatment: %j", (change) => {
    expect(() => approveBiAdjustment(context, { ...input(), ...change }, actor, approvedAt))
      .toThrow("rationale and explicit approval");
  });

  it("rejects stale inputs and unauthorized actors", () => {
    expect(() => approveBiAdjustment(context, { ...input(), modelHash: "stale" }, actor)).toThrow("inputs changed");
    expect(() => approveBiAdjustment(context, { ...input(), sourceRequestHash: "stale" }, actor)).toThrow("inputs changed");
    expect(() => approveBiAdjustment(context, input(), { ...actor, userId: "usr-model-risk" })).toThrow("Only a treaty underwriter");
  });

  it("fails closed for missing, ambiguous or mismatched live model inputs", () => {
    const wrongTreaty = structuredClone(context);
    wrongTreaty.model.treatyId = "ANOTHER-TREATY";
    expect(() => biAdjustmentReview(wrongTreaty)).toThrow("exact live inputs");
    const duplicate = structuredClone(context);
    duplicate.model.runs.push(duplicate.model.runs.find((run: { vendor: string }) => run.vendor === "Vendor B"));
    expect(() => biAdjustmentReview(duplicate)).toThrow("one Vendor B");
    const invalid = structuredClone(context);
    invalid.model.runs.find((run: { vendor: string }) => run.vendor === "Vendor B").tivModelled = 0;
    expect(() => biAdjustmentReview(invalid)).toThrow("valid modelled TIV");
    const priced = structuredClone(context);
    priced.result.status = "PRICED";
    expect(() => biAdjustmentReview(priced)).toThrow("blocked pricing result");
  });

  it("reuses the exact persisted request on retry and rejects a different approval", async () => {
    const approved = approveBiAdjustment(context, input(), actor, approvedAt);
    const workflow = {
      document: vi.fn().mockResolvedValue(approved),
      save: vi.fn().mockImplementation(async (request) => request),
    };
    const saved = await saveBiAdjustmentRequest(workflow, {}, context, input(), actor);
    expect(saved).toEqual(approved);
    await expect(saveBiAdjustmentRequest(workflow, {}, context, { ...input(), comment: "Different decision" }, actor))
      .rejects.toThrow("different BI approval");
    expect(workflow.save).toHaveBeenCalledTimes(1);
  });

  it("recovers an identical concurrent create but never overwrites a competing approval", async () => {
    const approved = approveBiAdjustment(context, input(), actor, approvedAt);
    const workflow = {
      document: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(approved),
      save: vi.fn().mockRejectedValue(new WorkflowReferenceError("Refusing to overwrite immutable workflow document")),
    };
    await expect(saveBiAdjustmentRequest(workflow, {}, context, input(), actor)).resolves.toEqual(approved);
    workflow.document.mockReset().mockResolvedValueOnce(null).mockResolvedValue(approved);
    await expect(saveBiAdjustmentRequest(workflow, {}, context, { ...input(), comment: "Competing decision" }, actor))
      .rejects.toThrow("overwrite");
  });
});
