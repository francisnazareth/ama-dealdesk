import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertLayerDecision,
  buildTermsDraftingRequest,
  materializeTechnicalPricingResult,
  recordLayerDecision,
  resetPricingDecisions,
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
        limit: 50_000_000,
        technicalPremium: 11_985_000,
      },
      {
        layer: "Layer 2",
        recommendation: "ACCEPT",
        counterOfferRateOnLine: null,
        proposedRateOnLine: 0.026,
        technicalRateOnLine: 0.0223,
        limit: 100_000_000,
        technicalPremium: 2_230_000,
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

  it("recomputes quote maths, records before/after, and keeps engine output unchanged", () => {
    const original = result();
    const first = recordLayerDecision({
      result: original, layerName: "Layer 1",
      decision: { decision: "COUNTER_OFFER", quotedRol: .25, quotedPremium: 1, adequacy: 100, reason: "Commercial judgement." },
      actor: { email: "underwriter@alpenkreuz.ch" }, occurredAt: "2026-11-16T12:00:00Z",
    });
    expect(first.recorded).toMatchObject({
      brokerRol: .18, technicalRol: .2397, engineCounterOfferRol: .24,
      quotedRol: .25, quotedPremium: 12_500_000, adequacy: .25 / .2397,
      decision: "COUNTER_OFFER", status: "CONFIRMED",
    });
    expect(first.updated.layers).toEqual(original.layers);
    expect(first.updated.underwriterDecision.programme).toEqual({
      totalQuotedPremium: 12_500_000, totalTechnicalPremium: 14_215_000,
      programmeAdequacy: 12_500_000 / 14_215_000,
    });
    const revised = recordLayerDecision({
      result: first.updated, layerName: "Layer 1",
      decision: { decision: "COUNTER_OFFER", quotedRol: .26, reason: "Revised commercial judgement." },
      actor: { email: "underwriter@alpenkreuz.ch" },
    });
    expect(revised.updated.auditEvents.at(-1)).toMatchObject({
      eventType: "PricingDecisionRecorded",
      details: { beforeQuotedRol: .25, afterQuotedRol: .26, brokerRol: .18, technicalRol: .2397,
        adequacy: .26 / .2397, decision: "COUNTER_OFFER", decidedBy: "underwriter@alpenkreuz.ch" },
    });
    expect(revised.updated.auditEvents).toHaveLength(2);
  });

  it.each([
    ["custom rate", "Layer 1", .25, "COUNTER_OFFER", true],
    ["below technical broker rate", "Layer 1", .18, "ACCEPT_BROKER_TERMS", true],
    ["engine counter at technical", "Layer 1", .24, "COUNTER_OFFER", true],
    ["broker rate above technical", "Layer 2", .026, "ACCEPT_BROKER_TERMS", true],
    ["decline", "Layer 2", .026, "DECLINE", true],
  ])("enforces the reason rule for %s", (_label, layerName, quotedRol, decision, required) => {
    const save = () => recordLayerDecision({ result: result(), layerName,
      decision: { quotedRol, decision, reason: "  " }, actor: { email: "underwriter@alpenkreuz.ch" } });
    if (required) expect(save).toThrow("reason");
    else expect(save).not.toThrow();
  });

  it("is idempotent and uses quoted rates, not technical or broker rates, in Terms", () => {
    let updated = result();
    for (const layer of updated.layers) {
      updated = recordLayerDecision({ result: updated, layerName: layer.layer,
        decision: { quotedRol: layer.technicalRateOnLine * 1.1, decision: "COUNTER_OFFER", reason: "Quoted with margin." },
        actor: { email: "underwriter@alpenkreuz.ch" },
      }).updated;
    }
    const request = buildTermsDraftingRequest(updated);
    request.layerDecisions.forEach((decision, index) =>
      expect(decision.agreedRateOnLine).toBe(updated.layers[index].technicalRateOnLine * 1.1));
    request.layerDecisions.forEach((decision, index) =>
      expect(decision.quotedPremium).toBe(updated.layers[index].technicalRateOnLine * 1.1 * updated.layers[index].limit));
    expect(request.layerDecisions.every(decision => decision.underwriterAction === "COUNTER_OFFER")).toBe(true);
    const retry = recordLayerDecision({ result: updated, layerName: "Layer 1",
      decision: { quotedRol: .2397 * 1.1, decision: "COUNTER_OFFER", reason: "Quoted with margin." },
      actor: { email: "underwriter@alpenkreuz.ch" } });
    expect(retry.unchanged).toBe(true);
    expect(retry.updated).toBe(updated);
  });

  it("records sub-authority quotes as referrals, never completed pricing", () => {
    const base = result();
    base.layers = [base.layers[0]];
    const referral = recordLayerDecision({ result: base, layerName: "Layer 1",
      decision: { quotedRol: .2397 * .9499, decision: "COUNTER_OFFER", reason: "Requires senior review." },
      actor: { email: "underwriter@alpenkreuz.ch" },
    });

    expect(referral.complete).toBe(false);
    expect(referral.termsReady).toBe(true);
    expect(referral.updated.underwriterDecision.status).toBe("ESCALATED");
    expect(referral.updated.auditEvents.at(-1)).toMatchObject({
      eventType: "PricingEscalated", details: { rule: "rate_below_technical_authority", requiredRole: "SeniorUnderwriter" },
    });
    expect(buildTermsDraftingRequest(referral.updated).layerDecisions[0].agreedRateOnLine).toBe(.2397 * .9499);
    const declined = recordLayerDecision({ result: base, layerName: "Layer 1",
      decision: { quotedRol: .24, decision: "DECLINE", reason: "Outside risk appetite." },
      actor: { email: "underwriter@alpenkreuz.ch" },
    });
    expect(declined.recorded.quotedPremium).toBe(.24 * base.layers[0].limit);
    expect(declined.updated.underwriterDecision.programme.totalQuotedPremium).toBe(0);
    expect(declined.termsReady).toBe(false);
    expect(() => buildTermsDraftingRequest(declined.updated)).toThrow();
  });

  it("resets pricing to undecided in a new revision without deleting history or reusing the terms request", () => {
    let priced = result();
    for (const layer of priced.layers) {
      priced = recordLayerDecision({ result: priced, layerName: layer.layer,
        decision: { decision: "COUNTER_OFFER", quotedRol: layer.technicalRateOnLine, reason: "Reviewed the engine basis." },
        actor: { email: "underwriter@example.test" } }).updated;
    }
    const oldRequest = buildTermsDraftingRequest(priced);
    priced.termsDraftingRequestRef = oldRequest.requestId;
    const reset = resetPricingDecisions(priced, { upn: "underwriter@example.test" }, "2026-11-18T06:00:00Z");
    expect(reset.underwriterDecision).toBeNull();
    expect(reset.termsDraftingRequestRef).toBeUndefined();
    expect(reset.resultVersion).toBe(priced.resultVersion + 1);
    expect(reset.supersedesResultId).toBe(priced.resultId);
    expect(reset.layers).toEqual(priced.layers);
    expect(reset.auditEvents.slice(0, -1)).toEqual(priced.auditEvents);
    expect(reset.auditEvents.at(-1)).toMatchObject({ eventType: "PricingDecisionsReset",
      details: { decidedBy: "underwriter@example.test" } });
    expect(priced.underwriterDecision).not.toBeNull();
    let rehearsed = reset;
    for (const layer of reset.layers) {
      rehearsed = recordLayerDecision({ result: rehearsed, layerName: layer.layer,
        decision: { decision: "ACCEPT_BROKER_TERMS", quotedRol: layer.proposedRateOnLine, reason: "Relationship / market conditions." },
        actor: { email: "underwriter@example.test" } }).updated;
    }
    const newRequest = buildTermsDraftingRequest(rehearsed);
    expect(newRequest.requestId).not.toBe(oldRequest.requestId);
    expect(newRequest.layerDecisions.every(decision => decision.underwriterAction === "ACCEPT_BROKER_TERMS")).toBe(true);
    expect(rehearsed.auditEvents).toEqual(expect.arrayContaining(priced.auditEvents));
  });
});
