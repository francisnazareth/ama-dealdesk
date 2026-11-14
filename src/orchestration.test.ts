import { describe, expect, it } from "vitest";
import { demoUsers } from "./auth";
import { treaties } from "./data";
import { recordBindDecision, routeSubmission } from "./orchestration";

describe("workflow guardrails", () => {
  it("routes missing data to intake exception", () => {
    expect(routeSubmission(treaties[1])).toBe("INTAKE_EXCEPTION");
  });

  it("never allows bind from a non-ready submission", () => {
    expect(() => recordBindDecision(treaties[0], demoUsers[0], "Reviewed")).toThrow(
      "not ready",
    );
  });

  it("prevents a non-underwriter from recording bind", () => {
    expect(() => recordBindDecision(treaties[3], demoUsers[1], "Reviewed", "David Hartmann")).toThrow(
      "Only a treaty underwriter",
    );
  });

  it("requires four-eyes approval above authority", () => {
    expect(() => recordBindDecision(treaties[3], demoUsers[0], "Within appetite")).toThrow(
      "Four-eyes",
    );
  });

  it("does not bypass bind authority checks when the premium is still pending", () => {
    expect(() => recordBindDecision({ ...treaties[3], premium: null }, demoUsers[0], "Reviewed"))
      .toThrow("Proposed premium is required");
  });

  it("records an explicitly human-approved bind", () => {
    const decision = recordBindDecision(
      treaties[3],
      demoUsers[0],
      "Reviewed exposure, price and final terms.",
      "Elena Rossi",
    );
    expect(decision.decision).toBe("Bound by human");
    expect(decision.coApprover).toBe("Elena Rossi");
  });
});
