import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { validateContract } from "./contract-validator.mjs";
import { WorkflowReferenceError } from "./cosmos-workflow.mjs";
import { hashCanonicalJson } from "./governance-workflow.mjs";

export class BiAdjustmentError extends Error {
  constructor(message, statusCode = 409) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function biAdjustmentRequestId(resultId) {
  return `pricing-bi-${createHash("sha256").update(resultId).digest("hex")}`;
}

export function biAdjustmentReview({ result, sourceRequest, model }) {
  if (result.status !== "BLOCKED_PRECONDITION" ||
      result.requestId !== sourceRequest.requestId ||
      result.treatyId !== sourceRequest.treatyId ||
      model.id !== sourceRequest.catModelResultsRef ||
      model.treatyId !== result.treatyId) {
    throw new BiAdjustmentError("BI review requires the blocked pricing result and its exact live inputs.");
  }
  const runs = model.runs.filter((run) => run.vendor === "Vendor B");
  if (runs.length !== 1 || runs[0].businessInterruptionModelled !== false) {
    throw new BiAdjustmentError("The live model does not have one Vendor B run excluding business interruption.");
  }
  const run = runs[0];
  if (!Number.isSafeInteger(run.tivModelled) || run.tivModelled <= 0 ||
      !Number.isSafeInteger(run.biTivExcluded) || run.biTivExcluded <= 0 ||
      typeof model.currency !== "string" || !model.currency) {
    throw new BiAdjustmentError("The live model must supply valid modelled TIV, excluded BI and currency.");
  }
  const tiv = sourceRequest.adjustmentsFromExposureReconstruction.vendorBTivGrossUp;
  if (tiv.modelledTiv !== run.tivModelled ||
      !Number.isSafeInteger(tiv.scheduleTiv) || tiv.scheduleTiv <= 0) {
    throw new BiAdjustmentError("The existing TIV adjustment does not match the live model.");
  }
  const biFactor = (run.tivModelled + run.biTivExcluded) / run.tivModelled;
  const tivFactor = tiv.apply ? tiv.scheduleTiv / tiv.modelledTiv : 1;
  return {
    sourceResultId: result.resultId,
    sourceRequestId: sourceRequest.requestId,
    sourceRequestHash: hashCanonicalJson(sourceRequest),
    modelId: model.id,
    modelHash: hashCanonicalJson(model),
    currency: model.currency,
    modelledTiv: run.tivModelled,
    biTivExcluded: run.biTivExcluded,
    scheduleTiv: tiv.scheduleTiv,
    droppedLocationTiv: tiv.apply ? tiv.scheduleTiv - tiv.modelledTiv : 0,
    biFactor,
    tivFactor,
    combinedFactor: biFactor * tivFactor,
    method: "PRO_RATA_ADDITIONAL",
  };
}

export function approveBiAdjustment(context, input, actor, approvedAt = new Date().toISOString()) {
  if (!["usr-underwriter", "usr-manager"].includes(actor.userId)) {
    throw new BiAdjustmentError("Only a treaty underwriter or manager can approve BI adjustments.", 403);
  }
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      typeof input.comment !== "string" || !input.comment.trim() ||
      input.comment.trim().length > 4000 ||
      input.method !== "PRO_RATA_ADDITIONAL" || input.confirmAdditional !== true) {
    throw new BiAdjustmentError("A rationale and explicit approval of the additional multiplicative BI treatment are required.", 400);
  }
  const review = biAdjustmentReview(context);
  if (input.modelHash !== review.modelHash || input.sourceRequestHash !== review.sourceRequestHash) {
    throw new BiAdjustmentError("Pricing inputs changed. Refresh and review the current BI adjustment before approving.");
  }
  const request = structuredClone(context.sourceRequest);
  request.id = request.requestId = biAdjustmentRequestId(context.result.resultId);
  request.createdAt = approvedAt;
  request.adjustmentsFromExposureReconstruction.vendorBBiGrossUp = {
    apply: true, modelledTiv: review.modelledTiv, biTivExcluded: review.biTivExcluded,
  };
  request.escalationResolutions.push({
    rule: "model_coverage_gap",
    scope: "Vendor B business interruption",
    underwriterAction: "OVERRIDE",
    note: [
      input.comment.trim(),
      `Approver contact: ${actor.email}.`,
      "Approved additional pro rata BI gross-up, applied multiplicatively with the existing dropped-location adjustment; no overlap assumed.",
      `Source result: ${review.sourceResultId}; source request: ${review.sourceRequestHash}; model: ${review.modelId} ${review.modelHash}.`,
    ].join("\n"),
    resolvedBy: actor.userId,
    resolvedAt: approvedAt,
  });
  validateContract("technical-pricing-request", request);
  return request;
}

export async function saveBiAdjustmentRequest(workflow, programme, context, input, actor) {
  const id = biAdjustmentRequestId(context.result.resultId);
  const existing = await workflow.document(programme, id, "TechnicalPricingRequest", true);
  const request = approveBiAdjustment(context, input, actor, existing?.createdAt);
  if (existing && !isDeepStrictEqual(existing, request)) {
    throw new BiAdjustmentError("A different BI approval already exists for this result. Refresh pricing.");
  }
  try {
    return await workflow.save(request, "technical-pricing-request");
  } catch (error) {
    if (!(error instanceof WorkflowReferenceError)) throw error;
    const saved = await workflow.document(programme, id, "TechnicalPricingRequest");
    const expected = approveBiAdjustment(context, input, actor, saved.createdAt);
    if (!isDeepStrictEqual(saved, expected)) throw error;
    return saved;
  }
}
