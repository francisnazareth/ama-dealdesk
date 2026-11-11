import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  CAT_MODEL_VIEWS, CatModelVisualisation, catModelFindings, catModelProvenance, parseCatModel, type CatModelData,
} from "./CatModelVisualisation";
import type { ProgrammeLayer } from "../types";

const workbook = readFileSync(join("sample-documents", "nordmarsch-inputs", "Weserstein Agri 2027 - Cat Model Outputs.xlsx"));
function file(bytes: Uint8Array = workbook) {
  const blob = new Blob([new Uint8Array(bytes)]);
  Object.defineProperty(blob, "arrayBuffer", { value: async () => new Uint8Array(bytes).buffer });
  return blob;
}
function changedXml(transform: (xml: string, name: string) => string) {
  const entries = unzipSync(workbook);
  for (const name of Object.keys(entries).filter(name => name.endsWith(".xml"))) {
    entries[name] = strToU8(transform(strFromU8(entries[name]), name));
  }
  return file(zipSync(entries));
}

let data: CatModelData;
beforeAll(async () => { data = await parseCatModel(file()); });

describe("catastrophe model workbook", () => {
  it("parses the actual EP columns and blend input without converting millions twice", () => {
    expect(data.ep).toHaveLength(10);
    expect(data.ep.find(row => row.returnPeriod === 100)).toEqual({
      returnPeriod: 100, probability: .01, oepA: 85, oepB: 88, oepBlended: 86.5,
      aepA: 88, aepB: 91, aepBlended: 89.5,
    });
    expect(data.ep.find(row => row.returnPeriod === 250)?.oepBlended).toBe(119.5);
    expect(data.blendWeight).toBe(.5);
  });
  it("retains reported AAL total last, per-peril basis and all layer probabilities", () => {
    expect(data.aal.at(-1)).toEqual(data.aalTotal);
    expect(data.aalTotal.blended).toBe(11.5);
    expect(data.aal.find(row => row.peril === "Hail")).toMatchObject({
      a: 4.4, b: 5, blended: 4.7, modelBBasis: expect.stringContaining("generic glass"),
    });
    expect(data.layers).toEqual([
      { name: "Layer 1", limit: 15, attachment: 15, exhaustion: 30 },
      { name: "Layer 2", limit: 30, attachment: 30, exhaustion: 60 },
      { name: "Layer 3", limit: 60, attachment: 60, exhaustion: 120 },
      { name: "Layer 4", limit: 90, attachment: 120, exhaustion: 210 },
    ]);
    expect(data.layerLossCost[0]).toMatchObject({
      elA: 3.38, elB: 3.86, elBlended: 3.62, lossOnLine: .24133333333333334,
      pAttachA: .3894, pAttachB: .4292, pExhaustA: .1231, pExhaustB: .1459,
    });
  });
  it("retains vendor/version/run/date provenance and explicit BI evidence", () => {
    expect(data.modelA).toMatchObject({ version: "23.1.4", runId: "VA-WSVAGR-2027-0057", date: expect.stringMatching(/^2026-\d\d-\d\d$/) });
    expect(data.modelB).toMatchObject({ version: "11.0.2", runId: "VB-WSVAGR-2027-0021" });
    expect(catModelProvenance(data)).toContain(data.modelA.vendor);
    expect(catModelProvenance(data)).toContain(data.modelB.runId);
    expect(catModelProvenance(data)).toContain("Blend weight on A: 50%");
    expect(data.readme.some(row => row.includes("does not model business interruption"))).toBe(true);
    expect(data.modelBExcludesBi).toBe(true);
  });
  it("combines both EP findings into one of three chips, placing 119.5 below the Layer 4 attachment", () => {
    const findings = catModelFindings(data);
    expect(findings).toEqual([
      "1-in-100 OEP €86.5m reaches Layer 3; 1-in-250 OEP €119.5m reaches Layer 3, just under Layer 4 attachment €120m",
      "Largest model gap: Hail A €4.4m / B €5m",
      "Model B excludes BI",
    ]);
    expect(catModelFindings({ ...data, modelBExcludesBi: false })).not.toContain("Model B excludes BI");
  });
  it("cross-checks every slip limit/attachment, independent of display names or order", () => {
    expect(catModelFindings(data, [...data.layers].reverse().map(layer => ({ ...layer, name: "Renamed" }))))
      .not.toContain("Model layers differ from slip");
    for (const key of ["limit", "attachment"] as const) {
      const slip = structuredClone(data.layers);
      slip[3][key] += 1;
      const findings = catModelFindings(data, slip);
      expect(findings).toHaveLength(4);
      expect(findings.at(-1)).toBe("Model layers differ from slip");
      expect(findings).toContain("Model B excludes BI");
    }
    expect(catModelFindings(data, data.layers.slice(0, 3))).toContain("Model layers differ from slip");
    expect(catModelFindings(data, [])).not.toContain("Model layers differ from slip");
  });
  it("uses slip layer boundaries to classify EP findings, including attachment equality", () => {
    const slip: ProgrammeLayer[] = [{ name: "Slip upper", limit: 100, attachment: 80, exhaustion: 180 }];
    expect(catModelFindings(data, slip)[0]).toContain("reaches Slip upper");
    const boundary = { ...data, ep: data.ep.map(row => row.returnPeriod === 250 ? { ...row, oepBlended: 120 } : row) };
    expect(catModelFindings(boundary)[0]).toBe("1-in-100 OEP €86.5m reaches Layer 3; 1-in-250 OEP €120m reaches Layer 4");
  });
  it("combines only available EP points without an empty separator or invented return period", () => {
    const only250 = { ...data, ep: data.ep.filter(row => row.returnPeriod === 250) };
    expect(catModelFindings(only250)[0]).toBe("1-in-250 OEP €119.5m reaches Layer 3, just under Layer 4 attachment €120m");
    const noExamplePoints = { ...data, ep: data.ep.filter(row => ![100, 250].includes(row.returnPeriod)) };
    expect(catModelFindings(noExamplePoints)).toEqual([
      "Largest model gap: Hail A €4.4m / B €5m",
      "Model B excludes BI",
    ]);
  });
  it("preserves Excel indices when rows are omitted and reads weight K4, not a shifted row", async () => {
    const parsed = await parseCatModel(changedXml(xml => xml.replace(/<row\b[^>]*\br="2"[^>]*>[\s\S]*?<\/row>/g, "")));
    expect(parsed.ep).toEqual(data.ep);
    expect(parsed.blendWeight).toBe(.5);
  });
  it("never recomputes reported blends from a changed workbook input", async () => {
    const parsed = await parseCatModel(changedXml((xml, name) => name === "xl/worksheets/sheet3.xml"
      ? xml.replace(/(<c\b[^>]*\br="K4"[^>]*>[\s\S]*?<v>)[^<]*(<\/v>)/, "$10.75$2") : xml));
    expect(parsed.blendWeight).toBe(.75);
    expect(parsed.ep.find(row => row.returnPeriod === 100)?.oepBlended).toBe(86.5);
  });
  it("uses README or basis evidence for BI exclusion rather than always seeding the warning", async () => {
    const readmeOnly = await parseCatModel(changedXml((xml, name) =>
      name === "xl/worksheets/sheet2.xml" ? xml.replace(/<row\b[^>]*\br="13"[^>]*>[\s\S]*?<\/row>/g, "")
        : name === "xl/sharedStrings.xml" ? xml.replace(/property damage only/g, "property") : xml));
    expect(readmeOnly.modelBExcludesBi).toBe(true);
    const noEvidence = await parseCatModel(changedXml((xml, name) =>
      name === "xl/worksheets/sheet1.xml" ? xml.replace(/<row\b[^>]*\br="12"[^>]*>[\s\S]*?<\/row>/g, "")
        : name === "xl/worksheets/sheet2.xml" ? xml.replace(/<row\b[^>]*\br="13"[^>]*>[\s\S]*?<\/row>/g, "")
          : name === "xl/sharedStrings.xml" ? xml.replace(/property damage only/g, "property") : xml));
    expect(noEvidence.modelBExcludesBi).toBe(false);
    expect(catModelFindings(noEvidence)).not.toContain("Model B excludes BI");
  });
  it("preserves an explicitly reported zero and rejects a missing blend weight", async () => {
    const zero = await parseCatModel(changedXml((xml, name) => name === "xl/worksheets/sheet3.xml"
      ? xml.replace(/(<c\b[^>]*\br="C9"[^>]*>[\s\S]*?<v>)[^<]*(<\/v>)/, "$10$2") : xml));
    expect(zero.ep.find(row => row.returnPeriod === 100)?.oepA).toBe(0);
    await expect(parseCatModel(changedXml((xml, name) => name === "xl/worksheets/sheet3.xml"
      ? xml.replace(/<c\b[^>]*\br="K4"[^>]*>[\s\S]*?<\/c>/, "") : xml))).rejects.toThrow("OEP and AEP!K4");
  });
  it("rejects unavailable/invalid workbooks and missing numeric data instead of inventing losses", async () => {
    await expect(parseCatModel(file(new Uint8Array()))).rejects.toThrow("not available");
    await expect(parseCatModel(file(new Uint8Array([1, 2])))).rejects.toThrow("XLSX");
    await expect(parseCatModel(changedXml((xml, name) => name === "xl/workbook.xml"
      ? xml.replace('name="Layer Loss Cost"', 'name="Missing"') : xml))).rejects.toThrow("Missing catastrophe model sheet");
    await expect(parseCatModel(changedXml((xml, name) => name === "xl/worksheets/sheet3.xml"
      ? xml.replace(/<c\b[^>]*\br="C9"[^>]*>[\s\S]*?<\/c>/, "") : xml))).rejects.toThrow("Missing catastrophe model value");
  });
});

