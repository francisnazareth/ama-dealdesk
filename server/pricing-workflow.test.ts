import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertLayerDecision,
  buildTermsDraftingRequest,
  materializeTechnicalPricingResult,
  recordLayerDecision,
  termsDraftingAuditEvent,
} from "./pricing-workflow.mjs";
import { validateContract } from "./contract-validator.mjs";

function result() {
  return {
    id: "pricing-result-v1",
    resultId: "pricing-result-v1",
    resultVersion: 1,
    partitionKey: "treaty-line",
    treatyId: "TR-1",
    requestId: "TPR-1",
    correlationId: "corr-1",
    status: "PRICED",
    engineVersion: "1.0.0",
    assumptionsVersion: "2027.1",
    underwritingYear: 2027,
    submissionId: "SUB-1",
    inputRefs: {
      terms: {
        id: "terms-TR-1-v1",
        contentHash: "sha256:terms",
      },
    },
    eventsUsed: [],
    flags: [],
    layers: [
      {
        layer: "Layer 1",
        recommendation: "COUNTER_OFFER",
        counterOfferRateOnLine: 0.24,
        proposedRateOnLine: 0.18,
        technicalRateOnLine: 0.2397,
      },
      {
        layer: "Layer 2",
        recommendation: "ACCEPT",
        counterOfferRateOnLine: null,
        proposedRateOnLine: 0.026,
        technicalRateOnLine: 0.0223,
      },
    ],
    underwriterDecision: null,
    auditEvents: [],
    provenance: { agentVersion: "1.0.0" },
  };
}

describe("technical pricing L2 workflow", () => {
  it("materializes the deterministic JSON demo result", () => {
    const request = JSON.parse(
      readFileSync(
        resolve("technical-pricing-seed/50_technical_pricing_request.json"),
        "utf8",
      ),
    );
    const expected = JSON.parse(
      readFileSync(
        resolve("technical-pricing-seed/95_expected_pricing_result.json"),
        "utf8",
      ),
    );
    const priced = materializeTechnicalPricingResult(
      request,
      expected,
      "2026-11-08T08:40:00Z",
    );

    expect(() => validateContract("technical-pricing-result", priced)).not.toThrow();
    expect(priced).toMatchObject({
      status: "PRICED",
      resultId: "pricing-result-SUB-20261105-9F1C7DCC-v1",
      programme: {
        technicalPremium: 35692721,
        adequacyRatio: 0.9105,
      },
    });
    expect(priced.layers).toHaveLength(4);
  });

  it("requires actions, reasons, and an edited ROL", () => {
    expect(() => assertLayerDecision({ action: "EDIT", reason: "Changed" })).toThrow(
      "rate-on-line",
    );
    expect(() =>
      assertLayerDecision({ action: "REJECT", reason: "" }),
    ).toThrow("reason");
  });

  it("records immutable layer decisions using the recommendation", () => {
    const original = result();
    const { updated, complete } = recordLayerDecision({
      result: original,
      layerName: "Layer 1",
      decision: {
        action: "ACCEPT_RECOMMENDATION",
        reason: "Use the technical counter.",
      },
      actor: { email: "maya.chen@alpenkreuz.ch" },
      occurredAt: "2026-11-08T10:00:00Z",
    });
    expect(original.underwriterDecision).toBeNull();
    expect(complete).toBe(false);
    expect(updated).toMatchObject({
      resultId: "pricing-result-v1-decision-v2",
      supersedesResultId: "pricing-result-v1",
      underwriterDecision: {
        status: "IN_PROGRESS",
        layers: [{ agreedRateOnLine: 0.24 }],
      },
    });
  });

  it("does not emit Terms Drafting until every layer is actioned", () => {
    const first = recordLayerDecision({
      result: result(),
      layerName: "Layer 1",
      decision: {
        action: "EDIT",
        rateOnLine: 0.235,
        reason: "Selected an agreed commercial rate.",
      },
      actor: { email: "maya.chen@alpenkreuz.ch" },
    }).updated;
    expect(() => buildTermsDraftingRequest(first)).toThrow("Every pricing layer");

    const second = recordLayerDecision({
      result: first,
      layerName: "Layer 2",
      decision: {
        action: "EDIT",
        rateOnLine: 0.025,
        reason: "Selected commercial rate.",
      },
      actor: { email: "maya.chen@alpenkreuz.ch" },
    }).updated;
    const request = buildTermsDraftingRequest(
      second,
      "2026-11-08T10:05:00Z",
      {
        treatyLineageId: "treaty-line",
        slipClauseReferences: ["CL-GEN-001"],
        slipClauseParameters: {},
        openIssues: [],
        imputedAccidentYears: [],
        ourProposedWrittenLinePct: 0.35,
        output: {
          fileName: "TR-1 - Draft Contract Wording.docx",
          redlineBaseline: "broker_slip",
          author: "Atlas Terms Drafting Agent",
        },
      },
    );
    expect(request.layerDecisions).toHaveLength(2);
    expect(request.layerDecisions[0].agreedRateOnLine).toBe(0.235);
    expect(request.layerDecisions[1].agreedRateOnLine).toBe(0.025);
    expect(() => validateContract("terms-drafting-request", request)).not.toThrow();
    expect(termsDraftingAuditEvent(second, request).eventType).toBe(
      "TermsDraftingRequested",
    );
  });
});
