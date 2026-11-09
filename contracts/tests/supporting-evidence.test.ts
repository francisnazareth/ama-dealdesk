import { describe, expect, it } from "vitest";
import { validateContract } from "../../server/contract-validator.mjs";

function evidence() {
  return {
    id: `supporting-evidence-${"a".repeat(64)}`, docType: "SupportingEvidence",
    partitionKey: "RMV-AGR", treatyLineageId: "RMV-AGR", treatyId: "TR-2027-AGR",
    scenarioId: "agri-agravis", underwritingYear: 2027, schemaVersion: "1.6.0",
    umr: "B9999MRB2701301", asOfDate: "2026-11-09", usage: "demonstration",
    reviewStatus: "pending_review",
    sourceFiles: [{ fileName: "proof.csv", sha256: "b".repeat(64), contentType: "text/csv" }],
    siteGeocodes: [], hailResistance: [], riskSurveys: [], lossConfirmation: null,
    issues: [{ code: "demo_pending_review", severity: "warning", message: "Fictitious evidence, not approval." }],
  };
}

describe("strict v1.6 supporting evidence", () => {
  it("registers canonical and normalized boundaries separately", () => {
    const canonical = evidence();
    expect(validateContract("supporting-evidence", canonical)).toBe(canonical);
    const { id, docType, partitionKey, treatyLineageId, treatyId, scenarioId, underwritingYear, ...facts } = canonical;
    expect([id, docType, partitionKey, treatyLineageId, treatyId, scenarioId, underwritingYear]).toHaveLength(7);
    const normalized = { ...facts, schemaName: "supporting-evidence", submissionId: "LIVE-1" };
    expect(validateContract("supporting-evidence-intake", normalized)).toBe(normalized);
    expect(() => validateContract("supporting-evidence", normalized)).toThrow();
    expect(() => validateContract("supporting-evidence-intake", canonical)).toThrow();
  });

  it.each([
    ["reviewStatus", "approved"], ["usage", "production"], ["schemaVersion", "1.5.0"],
    ["asOfDate", "2026-99-99"], ["id", "random-id"], ["sourceFiles", []],
    ["unexpected", true], ["submissionId", "unshared-submission"],
    ["issues", [{ code: "untyped_issue", severity: "warning", message: "Bad." }]],
    ["siteGeocodes", [{ site_id: "AGX-001", latitude: "51.2", unknown: true }]],
  ])("rejects invalid %s", (key, value) => {
    expect(() => validateContract("supporting-evidence", { ...evidence(), [key as string]: value })).toThrow();
  });
});
