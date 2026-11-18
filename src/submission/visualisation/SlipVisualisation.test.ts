import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseSlip, slipFindings } from "./parseSlip";

const read = (name: string) => JSON.parse(readFileSync(join("sample-documents", "nordmarsch-inputs", "nordmarsch-seed-data", name), "utf8"));
const currentTerms = read("21_current_2027_treaty_terms_from_slip.json");
const priorTerms = read("10_prior_2026_bound_treaty_terms.json");

describe("slip visualisation", () => {
  it("uses structured current and expiring terms with exact layers, rates and deposits", async () => {
    const data = await parseSlip({ currentTerms, priorTerms });
    expect(data.layers.map(layer => [layer.limit, layer.attachment, layer.rate, layer.prior?.rate, layer.deposit]))
      .toEqual([[15,15,.3,.32,4.5],[30,30,.13,.14,3.9],[60,60,.06,.065,3.6],[90,120,.028,.029,2.52]]);
    expect(data.layers[3].prior).toMatchObject({ limit: 70, attachment: 120, deposit: 2.03 });
    expect(data.retention).toBe(15);
    expect(data.limit).toBe(195);
    expect(data.top).toBe(210);
    expect(data.deposit).toBeCloseTo(14.52);
    expect(slipFindings(data)).toEqual([
      "EUR 195m limit, top EUR 210m", "EUR 14.52m total deposit premium", "L4 premium +24% despite lower ROL",
    ]);
    expect(data.terms.find(term => term.label === "Hours clause")?.value).toBe("72h windstorm/hail/tornado/earthquake, 168h flood");
  });
  it("accepts the intake agent's normalised terms without reading Word", async () => {
    const data = await parseSlip({ currentTerms: {
      ...currentTerms, schemaName: "treaty-terms",
      period: { start: "2027-01-01", end: "2027-12-31" },
      layers: currentTerms.layers.map((layer: Record<string, unknown>) => ({ ...layer, proposedRateOnLine: undefined, rateOnLine: layer.proposedRateOnLine, reinstatements: "One full reinstatement at 100% additional premium" })),
      hoursClauses: [{ perils: ["windstorm","hail","tornado"], hours: 72 }, { perils: ["flood"], hours: 168 }, { perils: ["earthquake"], hours: 72 }],
    }, priorTerms });
    expect(data.layers[0].rate).toBe(.3);
    expect(data.terms.find(term => term.label === "Period")?.value).toContain("2027-01-01");
    const reinstatement = data.terms.find(term => term.label === "Reinstatements")!;
    expect(reinstatement.value).toBe(reinstatement.prior);
  });
  it("preserves immutable source indexes when the displayed layer tower is reordered", async () => {
    const data = await parseSlip({ currentTerms: { ...currentTerms, layers: [...currentTerms.layers].reverse() } });
    expect(data.layers.map(layer => layer.sourceIndex)).toEqual([3, 2, 1, 0]);
    expect(data.layers.map(layer => layer.name)).toEqual(currentTerms.layers.map((layer: { name: string }) => layer.name));
  });
  it("surfaces missing extraction, missing values and inconsistent totals", async () => {
    await expect(parseSlip({})).rejects.toThrow("not yet complete");
    await expect(parseSlip({ currentTerms: { ...currentTerms, currency: "GBP" } })).rejects.toThrow("Only EUR");
    await expect(parseSlip({ currentTerms: { ...currentTerms, depositPremiumTotal100Pct: 0 } })).rejects.toThrow("does not match");
    const without = structuredClone(currentTerms);
    delete without.layers[0].depositPremium100Pct;
    await expect(parseSlip({ currentTerms: without })).rejects.toThrow("deposit premium");
  });
});
