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
