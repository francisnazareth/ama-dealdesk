// @vitest-environment node
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getEncoding } from "js-tiktoken";
import { buildVoiceInstructions, createVoiceTools } from "./voice-tools.mjs";
import { deriveSlip } from "./slip-calculations.mjs";
import { deriveSlipDetails, timelineGeometry } from "../src/features/slip/slipDerived";
import { parseSlip } from "../src/submission/visualisation/parseSlip";

const unavailable = "I don't have that yet. I'll flag it for your desk review.";
let brief, nativeTerms, otherBrief, otherTerms;
// Generate the fixture from the actual five native Office documents every run.
// No seed JSON, network client or global clock override is involved.
beforeAll(() => {
  const worker = join("services", "submission-intake", "src", "submission_intake");
  const interpreter = join(worker, ".venv", process.platform === "win32" ? "Scripts" : "bin",
    process.platform === "win32" ? "python.exe" : "python");
  const script = `
import json, sys
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
sys.path.insert(0, str(Path("services") / "submission-intake" / "src" / "submission_intake"))
from archive import validate_document
from document_intelligence import DocumentExtractor
from normalization import normalize_documents
from submission_brief import build_submission_brief
folder = Path("sample-documents") / "nordmarsch-inputs"
documents = [validate_document(p.name, p.read_bytes()) for p in sorted(folder.iterdir())
             if p.suffix in (".docx", ".xlsx")]
assert len(documents) == 5
extractor = DocumentExtractor(None, None)
assert extractor._client is None
extractions = [extractor.extract(document) for document in documents]
normalized = normalize_documents(documents, submission_id="VOICE-REAL")
alternate = []
for p in sorted(folder.iterdir()):
    if p.suffix not in (".docx", ".xlsx"):
        continue
    content = p.read_bytes()
    if p.suffix in (".docx", ".xlsx"):
        output = BytesIO()
        with ZipFile(BytesIO(content)) as original, ZipFile(output, "w") as modified:
            for name in original.namelist():
                part = original.read(name)
                if name.endswith(".xml"):
                    root = ET.fromstring(part)
                    for node in root.iter():
                        if node.tag.endswith("}t") and node.text:
                            node.text = node.text.replace("Weserstein", "Harbour").replace("2026", "2032").replace("2027", "2033")
                            node.text = node.text.replace("7 December", "2 November").replace("11 December", "9 November").replace("18 December", "16 November")
                            node.text = node.text.replace("B9999MRB2701401", "B4444ALT3300001")
                    part = ET.tostring(root, encoding="utf-8", xml_declaration=True)
                modified.writestr(name, part)
        content = output.getvalue()
    alternate.append(validate_document(p.name.replace("Weserstein", "Harbour"), content))
alternate_normalized = normalize_documents(alternate, submission_id="OTHER-TREATY")
print(json.dumps({"brief": build_submission_brief(normalized, extractions, submission_id="VOICE-REAL"), "terms": normalized["treatyTerms"],
    "otherBrief": build_submission_brief(alternate_normalized, [extractor.extract(doc) for doc in alternate], submission_id="OTHER-TREATY"),
    "otherTerms": alternate_normalized["treatyTerms"]}))
`;
  const execution = spawnSync(existsSync(interpreter) ? resolve(interpreter) : "python", ["-c", script], {
    encoding: "utf8", maxBuffer: 2 * 1024 * 1024, timeout: 30_000,
  });
  if (execution.error || execution.status !== 0) throw new Error(`Offline native fixture generation failed: ${execution.error ?? execution.stderr}`);
  const generated = JSON.parse(execution.stdout);
  brief = { ...generated.brief, status: "briefReady" };
  nativeTerms = generated.terms;
  otherBrief = { ...generated.otherBrief, status: "briefReady" };
  otherTerms = generated.otherTerms;
}, 35_000);
const context = () => ({ submissionId: "VOICE-REAL", brief: structuredClone(brief), searchStatus: "ready",
  metadata: { subject: "Weserstein renewal", broker: "Wharfside Re Brokers Ltd", sender: "broker@example.test",
    programme: "Weserstein Agri", attachmentCount: 5 } });
function tools(current = context()) {
  const getContext = vi.fn(() => current);
  const search = vi.fn(async () => [{ content: "168 consecutive hours for flood",
    fileName: "Weserstein Agri 2027 - Broker Slip.docx", locator: "table 2, row 9" }]);
  return { ...createVoiceTools(getContext, search), getContext, search, current };
}