describe("CatModelVisualisation", () => {
  const rendered: { root: Root; element: HTMLDivElement }[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    for (const { root, element } of rendered.splice(0)) {
      act(() => root.unmount());
      element.remove();
    }
  });
  function render(view = "ep", compact = false, slipLayers?: ProgrammeLayer[]) {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const root = createRoot(element);
    rendered.push({ root, element });
    act(() => root.render(<CatModelVisualisation data={data} view={view} compact={compact} slipLayers={slipLayers} />));
    return element;
  }
  it("exports exactly the three full views and renders a 200px compact logarithmic blended OEP chart", () => {
    expect(CAT_MODEL_VIEWS.map(view => view.value)).toEqual(["ep", "layers", "aal"]);
    const element = render("ep", true);
    expect(element.querySelector("svg")?.getAttribute("height")).toBe("200");
    expect(element.querySelector("svg")?.getAttribute("aria-label")).toContain("logarithmic");
    expect(element.querySelectorAll(".cat-model-line")).toHaveLength(1);
    expect(element.querySelectorAll(".cat-model-band")).toHaveLength(5);
    expect(element.querySelectorAll("button")).toHaveLength(0);
    const circles = [...element.querySelectorAll<SVGCircleElement>(".cat-model-hit")];
    const points = [0, 1, 2, 5].map(i => Number(circles[i].getAttribute("cx")));
    expect((points[1] - points[0]) / (points[3] - points[0])).toBeCloseTo(Math.log(5 / 2) / Math.log(100 / 2));
    expect(element.querySelectorAll("dialog, footer, [role=tablist]")).toHaveLength(0);
  });
  it("shows all model values on keyboard focus, changes OEP/AEP and dismisses tooltips", () => {
    const element = render();
    expect(element.querySelectorAll(".cat-model-line")).toHaveLength(3);
    const point = element.querySelector<SVGGElement>('[tabindex="0"][aria-label^="1-in-100 "]')!;
    act(() => point.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    expect(element.querySelector('[role="tooltip"]')?.textContent).toBe("1-in-100 OEP: A €85m; B €88m; blended €86.5m");
    expect(point.getAttribute("aria-describedby")).toBe(element.querySelector('[role="tooltip"]')?.id);
    act(() => point.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(element.querySelector(".cat-model-tooltip-visible")).toBeNull();
    act(() => [...element.querySelectorAll("button")].find(button => button.textContent === "AEP")!.click());
    const aep = element.querySelector<SVGGElement>('[tabindex="0"][aria-label^="1-in-100 "]')!;
    act(() => aep.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    expect(element.querySelector('[role="tooltip"]')?.textContent).toBe("1-in-100 AEP: A €88m; B €91m; blended €89.5m");
  });
  it.each([250, 420])("keeps the compact chart at measured %ipx width without a minimum-width canvas", width => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
    const element = render("ep", true);
    expect(element.querySelector("svg")?.getAttribute("viewBox")).toBe(`0 0 ${width} 200`);
    const points = [...element.querySelectorAll<SVGCircleElement>(".cat-model-hit")];
    expect(Math.max(...points.map(point => Number(point.getAttribute("cx"))))).toBeLessThan(width);
  });
  it("renders paired layer bars, blend markers, loss-on-line and reciprocal probabilities", () => {
    const element = render("layers");
    expect(element.querySelectorAll(".cat-model-bar-a")).toHaveLength(4);
    expect(element.querySelectorAll(".cat-model-bar-b")).toHaveLength(4);
    expect(element.querySelectorAll(".cat-model-blend-tick")).toHaveLength(4);
    expect(element.textContent).toContain("Blended EL €3.62m · LoL 24.1%");
    expect(element.textContent).toContain("Attachment — A 1 in 2.568 years; B 1 in 2.33 years");
    expect(element.textContent).toContain("Exhaustion — A 1 in");
  });
  it("sorts peril bars by reported blended AAL and exposes Model B basis on focus", () => {
    const element = render("aal");
    expect(element.querySelectorAll(".cat-model-bar-a")).toHaveLength(6);
    const first = element.querySelector<SVGGElement>(".cat-model-bar-group")!;
    expect(first.getAttribute("aria-label")).toMatch(/^Hail:/);
    act(() => first.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    expect(element.querySelector('[role="tooltip"]')?.textContent).toContain("generic glass vulnerability");
    expect(element.textContent).toContain("blended €11.5m");
  });
  it("derives bands from the parsed slip and renders the exact mismatch warning", () => {
    const slip = [{ name: "Slip primary", limit: 40, attachment: 10, exhaustion: 50 }];
    const element = render("ep", false, slip);
    expect(element.querySelectorAll(".cat-model-band")).toHaveLength(2);
    expect(element.querySelector(".cat-model-band:last-of-type")?.textContent ?? element.textContent).toContain("Slip primary");
    expect(element.querySelector(".cat-model-mismatch")?.textContent).toBe("Model layers differ from slip");
  });
  it("keeps all text and warning colours above 4.5:1 on their light backgrounds", () => {
    const luminance = (hex: string) => hex.match(/\w\w/g)!.map(ch => {
      const value = parseInt(ch, 16) / 255;
      return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    }).reduce((sum, channel, i) => sum + channel * [.2126, .7152, .0722][i], 0);
    for (const [foreground, background] of [
      ["26364a", "ffffff"], ["526174", "ffffff"], ["34465b", "e7edf3"],
      ["a32121", "fff0ef"], ["ffffff", "245c8d"],
    ]) {
      const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
      expect((values[0] + .05) / (values[1] + .05)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
