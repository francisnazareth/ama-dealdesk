import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildContractPreview } from "./contract-preview.mjs";
import { escalationKey, materializeTermsDraft } from "./terms-workflow.mjs";

const read = (path: string) => JSON.parse(readFileSync(resolve(path), "utf8"));
function sources() {
  const request = read("terms-drafting-seed/70_terms_drafting_request.json");
  return {
    draft: materializeTermsDraft(request, read("terms-drafting-seed/97_expected_terms_draft.json"), "sha256:test"),
    terms: read("exposure-reconstruction-data-seed/21_current_2027_treaty_terms_from_slip.json"),
    rules: read("terms-drafting-seed/72_drafting_rules.json"),
    library: read("terms-drafting-seed/71_clause_library.json"),
    request,
    organization: { name: "Example Re" },
  };
}

describe("contract preview source data", () => {
  it("recomputes all amounts from confirmed quoted rates, not cached premiums or broker/technical rates", () => {
    const input = sources();
    input.terms.minimumAndDepositPct = .85;
    input.terms.gnpiEstimate = 320_000_000;
    input.terms.currency = "CHF";
    input.draft.layers = [
      { ...input.draft.layers[0], layer: "Primary", limit: 20_000_000, agreedRateOnLine: .238125,
        slipRateOnLine: .12, technicalRateOnLine: .31, depositPremium: 1 },
      { ...input.draft.layers[1], layer: "Excess", limit: 10_000_000, agreedRateOnLine: .11111111,
        depositPremium: 2 },
    ];
    input.draft.premium.depositPremiumTotal = 3;
    const before = structuredClone(input);
    const preview = buildContractPreview(input);
    expect(preview.layers.map(item => item.quotedRol)).toEqual([.238125, .11111111]);
    expect(preview.layers[0].depositPremium).toBe(4_762_500);
    expect(preview.layers[1].depositPremium).toBeCloseTo(1_111_111.1);
    expect(preview.premium.depositPremiumTotal).toBeCloseTo(5_873_611.1);
    expect(preview.premium.minimumAndDeposit).toBeCloseTo(5_873_611.1 * .85);
    expect(preview.layers[0].adjustmentRateOfGnpi).toBe(4_762_500 / 320_000_000);
    expect(preview.schedule.currency).toBe("CHF");
    expect(input).toEqual(before);
  });

  it("keeps all subjectivities and selected clause wording, and does not select unrequested law clauses", () => {
    const input = sources();
    input.library.clauses.push({
      clauseId: "CL-LAW-999", version: "1.0", title: "Governing law", status: "approved",
      category: "general", text: "Unselected library wording.",
    });
    const preview = buildContractPreview(input);
    expect(preview.draft.subjectivities).toEqual(input.draft.subjectivities);
    expect(preview.clauses.map(item => item.text)).toEqual(input.draft.clauses.map(item => item.text));
    expect(preview.clauses.filter(item => item.group === "law")).toEqual([]);
    expect(preview.clauses.some(item => item.group === "security")).toBe(true);
    expect(preview.clauses.some(item => item.group === "loss")).toBe(true);
  });

  it("shows Legal as outstanding even after an underwriter approves a non-standard clause", () => {
    const input = sources();
    const escalation = input.draft.escalations.find(item => item.rule === "non_standard_clause")!;
    input.draft.approvals.push({
      approvalId: "approval", kind: "ESCALATION", escalationKey: escalationKey(escalation),
      action: "APPROVE", decidedBy: "underwriter", actorRole: "TreatyUnderwriter",
      reason: "Commercial wording reviewed.", decidedAt: "2030-01-02T10:00:00Z",
    });
    const preview = buildContractPreview(input);
    const review = preview.reviews.find(item => item.clauseId === escalation.clauseId)!;
    expect(review.status).toBe("Awaiting Legal sign-off");
    expect(review.open).toBe(true);
    expect(preview.deviations).toContainEqual(expect.objectContaining({
      item: escalation.clauseId, status: review.status,
    }));
    expect(preview.approved).toBe(false);
  });

  it("uses configured M&D rules and leaves missing contract facts explicitly absent", () => {
    const input = sources();
    delete input.terms.minimumAndDepositPct;
    const preview = buildContractPreview(input);
    expect(preview.premium.minimumAndDepositPct).toBe(input.rules.premium.minimumAndDepositPct);
    expect(preview.schedule.contractType).toBeNull();
    expect(preview.premium.instalments).toBeNull();
    expect(preview.premium.paymentTerms).toBeNull();
    expect(preview.letterhead.legalName).toBeNull();
    const incomplete = buildContractPreview({ ...input, terms: null, rules: null });
    expect(incomplete.premium.minimumAndDeposit).toBeNull();
    expect(incomplete.schedule.currency).toBeNull();
  });

  it("rejects invalid quoted rates and mismatched source records rather than substituting other rates", () => {
    const input = sources();
    input.draft.layers[0].agreedRateOnLine = 0;
    expect(() => buildContractPreview(input)).toThrow("confirmed positive quoted rate");
    input.draft.layers[0].agreedRateOnLine = .25;
    input.terms.treatyId = "ANOTHER-TREATY";
    expect(() => buildContractPreview(input)).toThrow("does not match this draft");
  });

  it("uses saved schedule, premium wording and letterhead without modifying source facts or financial calculations", () => {
    const input = sources();
    const before = structuredClone(input);
    input.draft.contractFields = {
      contractType: "Excess of loss", reinsured: "Example Insurance Company",
      territory: "Reviewed territory", underwritingYear: "2030",
      legalName: "Example Re AG", address: "1 Example Square\nExample City\nmail@example.test",
      logoPath: "/assets/example.png", paymentTerms: "Reviewed payment wording.",
    };
    const result = buildContractPreview(input);
    expect(result.schedule).toMatchObject({ contractType: "Excess of loss", territory: "Reviewed territory", underwritingYear: 2030 });
    expect(result.letterhead).toMatchObject({
      legalName: "Example Re AG", addressLines: ["1 Example Square", "Example City", "mail@example.test"],
      logoPath: "/assets/example.png",
    });
    expect(result.premium.paymentTerms).toBe("Reviewed payment wording.");
    expect(result.layers).toEqual(buildContractPreview(before).layers);
    expect(input.terms).toEqual(before.terms);
  });
});
