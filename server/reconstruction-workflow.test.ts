import { describe, expect, it } from "vitest";
import {
  applyEscalationResolution,
  assertResolutionInput,
  buildTechnicalPricingRequest,
} from "./reconstruction-workflow.mjs";
import { validateContract } from "./contract-validator.mjs";

function result() {
  return {
    id: "result-v1",
    resultId: "result-v1",
    resultVersion: 1,
    treatyId: "TR-1",
    underwritingYear: 2027,
    submissionId: "SUB-1",
    requestId: "request-1",
    status: "AWAITING_UNDERWRITER_REVIEW",
    inputRefs: {
      lineage: "lineage-RMV-PROPCAT-XOL",
      current_terms: "terms-current",
      current_model: "cat-current",
      current_loss: "loss-current",
      prior_terms: "terms-prior",
      prior_model: "cat-prior",
    },
    actions: [],
    findings: [
      {
        findingId: "finding-1",
        rule: "R6",
        title: "Layer changed",
        escalate: true,
        status: "OPEN",
      },
      {
        findingId: "finding-2",
        rule: "R9",
        title: "Rate context",
        escalate: false,
        status: "INFORMATIONAL",
        baseline: 0.1,
        current: 0.09,
        deltaPct: -0.1,
      },
    ],
    summary: {
      currentTiv: 110,
      priorBoundTiv: 100,
      deltaPct: 0.1,
      openEscalationCount: 1,
    },
    auditEvents: [],
  };
}

describe("reconstruction escalation workflow", () => {
  it("requires a supported action and mandatory comment", () => {
    expect(() => assertResolutionInput({ action: "ACCEPTED", comment: "" })).toThrow(
      "comment",
    );
    expect(() => assertResolutionInput({ action: "DELETE", comment: "No" })).toThrow(
      "action",
    );
  });

  it("creates an immutable result version and opens pricing after resolution", () => {
    const original = result();
    const { resolution, updated } = applyEscalationResolution({
      result: original,
      findingId: "finding-1",
      action: "ACCEPTED",
      comment: "Checked against the broker schedule.",
      actor: { email: "maya.chen@alpenkreuz.ch" },
      occurredAt: "2027-01-03T10:00:00Z",
    });

    expect(original.findings[0].status).toBe("OPEN");
    expect(updated).toMatchObject({
      resultId: "result-v1-review-v2",
      resultVersion: 2,
      supersedesResultId: "result-v1",
      status: "READY_FOR_PRICING",
      summary: { openEscalationCount: 0 },
    });
    expect(resolution.action).toBe("ACCEPTED");
    expect(updated.auditEvents.at(-1)?.eventType).toBe("escalation_resolved");
  });

  it("keeps a broker query open and blocks pricing", () => {
    const { updated } = applyEscalationResolution({
      result: result(),
      findingId: "finding-1",
      action: "QUERY_BROKER",
      comment: "Please confirm the layer change.",
      actor: { email: "maya.chen@alpenkreuz.ch" },
    });
    expect(updated.status).toBe("AWAITING_UNDERWRITER_REVIEW");
    expect(updated.summary.openEscalationCount).toBe(1);
    expect(() => buildTechnicalPricingRequest(updated)).toThrow("must be resolved");
  });

  it("builds the typed Technical Pricing handoff from resolved findings", () => {
    const { updated } = applyEscalationResolution({
      result: result(),
      findingId: "finding-1",
      action: "OVERRIDDEN",
      comment: "Approved exception.",
      actor: { email: "maya.chen@alpenkreuz.ch" },
    });
    const request = buildTechnicalPricingRequest(updated, "2027-01-03T10:05:00Z");
    expect(() => validateContract("technical-pricing-request", request)).not.toThrow();
    expect(request).toMatchObject({
      docType: "TechnicalPricingRequest",
      requestId: "pricing-SUB-1-v2",
      treatyLineageId: "RMV-PROPCAT-XOL",
      treatyId: "TR-1",
      underwritingYear: 2027,
      submissionId: "SUB-1",
      exposureReconstructionResultId: "result-v1-review-v2",
      exposureReconstructionResultVersion: 2,
      treatyTermsRef: "terms-current",
      catModelResultsRef: "cat-current",
      lossHistoryRef: "loss-current",
      priorTreatyTermsRef: "terms-prior",
      priorCatModelResultsRef: "cat-prior",
      pricingAssumptionsRef: "pricing-assumptions-propcat-eu-v2027.1",
      escalationResolutions: [
        {
          rule: "R6",
          underwriterAction: "OVERRIDDEN",
          note: "Approved exception.",
          resolvedBy: "maya.chen@alpenkreuz.ch",
        },
      ],
      exposureSummary: {
        tivTotal: 110,
        tivPriorBound: 100,
        tivDeltaPct: 0.1,
      },
    });
  });
});
