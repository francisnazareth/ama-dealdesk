import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateContract } from "../../server/contract-validator.mjs";

const priced = JSON.parse(readFileSync(join("contracts", "examples", "v1.2.0", "technical-pricing-result.json"), "utf8"));
const financialFields = [
  "development", "eventsUsed", "exposureAdjustments", "flags", "inputRefs",
  "narrative", "programme", "rateChangeVsPrior", "sensitivities",
];
function unpriced(status: "BLOCKED_PRECONDITION" | "ERROR") {
  const result = structuredClone(priced);
  for (const field of financialFields) delete result[field];
  const reasons = ["Vendor B excluded business interruption requires an explicitly approved BI adjustment matching the live model."];
  return {
    ...result,
    status,
    blockedReasons: reasons,
    ...(status === "BLOCKED_PRECONDITION"
      ? { reasons, preconditionFailures: reasons }
      : { processingErrors: reasons }),
    layers: [],
    underwriterDecision: null,
    auditEvents: [
      priced.auditEvents[0],
      {
        ...priced.auditEvents[0],
        eventId: "pricing-failure",
        eventType: status === "ERROR" ? "PricingProcessingError" : "PricingPreconditionFailed",
        details: status === "ERROR" ? { reason: reasons[0] } : { failures: reasons },
      },
    ],
  };
}

describe("pricing result status contracts", () => {
  it("preserves complete historical priced results", () => {
    expect(validateContract("technical-pricing-result", priced)).toBe(priced);
  });

  it("accepts a complete calculation trace and rejects partial or unrecognised loadings", () => {
    const result = structuredClone(priced);
    result.layers[0].calculation = {
      currency: "GBP", blendWeightVendorA: .5, exposureShock: 1,
      exposureBase: 4_000_000, dataQualityUplift: 200_000,
      diversificationFactor: .2, costOfCapital: .1, brokerage: .1, internalExpense: .05,
      netRequiredPremium: 4_000_000, expenseGrossedPremium: 4_705_882,
      reinstatementPremiumPct: 1, reinstatementCreditFactor: 1.1, indicatedPremium: 4_278_075,
      minimumRateOnLine: .3, minimumPremium: 4_500_000, minimumApplied: true,
    };
    expect(validateContract("technical-pricing-result", result)).toBe(result);
    for (const invalid of [
      { ...result.layers[0].calculation, brokerage: 15 },
      { ...result.layers[0].calculation, unapprovedLoading: .2 },
      { currency: "GBP", netRequiredPremium: 4_000_000 },
    ]) {
      const malformed = structuredClone(result);
      malformed.layers[0].calculation = invalid;
      expect(() => validateContract("technical-pricing-result", malformed)).toThrow();
    }
  });

  it.each(["BLOCKED_PRECONDITION", "ERROR"] as const)("accepts an explicit %s without invented financial results", (status) => {
    const result = unpriced(status);
    expect(validateContract("technical-pricing-result", result)).toBe(result);
  });

  it.each(financialFields)("still requires %s when PRICED", (field) => {
    const result = structuredClone(priced);
    delete result[field];
    expect(() => validateContract("technical-pricing-result", result)).toThrow();
  });

  it.each(["BLOCKED_PRECONDITION", "ERROR"] as const)("rejects malformed or success-shaped %s results", (status) => {
    const result = unpriced(status);
    for (const invalid of [
      { ...result, blockedReasons: [] },
      { ...result, blockedReasons: [42] },
      { ...result, undocumented: true },
      { ...result, layers: priced.layers },
      { ...result, auditEvents: [{ ...result.auditEvents[0], details: { unsafe: true } }] },
    ]) {
      expect(() => validateContract("technical-pricing-result", invalid)).toThrow();
    }
  });
});
