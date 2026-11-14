import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { heatmapColour } from "./triangleChartHelpers";
import { largestYear, parseLossTriangles, triangleFindings } from "./parseLossTriangles";

const workbook = readFileSync(join("sample-documents", "nordmarsch-inputs", "Weserstein Agri 2027 - Cat Loss Triangles.xlsx"));
const seed = JSON.parse(readFileSync(join("sample-documents", "nordmarsch-inputs", "nordmarsch-seed-data", "23_current_2027_loss_history_from_intake.json"), "utf8"));
function file(bytes: Uint8Array = workbook) {
  const blob = new Blob([new Uint8Array(bytes)]);
  Object.defineProperty(blob, "arrayBuffer", { value: async () => new Uint8Array(bytes).buffer });
  return blob;
}

describe("parseLossTriangles", () => {
  it("parses the actual Weserstein workbook, keeping all years and future cells", async () => {
    const data = await parseLossTriangles(file());
    expect(data.ages).toEqual([12,24,36,48,60,72,84,96,108,120]);
    expect(data.incurred.map(row => row.accidentYear)).toEqual([2016,2017,2018,2019,2020,2021,2022,2023,2024,2025]);
    expect(data.incurred[0].cumulative).toEqual([24.8,29.1,30.4,30.8,31,31,31,31,31,31]);
    expect(data.incurred[4]).toEqual({ accidentYear: 2020, cumulative: null, status: "missing" });
    expect(data.incurred[5].cumulative).toEqual([78.4,99.7,108.1,110.9,112,null,null,null,null,null]);
    expect(data.paid[5].cumulative?.[0]).toBe(47);
    expect(data.incurred[8].cumulative?.slice(0, 2)).toEqual([53.6,63]);
    expect(data.incurred[9].cumulative).toEqual([26,null,null,null,null,null,null,null,null,null]);
    expect(data.events.find(event => event.accidentYear === 2021)).toMatchObject({
      event: "Flood Bernd", dateOfLoss: "2021-07-14", grossIndexed: 96, accountShares: { Nordmarsch: 14.5 },
    });
    expect(largestYear(data)).toBe(2021);
    expect(triangleFindings(data)).toEqual(["AY 2020 missing", "2021 Flood Bernd +43% 12\u219260m", "2024 +17.5% 12\u219224m"]);
  });
  it("prefers seed data, converts EUR to millions once, and agrees with the workbook", async () => {
    const data = await parseLossTriangles(file(new Uint8Array([0])), seed);
    const uploaded = await parseLossTriangles(file());
    expect(data.incurred).toEqual(uploaded.incurred);
    expect(data.paid).toEqual(uploaded.paid);
    const amounts = (events: typeof data.events) => events.map(({ accidentYear, grossIndexed, accountShares }) =>
      ({ accidentYear, grossIndexed, shares: Object.values(accountShares ?? {}) }));
    expect(amounts(data.events)).toEqual(amounts(uploaded.events));
    expect(data.units).toBe("EUR m");
  });
  it("preserves other key-account shares and reads valuation and indexing years from source", async () => {
    const source = structuredClone(seed);
    source.valuationDate = "2031-06-30";
    source.events[0].keyAccountShareIndexed = { "KA-HARBOUR": 4e6, "KA-COAST": 2e6 };
    const structured = await parseLossTriangles(undefined, source);
    expect(structured.valuationDate).toBe("2031-06-30");
    expect(structured.events[0].accountShares).toEqual({ "KA-HARBOUR": 4, "KA-COAST": 2 });
    const files = unzipSync(workbook);
    for (const name of Object.keys(files).filter(name => name.endsWith(".xml"))) {
      files[name] = strToU8(strFromU8(files[name]).replace(/Nordmarsch/g, "Harbour")
        .replace(/2027/g, "2033").replace(/31 Dec 2025/g, "30 Jun 2031"));
    }
    const uploaded = await parseLossTriangles(file(zipSync(files)));
    expect(uploaded.valuationDate).toBe("30 Jun 2031");
    expect(uploaded.events.find(event => event.accidentYear === 2021)?.accountShares).toEqual({ Harbour: 14.5 });
  });
  it("inserts a noted missing year even when its empty row has been removed", async () => {
    const files = unzipSync(workbook);
    for (const name of Object.keys(files).filter(name => /^xl\/worksheets\/.*\.xml$/.test(name))) {
      files[name] = strToU8(strFromU8(files[name]).replace(/<row\b[^>]*>[\s\S]*?<\/row>/g, row =>
        /<v>2020<\/v>/.test(row) ? "" : row));
    }
    const data = await parseLossTriangles(file(zipSync(files)));
    expect(data.incurred).toHaveLength(10);
    expect(data.incurred.find(row => row.accidentYear === 2020)?.status).toBe("missing");
  });
  it("treats a reported zero as data and an empty row as missing", async () => {
    const source = structuredClone(seed);
    source.incurredTriangle[0].cumulative[0] = 0;
    source.incurredTriangle[1].cumulative = [];
    const data = await parseLossTriangles(undefined, source);
    expect(data.incurred[0].cumulative?.[0]).toBe(0);
    expect(data.incurred[1].status).toBe("missing");
    expect(data.missingYears).toContain(2017);
    expect(data.paid[1].status).toBe("reported");
  });
  it("reports invalid sources instead of showing invented charts", async () => {
    await expect(parseLossTriangles(file(new Uint8Array([1, 2])))).rejects.toThrow("XLSX");
    await expect(parseLossTriangles(undefined, { ...seed, currency: "GBP" })).rejects.toThrow("Only EUR");
    await expect(parseLossTriangles(undefined, { ...seed, developmentAgesMonths: [24, 12] })).rejects.toThrow("increasing");
  });
  it("uses a log scale and text colours with at least 4.5:1 contrast", () => {
    for (const value of [0, 1, 15.2, 24.8, 63, 112]) {
      const style = heatmapColour(value, 112);
      const channels = style.background.match(/\d+/g)!.map(Number).map(v => {
        const c = v / 255;
        return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
      });
      const luminance = channels.reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
      const ratio = style.color === "#ffffff" ? 1.05 / (luminance + .05) : (luminance + .05) / .05;
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
  });
});