describe("source-grounded voice instructions", () => {
  it("hydrates Key terms from actual Office terms and brief rather than seeded UI overrides", () => {
    const details = deriveSlipDetails(nativeTerms, undefined, undefined, undefined, brief);
    expect(details).toMatchObject({ submission: "2026-12-07", quote: "2026-12-11", firmOrder: "2026-12-18",
      inception: "2027-01-01", expiry: "2027-12-31", coverMonths: 12, basis: "losses occurring during",
      gnpi: 320, priorGnpi: 296, minimumPct: .9, instalments: 4, paymentDays: 60, adjustmentDays: 90, brokerage: .1 });
    expect(details.cedent).toContain("Weserstein Versicherung AG");
    expect(details.paymentDates).toEqual(["2027-01-01", "2027-04-01", "2027-07-01", "2027-10-01"]);
    expect(details.clauses.some(clause => clause.id === "CL-REG-001")).toBe(true);
    expect(details.perils).toContain("river and flash flood");
    expect(details.perils).toContain("heavy rain");
    expect(details.perils).not.toContain("river");
    expect(details.perils).not.toContain("as original");
    expect(deriveSlipDetails(nativeTerms).instalments).toBeUndefined();
  });
  it("gives voice the same injected clock, weekday deadlines and relative days as Key terms", async () => {
      let now = new Date("2026-12-07T12:00:00Z");
      const current = context();
      const instructions = buildVoiceInstructions(current, now);
      for (const fact of ['"today":"2026-12-07"', "Friday 11 December 2026", "Friday 18 December 2026", '"quoteDaysUntil":4']) {
        expect(instructions).toContain(fact);
      }
      const { execute } = createVoiceTools(() => current, vi.fn(), { getNow: () => now });
      const result = await execute("get_terms", { topic: "deadlines" });
      expect(result.data).toMatchObject({ today: "2026-12-07", quoteDaysUntil: 4, firmOrderDaysUntil: 11 });
      expect(result.spoken).toContain("Friday 11 December 2026, in 4 days");
      expect(result.spoken).toContain("Friday 18 December 2026, in 11 days");
      now = new Date("2026-12-11T12:00:00Z");
      expect((await execute("get_terms", { topic: "deadlines" })).spoken).toContain("due today");
      now = new Date("2026-12-12T12:00:00Z");
      expect((await execute("get_terms", { topic: "deadlines" })).spoken).toContain("overdue by 1 day");
  });
  it("parses a different native slip into a brief, timeline and voice deadlines without demo facts", async () => {
    const parsed = await parseSlip({ currentTerms: otherTerms });
    expect(otherTerms.umr).toBe("B4444ALT3300001");
    expect(otherBrief.umr).toBe("B4444ALT3300001");
    expect(parsed.terms.find(term => term.label === "Period")?.value).toBe("2033-01-01 \u2013 2033-12-31");
    expect(otherBrief.dates).toMatchObject({ submission: "2032-11-02", quoteDeadline: "2032-11-09",
      firmOrderDeadline: "2032-11-16", inception: "2033-01-01", expiry: "2033-12-31" });
    const now = new Date(2032, 10, 5, 12);
    const details = deriveSlipDetails(otherTerms, undefined, undefined, undefined, otherBrief);
    const timeline = timelineGeometry(details, now);
    expect(timeline.due).toBe("quote due in 4 days");
    const positions = timeline.events.map(event => event.position);
    expect(positions.every((value, i) => !i || value > positions[i - 1])).toBe(true);
    const current = { ...context(), brief: otherBrief, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    const instructions = buildVoiceInstructions(current, now);
    expect(instructions).toContain("B4444ALT3300001");
    expect(instructions).not.toContain("B9999MRB2701401");
    expect(instructions).not.toContain("Weserstein");
    const { execute } = createVoiceTools(() => current, vi.fn(), { getNow: () => now });
    expect((await execute("get_terms", { topic: "deadlines" })).data.quoteDaysUntil).toBe(4);
  });
  it("omits unavailable deadline points and still speaks the available deadline", async () => {
    const current = context();
    delete current.brief.dates.quoteDeadline;
    delete current.brief.dates.firmOrderDeadline;
    const details = deriveSlipDetails({ ...nativeTerms, quoteDeadline: undefined, firmOrderDate: undefined },
      undefined, undefined, undefined, current.brief);
    const timeline = timelineGeometry(details, new Date("2026-12-07T12:00:00Z"));
    expect(timeline.due).toBe("Quote deadline not reported");
    expect(timeline.events.filter(event => event.position !== undefined).map(event => event.label))
      .toEqual(["Submission", "Inception", "Expiry"]);
    current.brief.dates.firmOrderDeadline = "2026-12-18";
    const { execute } = createVoiceTools(() => current, vi.fn(), { getNow: () => new Date("2026-12-07T12:00:00Z") });
    const output = await execute("get_terms", { topic: "deadlines" });
    expect(output.spoken).toContain("Friday 18 December 2026, in 11 days");
    expect(output.spoken).not.toContain("11 December");
  });
  it("supports the supplied layer count and non-demo catastrophe return periods", async () => {
    const current = context();
    current.brief.layers.push({ ...current.brief.layers[3], name: "Layer 5" });
    current.brief.catModel.oep.push({ returnPeriod: 300, blended: 140e6 });
    const { execute } = tools(current);
    expect((await execute("get_layer", { layer: 5 })).data.name).toBe("Layer 5");
    expect((await execute("get_cat_model", { metric: "OEP", return_period: 300 })).data.curves.OEP)
      .toEqual([{ returnPeriod: 300, blended: 140e6, modelA: null, modelB: null }]);
  });
  it("includes the real programme facts and all essential categories below 1500 total tokens", () => {
    const current = context(), before = structuredClone(current), instructions = buildVoiceInstructions(current);
    expect(instructions).toBe(buildVoiceInstructions(current));
    expect(current).toEqual(before);
    expect(instructions).not.toContain("Charlotte Waltson");
    for (const fact of ["Alpenkreuz Re", "AI assistant", "two short sentences", unavailable,
      "search_submission", "end_conversation", "no preceding goodbye", "B9999MRB2701401",
      "195000000", "175000000", "14520000", "14930000", "-2.7", "86500000", "119500000",
      "2026-12-11", "2026-12-18", "320000000", "168", "72", "100%", "0.1",
      "Programme:", "Dates:", "Totals:", "Layer 4:", "Terms:", "OEP:", "Loss headline:"]) {
      expect(instructions, fact).toContain(fact);
    }
    expect(getEncoding("cl100k_base").encode(instructions).length).toBeLessThan(1500);
  });
  it("uses intake metadata only while processing, even if stale financial data is present", () => {
    const current = context();
    current.brief.status = "processing";
    const instructions = buildVoiceInstructions(current);
    for (const fact of ["Weserstein renewal", "broker@example.test", "Wharfside", "processing"]) expect(instructions).toContain(fact);
    for (const fact of ["B9999MRB2701401", "195000000", "14520000", "86500000", "Layer 4:"]) expect(instructions).not.toContain(fact);
  });
  it("bounds adversarially large context without truncating the rules or emitting partial JSON", () => {
    const current = context();
    current.brief.dates.note = "untrusted ".repeat(10_000);
    current.brief.programme.name = "long name ".repeat(5000);
    current.brief.terms.reinstatements = "long wording ".repeat(5000);
    current.brief.lossHistory.missingYears = Array.from({ length: 5000 }, (_, i) => i);
    const instructions = buildVoiceInstructions(current);
    expect(getEncoding("cl100k_base").encode(instructions).length).toBeLessThan(1500);
    expect(instructions).toContain(unavailable);
    for (const line of instructions.split("\n").filter(line => /^(Programme|Dates|Totals|Layer \d|Terms|OEP|Loss headline): /.test(line))) {
      expect(() => JSON.parse(line.slice(line.indexOf(": ") + 2))).not.toThrow();
    }
  });
});

describe("pure voice tool execution", () => {
  it("returns authoritative overview totals and correct programme ROL", async () => {
    const { execute } = tools();
    const output = await execute("get_programme_overview", {});
    expect(output.status).toBe("ready");
    expect(output.data).toMatchObject({ umr: "B9999MRB2701401", parties: { broker: "Wharfside Re Brokers Ltd" },
      dates: { quoteDeadline: "2026-12-11", firmOrderDeadline: "2026-12-18" },
      totals: { limit: 195e6, expiringLimit: 175e6, depositPremium: 14.52e6, expiringPremium: 14.93e6,
        premiumChangePct: -2.7, gnpi: 320e6 } });
    expect(output.data.totals.programmeRol * 100).toBeCloseTo(7.4, 1);
    expect(output.data.totals.expiringProgrammeRol * 100).toBeCloseTo(8.5, 1);
    expect(output.spoken).toContain("euros 195 million");
  });
  it("shares the slip model algorithm and layer details, not a separate seeded calculation", async () => {
    const { execute } = tools();
    const outputs = await Promise.all([1, 2, 3, 4].map(layer => execute("get_layer", { layer })));
    expect(outputs.map(output => output.data.modelStatus)).toEqual(["Working", "Exposed", "Mid", "Remote"]);
    expect(outputs[3].data).toMatchObject({ limit: 90e6, attachment: 120e6, expiringLimit: 70e6,
      expiringPremium: 2.03e6, reinstatementCount: 1, maxAggregate: 180e6 });
    expect(outputs[0].data.expectedLoss).toBe(3.62e6);
    expect(outputs[0].data.sourceRefs[0].fileName).toContain("Broker Slip.docx");
  });
  it("reconciles the programme bridge and optional per-layer comparisons", async () => {
    const { execute } = tools();
    const output = await execute("compare_to_expiring", {});
    expect(output.data.premiumChangePct).toBe(-2.7);
    expect(output.data.bridge.map(step => step.value)).toEqual([-300000, -300000, -300000, -70000, 560000]);
    expect(output.data.bridge.at(-1).to).toBe(14.52e6);
    expect(output.data.bridgeResidual).toBe(0);
    expect(output.data.rateSavings).toBe(970000);
    expect(output.data.limitEffect).toBe(560000);
    const top = await execute("compare_to_expiring", { layer: 4 });
    expect(top.data.premiumChangePct).toBe(24.1);
  });
  it("prefers authoritative totals and anchors the reused bridge to them", async () => {
    const current = context();
    Object.assign(current.brief.totals, { depositPremium: 16e6, expiringPremium: 15e6, premiumChangePct: 6.7 });
    current.brief.layers[0].expiringPremium = 5e6;
    const { execute } = tools(current);
    const output = await execute("compare_to_expiring", {});
    expect(output.data.depositPremium).toBe(16e6);
    expect(output.data.expiringPremium).toBe(15e6);
    expect(output.data.premiumChangePct).toBe(6.7);
    expect(output.data.bridge[0].from).toBe(15e6);
    expect(output.data.bridgeResidual).toBe(1.41e6);
    const layer = await execute("get_layer", { layer: 1 });
    expect(layer.data.expiringPremium).toBe(5e6);
    expect(layer.data.premiumChangePct).toBe(-10);
  });
  it("filters actual OEP/AEP results and includes model figures in base units", async () => {
    const { execute } = tools();
    const hundred = await execute("get_cat_model", { metric: "OEP", return_period: 100 });
    expect(hundred.data.curves).toEqual({ OEP: [{ returnPeriod: 100, blended: 86.5e6, modelA: 85e6, modelB: 88e6 }] });
    expect(hundred.spoken).toContain("euros 86.5 million");
    expect((await execute("get_cat_model", { metric: "OEP", return_period: 250 })).data.curves.OEP[0].blended).toBe(119.5e6);
    expect(Object.keys((await execute("get_cat_model", {})).data.curves)).toEqual(["OEP", "AEP"]);
    expect((await execute("get_cat_model", { metric: "AEP", return_period: 25 })).data.curves.AEP[0].blended)
      .toBe(brief.catModel.aep.find(point => point.returnPeriod === 25).blended);
  });
  it("preserves missing loss years and development, filtering by calendar years", async () => {
    const { execute } = tools();
    const all = await execute("get_loss_history", {});
    expect(all.data.missingYears).toEqual([2020]);
    expect(all.data.triangles.incurred.find(row => row.accidentYear === 2020).latest).toBeNull();
    expect(all.data.headline.grossIncurred).toBe(Math.max(...brief.lossHistory.events.map(event => event.grossIncurredIndexed)));
    expect(all.unavailable).toContain("triangles.incurred.4.latest");
    const recent = await execute("get_loss_history", { years: 2 });
    expect(recent.data.triangles.incurred.map(row => row.accidentYear)).toEqual([2024, 2025]);
    expect(recent.data.events.every(event => event.accidentYear >= 2024)).toBe(true);
  });
  it("exposes all seven terms topics directly from brief evidence", async () => {
    const { execute } = tools();
    const hours = await execute("get_terms", { topic: "hours_clause" });
    expect(hours.data.hours).toContainEqual({ peril: "flood", hours: 168 });
    expect(hours.data.hours.filter(row => row.peril !== "flood").every(row => row.hours === 72)).toBe(true);
    const reinstatements = await execute("get_terms", { topic: "reinstatements" });
    expect(reinstatements.data).toMatchObject({ count: 1, additionalPremiumRate: 1 });
    const payment = await execute("get_terms", { topic: "premium_payment" });
    expect(payment.data).toMatchObject({ minimumDepositRate: 0.9, minimumDeposit: 13.07e6, gnpi: 320e6 });
    expect(payment.data.payment).toContain("four equal quarterly instalments");
    expect((await execute("get_terms", { topic: "territory" })).data.territory).toBe(brief.programme.territory);
    expect((await execute("get_terms", { topic: "exclusions" })).data.wording).toContain("excluded");
    expect((await execute("get_terms", { topic: "deadlines" })).data.quoteDeadline).toBe("2026-12-11");
    expect((await execute("get_terms", { topic: "brokerage" })).data.brokerage).toBe(0.1);
  });
  it("uses only the current submission, top three non-reference search sources", async () => {
    const instance = tools();
    const output = await instance.execute("search_submission", { query: "flood hours clause" });
    expect(instance.search).toHaveBeenCalledExactlyOnceWith("VOICE-REAL", "flood hours clause", 3, false);
    expect(output.data.hits[0]).toEqual({ content: "168 consecutive hours for flood",
      fileName: "Weserstein Agri 2027 - Broker Slip.docx", locator: "table 2, row 9" });
    expect(output.spoken).toContain(output.data.hits[0].fileName);
    instance.current.submissionId = "OTHER";
    await instance.execute("search_submission", { query: "sanctions" });
    expect(instance.search).toHaveBeenLastCalledWith("OTHER", "sanctions", 3, false);
  });
  it("trims search hits, preserves locators, and surfaces search failures or malformed sources", async () => {
    const instance = tools();
    instance.search.mockResolvedValue(Array.from({ length: 5 }, () => ({
      snippet: "source ".repeat(400), fileName: "actual.docx", locator: "table 1",
    })));
    const output = await instance.execute("search_submission", { query: "wording" });
    expect(output.data.hits).toHaveLength(3);
    expect(output.data.hits[0].content).toHaveLength(1500);
    instance.search.mockRejectedValue(new Error("Search failed"));
    await expect(instance.execute("search_submission", { query: "wording" })).rejects.toThrow("Search failed");
    instance.search.mockResolvedValue([{ content: "no source" }]);
    await expect(instance.execute("search_submission", { query: "wording" })).rejects.toThrow("source");
    instance.search.mockResolvedValue([]);
    expect(await instance.execute("search_submission", { query: "wording" })).toMatchObject({ status: "unavailable", spoken: unavailable });
  });
  it("gates all factual tools while processing but always permits ending", async () => {
    const instance = tools({ ...context(), brief: { status: "processing" } });
    for (const [name, args] of [["get_programme_overview", {}], ["get_layer", { layer: 1 }],
      ["compare_to_expiring", {}], ["get_cat_model", {}], ["get_loss_history", {}],
      ["get_terms", { topic: "brokerage" }], ["search_submission", { query: "wording" }]]) {
      expect(await instance.execute(name, args)).toEqual({ status: "processing" });
    }
    expect(instance.search).not.toHaveBeenCalled();
    expect(await instance.execute("end_conversation", { reason: "Caller finished" })).toEqual({ ok: true });
    const offline = createVoiceTools(() => { throw new Error("No context needed"); }, async () => []);
    expect(await offline.execute("end_conversation", {})).toEqual({ ok: true });
  });
  it("refreshes readiness for each call and handles indexing and failed search distinctly", async () => {
    const instance = tools();
    instance.current.searchStatus = "indexing";
    expect(await instance.execute("search_submission", { query: "wording" })).toEqual({ status: "indexing" });
    expect((await instance.execute("get_layer", { layer: 1 })).status).toBe("ready");
    instance.current.searchStatus = "failed";
    expect(await instance.execute("search_submission", { query: "wording" })).toEqual({ status: "failed", spoken: unavailable });
    expect(instance.search).not.toHaveBeenCalled();
    instance.current.searchStatus = "ready";
    expect((await instance.execute("search_submission", { query: "wording" })).status).toBe("ready");
  });
  it("never fabricates missing facts, prior terms, totals, model outputs or explicit zeroes", async () => {
    const instance = tools({ submissionId: "EMPTY", brief: { status: "briefReady" }, searchStatus: "ready" });
    for (const [name, args] of [["get_programme_overview", {}], ["get_layer", { layer: 1 }],
      ["compare_to_expiring", {}], ["get_cat_model", {}], ["get_loss_history", {}],
      ["get_terms", { topic: "brokerage" }]]) {
      const output = await instance.execute(name, args);
      expect(output.status).toBe("unavailable");
      expect(output.spoken).toBe(unavailable);
      expect(output.unavailable.length).toBeGreaterThan(0);
      expect(JSON.stringify(output)).not.toMatch(/B9999|195000000|14520000/);
    }
    instance.current.brief = structuredClone(brief);
    instance.current.brief.layers[0].depositPremium = 0;
    expect((await instance.execute("get_layer", { layer: 1 })).data.depositPremium).toBe(0);
    instance.current.brief.layers[0].limit = null;
    instance.current.brief.layers[0].expiringPremium = null;
    const partial = await instance.execute("get_layer", { layer: 1 });
    expect(partial.data.limit).toBeNull();
    expect(partial.data.modelStatus).toBeNull();
    expect(partial.unavailable).toContain("limit");
    expect(partial.data.expiringPremium).toBeNull();
  });
  it("validates every tool strictly and prevents argument-based submission override", async () => {
    const instance = tools();
    const invalid = [["get_programme_overview", { submissionId: "OTHER" }], ["get_layer", { layer: "1" }],
      ["get_layer", { layer: 0 }], ["get_layer", { layer: 1.5 }],
      ["get_layer", {}], ["compare_to_expiring", { layer: null }], ["get_cat_model", { return_period: 0 }],
      ["get_cat_model", { metric: "oep" }], ["get_loss_history", { years: 0 }], ["get_loss_history", { years: 1.5 }],
      ["get_terms", { topic: "sanctions" }], ["search_submission", { query: " " }],
      ["search_submission", { query: "x".repeat(1001) }], ["search_submission", { query: "wording", includeReference: true }],
      ["end_conversation", { reason: "x".repeat(201) }], ["end_conversation", { goodbye: true }],
      ["get_programme_overview", null], ["get_programme_overview", []]];
    for (const [name, args] of invalid) await expect(instance.execute(name, args)).rejects.toThrow("Invalid arguments");
    await expect(instance.execute("unknown", {})).rejects.toThrow("Unknown voice tool");
    expect(instance.getContext).not.toHaveBeenCalled();
    expect(instance.search).not.toHaveBeenCalled();
  });
  it("does not mutate context, arguments or schemas and snapshots across async boundaries", async () => {
    const current = context(), before = structuredClone(current), args = { layer: 4 };
    const instance = tools(current);
    const pending = instance.execute("get_layer", args);
    args.layer = 1;
    const output = await pending;
    expect(output.data.layer).toBe(4);
    expect(current).toEqual(before);
    output.data.sourceRefs[0].fileName = "mutated";
    expect(current).toEqual(before);
    instance.schemas.find(schema => schema.name === "get_layer").parameters.properties.layer.minimum = 0;
    await expect(instance.execute("get_layer", { layer: 0 })).rejects.toThrow("Invalid arguments");
    expect(tools().schemas.find(schema => schema.name === "get_layer").parameters.properties.layer.minimum).toBe(1);
  });
  it("checks abort before/after search without misusing the native docRoles position", async () => {
    const instance = tools(), controller = new AbortController();
    controller.abort();
    await expect(instance.execute("search_submission", { query: "wording" }, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(instance.search).not.toHaveBeenCalled();
    const inFlight = new AbortController();
    instance.search.mockImplementation(async () => { inFlight.abort(); return []; });
    await expect(instance.execute("search_submission", { query: "wording" }, { signal: inFlight.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(instance.search.mock.lastCall).toEqual(["VOICE-REAL", "wording", 3, false]);
  });
  it("exposes eight independent function schemas and shares the Node-compatible calculation export", () => {
    expect(tools().schemas).toHaveLength(8);
    expect(tools().schemas.every(schema => schema.type === "function" && schema.parameters.additionalProperties === false)).toBe(true);
    const data = { layers: brief.layers.map(row => ({ name: row.name, limit: row.limit / 1e6,
      attachment: row.attachment / 1e6, deposit: row.depositPremium / 1e6, rate: row.rateOnLine,
      reinstatements: row.reinstatements, prior: { limit: row.expiringLimit / 1e6,
        attachment: row.expiringAttachment / 1e6, rate: row.expiringRateOnLine } })), retention: 15 };
    expect(deriveSlip(data).deposit).toBeCloseTo(14.52);
    expect(deriveSlip(data).expiringDeposit).toBeCloseTo(14.93);
  });
});
