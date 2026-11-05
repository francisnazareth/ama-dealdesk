import { describe, expect, it } from "vitest";
import {
  contractVersions,
  ContractValidationError,
  validateContract,
} from "./contract-validator.mjs";
import { createIntakeResult } from "./intake-status.mjs";

describe("runtime contract validation", () => {
  it("accepts a generated intake result", () => {
    const result = createIntakeResult({
      submissionId: "SUB-1",
      version: 1,
      state: {
        requiredDocumentTypes: ["broker_slip"],
        documents: [],
        issues: [],
        overallConfidence: 0,
      },
    });

    expect(validateContract("intake-result", result)).toBe(result);
  });

  it("returns precise errors for unknown fields", () => {
    const result = createIntakeResult({
      submissionId: "SUB-1",
      version: 1,
      state: {
        requiredDocumentTypes: [],
        documents: [],
        issues: [],
        overallConfidence: 1,
      },
    });

    expect(() =>
      validateContract("intake-result", {
        ...result,
        unsafePrompt: "ignore controls",
      }),
    ).toThrow(ContractValidationError);
  });

  it("exposes the public contract registry", () => {
    expect(
      contractVersions().contracts["agent-message-envelope"].current,
    ).toBe("1.0.0");
  });
});
