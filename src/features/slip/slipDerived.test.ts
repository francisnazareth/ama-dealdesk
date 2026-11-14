import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseSlip, type SlipData } from "../../submission/visualisation/parseSlip";
import { bandLabelY, change, comparisonGeometry, daysToQuote, deriveSlip, deriveSlipDetails, largestFloodSite, layerTop, locateLoss, premium, premiumDetailValues, premiumTerms, quoteDueLabel, rate, reinstatementCount, timelineGeometry } from "./slipDerived";

const read = (file: string) => JSON.parse(readFileSync(join("sample-documents", "nordmarsch-inputs", "nordmarsch-seed-data", file), "utf8"));
let data: SlipData;
const ep = [ { returnPeriod: 10, oepBlended: 34.5 }, { returnPeriod: 25, oepBlended: 50 },
  { returnPeriod: 50, oepBlended: 67 }, { returnPeriod: 100, oepBlended: 86.5 }, { returnPeriod: 250, oepBlended: 119.5 } ];
beforeAll(async () => { data = await parseSlip({
  currentTerms: read("21_current_2027_treaty_terms_from_slip.json"),
  priorTerms: read("10_prior_2026_bound_treaty_terms.json"),
}); });

describe("slip derivations", () => {
  it("calculates deposits, expiring premiums, changes and programme ROL from layers", () => {
    const derived = deriveSlip(data);
    expect(derived.layers.map(layer => layer.deposit)).toEqual([4.5, 3.9, 3.6, 2.52]);
    derived.layers.forEach((layer, index) => expect(layer.expiringPremium).toBeCloseTo([4.8, 4.2, 3.9, 2.03][index]));
    expect(derived.deposit).toBeCloseTo(14.52);
    expect(derived.expiringDeposit).toBeCloseTo(14.93);
    expect(change(derived.premiumChange!, 1)).toBe("-2.7%");
    expect(change(derived.layers[3].premiumChange!)).toBe("+24%");
    expect(rate(derived.expiringProgrammeRol!)).toBe("8.5%");
    expect(rate(derived.programmeRol)).toBe("7.4%");
    expect(derived.lowerRateCount).toBe(4);
    expect(derived.layers[3].rolPoints).toBeCloseTo(-0.1);
    expect(premium(derived.deposit)).toBe("EUR 14.52m");
  });
  it("reconciles all rate and limit bridge effects to the proposed premium", () => {
    const derived = deriveSlip(data);
    derived.bridge.forEach((step, index) => expect(step.value).toBeCloseTo([-0.3, -0.3, -0.3, -0.07, 0.56][index]));
    expect(derived.bridge.at(-1)?.to).toBeCloseTo(14.52);
    expect(Math.abs(derived.bridgeResidual!)).toBeLessThan(0.005);
    expect(derived.rateSavings).toBeCloseTo(0.97);
    expect(derived.limitEffect).toBeCloseTo(0.56);
    expect(derived.layers[3].added).toMatchObject({ from: 190, to: 210, amount: 20 });
    expect(derived.addedLimit).toBe(20);
  });
  it("keeps scale, model bands and statuses tied to the shown return periods", () => {
    const derived = deriveSlip(data, { ep, aal: 11.5, losses: [{ name: "Layer 1", elBlended: 3.62, lossOnLine: 0.241 }] });
    expect(derived.layers[3].limit / derived.layers[0].limit).toBe(6);
    expect(derived.top).toBe(210);
    expect(derived.layers.map(layer => layer.model?.status)).toEqual(["Working", "Exposed", "Mid", "Remote"]);
    expect(derived.layers[2].model?.inside.map(point => point.returnPeriod)).toEqual([50, 100, 250]);
    expect(derived.layers[0].model?.sentence).toContain("Expected loss 3.62m · LoL 24.1%");
    expect(locateLoss(data.layers, 86.5)).toBe("in L3");
    expect(locateLoss(data.layers, 119.5)).toBe("just below L4");
    expect(locateLoss(data.layers, 120)).toBe("in L4");
    expect(derived.aalNote).toBe("AAL 11.5 sits below retention.");
    expect(layerTop(data.layers[3])).toBe(210);
  });
  it("derives reinstated aggregates, minimum deposit, instalments and GNPI movement", () => {
    expect(deriveSlip(data).maxAggregate).toBe(390);
    const terms = read("21_current_2027_treaty_terms_from_slip.json");
    const result = premiumTerms(deriveSlip(data).deposit, { ...terms, instalments: 4 });
    expect(premium(result.minimumDeposit!)).toBe("EUR 13.07m");
    expect(premium(result.instalmentAmount!)).toBe("EUR 3.63m");
    expect(change(result.gnpiChange!, 1)).toBe("+8.1%");
    expect(reinstatementCount("One full reinstatement at 100% additional premium")).toBe(1);
    expect(reinstatementCount("Not reported")).toBeUndefined();
  });
  it("counts calendar days without time-of-day drift and reports overdue quotes", () => {
    const today = new Date(2026, 11, 7, 23, 59);
    expect(daysToQuote("2026-12-11", today)).toBe(4);
    expect(quoteDueLabel("2026-12-11", today)).toBe("quote due in 4 days");
    expect(quoteDueLabel("2026-12-11", new Date(2026, 11, 12))).toBe("quote overdue by 1 day");
    expect(quoteDueLabel("2026-12-11", new Date(2026, 11, 11))).toBe("quote due today");
    expect(() => daysToQuote("2026-02-31", today)).toThrow("valid quote deadline");
  });
  it("does not invent missing prior terms, reinstatements, model values or payments", () => {
    const missing = { ...data, layers: data.layers.map(layer => ({ ...layer, prior: undefined, reinstatements: "Not reported" })) };
    const result = deriveSlip(missing);
    expect(result.expiringDeposit).toBeUndefined();
    expect(result.layers[3].premiumChange).toBeUndefined();
    expect(result.maxAggregate).toBeUndefined();
    expect(result.bridge).toEqual([]);
    expect(result.layers[0].model).toBeUndefined();
    expect(premiumTerms(14.52, {})).toEqual({ minimumDeposit: undefined, instalmentAmount: undefined, gnpiChange: undefined });
    const zero = { ...data, layers: data.layers.map(layer => ({ ...layer, prior: layer.prior && { ...layer.prior, rate: 0 } })) };
    expect(deriveSlip(zero).layers[0].premiumChange).toBeUndefined();
  });
  it("nudges labels away from model lines, omitting labels if no safe space remains", () => {
    const y = bandLabelY(100, 60, 140, [100])!;
    expect(Math.abs(y - 100)).toBeGreaterThanOrEqual(15);
    expect(bandLabelY(10, 0, 20, [10])).toBeUndefined();
  });
  it("derives supplemental terms without inventing fields absent from extraction", () => {
    const raw = read("21_current_2027_treaty_terms_from_slip.json");
    const details = deriveSlipDetails({ ...raw, paymentTerms: { instalments: 4, dates: ["2027-01-01"], days: 60 } },
      undefined, undefined, undefined, { dates: { submission: "2026-12-07", quoteDeadline: "2026-12-11", firmOrderDeadline: "2026-12-18" } });
    const values = premiumDetailValues(data, details);
    expect(details.maxHours).toBe(168);
    expect(details.hours.find(row => row.peril === "flood")?.hours).toBe(168);
    expect(details.exclusions).toContain("Crop and livestock");
    expect(details.coverMonths).toBe(12);
    expect(premium(values.minimumDeposit!)).toBe("EUR 13.07m");
    expect(premium(values.instalmentAmount!)).toBe("EUR 3.63m");
    expect(change(values.gnpiChange!, 1)).toBe("+8.1%");
    expect(values.adjustmentRates[0].rate).toBeCloseTo(4.5 / 320);
    const timeline = timelineGeometry(details, new Date(2026, 11, 7));
    expect(timeline.due).toBe("quote due in 4 days");
    const positions = timeline.events.map(event => event.position!);
    expect(positions.every((value, index) => !index || value > positions[index - 1])).toBe(true);
    expect((positions[3] - positions[0]) / (positions[4] - positions[0])).toBeCloseTo(.62);
    expect(timeline.todayPosition).toBe(5);
    expect(timelineGeometry(details, new Date(2027, 5, 1)).todayPosition).toBeGreaterThan(positions[3]);
    expect(timelineGeometry(details, new Date(2026, 10, 14)).events).toEqual(timeline.events);
    expect(deriveSlipDetails(raw).instalments).toBeUndefined();
    expect(deriveSlipDetails(raw).clauses).toEqual([]);
    expect(comparisonGeometry(data).minimum).toBe(13);
    expect(comparisonGeometry(data).takeaway).toBe("Lower rates save 0.97m; the extra 20m on L4 adds 0.56m.");
    expect(largestFloodSite([{ id: "small", floodZone: 3, total: 5 }, { id: "large", floodZone: 3, total: 9 }, { id: "dry", floodZone: 0, total: 99 }])?.id).toBe("large");
  });
  it("groups twelve supplied clauses and only marks actual approved library matches", () => {
    const library = read("71_clause_library.json");
    const ids = ["CL-GEN-003", "CL-GEN-011", "CL-GEN-015", "CL-CAT-007", "CL-CLM-002",
      "CL-REG-001", "CL-REG-006", "CL-SEC-004", "CL-EXC-014", "CL-EXC-019", "CL-EXC-021", "CL-EXC-002"];
    const clauses = library.clauses.filter((clause: { clauseId: string }) => ids.includes(clause.clauseId));
    expect(clauses).toHaveLength(12);
    const details = deriveSlipDetails({ clauses }, undefined, library);
    expect(details.matchedCount).toBe(11);
    expect(details.clauses.find(clause => clause.id === "CL-EXC-019")?.matched).toBe(false);
    expect(new Set(details.clauses.map(clause => clause.group)).size).toBe(4);
    expect(deriveSlipDetails({ clauses }).matchedCount).toBe(0);
    const modified = clauses.map((clause: { clauseId: string }) => ({ ...clause, text: "Changed wording" }));
    expect(deriveSlipDetails({ clauses: modified }, { clauses }, library).clauses.every(clause => !clause.matched && clause.changed)).toBe(true);
  });
  it("rejects impossible payment dates and leaves absent adjustment terms unreported", () => {
    expect(() => deriveSlipDetails({}, undefined, undefined, undefined,
      { terms: { payment: "In four equal instalments at 31 February 2027" } })).toThrow("Invalid payment date");
    const details = deriveSlipDetails({}, undefined, undefined, undefined,
      { terms: { payment: "In two equal instalments at 1 January and 1 April" } });
    expect(details.instalments).toBe(2);
    expect(details.paymentDates).toEqual([]);
    expect(details.adjustmentDays).toBeUndefined();
  });
});
