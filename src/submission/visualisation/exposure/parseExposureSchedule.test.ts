import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { csvRows, exposureFindings, parseExposureSchedule } from "./parseExposureSchedule";
import { exposureColour, exposureColours, exposureGroup, GERMANY_STATES, statePath, treemapGroups } from "./geometry";

const workbook = readFileSync(join("sample-documents", "nordmarsch-inputs", "Weserstein Agri 2027 - Exposure Schedule.xlsx"));
export function fixtureFile(bytes: Uint8Array = workbook) {
  const blob = new Blob([new Uint8Array(bytes)]);
  Object.defineProperty(blob, "arrayBuffer", { value: async () => new Uint8Array(bytes).buffer });
  return blob;
}
function changedWorkbook(part: string, change: (xml: string) => string) {
  const files = unzipSync(workbook);
  files[part] = strToU8(change(strFromU8(files[part])));
  return fixtureFile(zipSync(files));
}

describe("exposure schedule actual XLSX", () => {
  it("parses seven states and excludes totals and footer blocks", async () => {
    const data = await parseExposureSchedule(fixtureFile());
    expect(data.states).toHaveLength(7);
    expect(data.linesOfBusiness).toHaveLength(28);
    expect(data.accountStates).toHaveLength(7);
    expect(data.priorTotal).toBe(61500);
    expect(data.currentTotal).toBe(65200);
    expect(data.change).toBeCloseTo(0.0601626);
    expect(data.warnings).toEqual([]);
    expect(data.states.map(row => row.state)).not.toContain("Total");
  });

  it("computes NRW +8.9% and Nordmarsch NRW +48.8% from TIV rather than cached change", async () => {
    const data = await parseExposureSchedule(changedWorkbook("xl/worksheets/sheet2.xml", xml =>
      xml.replace(/(<c r="E5"[^>]*>)[\s\S]*?<\/c>/, '$1<v>0</v></c>')));
    expect(data.states.find(row => row.state === "North Rhine-Westphalia")).toMatchObject({ priorTiv: 12400, currentTiv: 13500 });
    expect(data.states.find(row => row.state === "North Rhine-Westphalia")!.change * 100).toBeCloseTo(8.8709677);
    expect(data.accountStates.find(row => row.state === "North Rhine-Westphalia")).toMatchObject({ priorTiv: 1620, currentTiv: 2410 });
    expect(data.accountStates.find(row => row.state === "North Rhine-Westphalia")!.change * 100).toBeCloseTo(48.765432);
  });

  it("reads twelve descending PD+BI sites, preserves warnings and counts 38 missing geocodes", async () => {
    const data = await parseExposureSchedule(fixtureFile());
    expect(data.sites).toHaveLength(12);
    expect(data.sites[0]).toMatchObject({
      id: "NMA-001", pd: 560, bi: 180, total: 740, floodZone: 3, geocoding: "Postcode centroid",
      postcodeCentroid: true, approximate: true, coordinateSource: "state-centroid", state: "North Rhine-Westphalia",
    });
    expect(data.sites.map(row => row.total)).toEqual([...data.sites.map(row => row.total)].sort((a, b) => b - a));
    expect(data.sites.some(row => ["Other", "BI"].includes(row.id))).toBe(false);
    expect(data.missingGeocodes).toBe(38);
    expect(data.linesOfBusiness.find(row => row.state === "Lower Saxony" && row.lob.startsWith("Greenhouses"))).toMatchObject({
      priorTiv: 1848, currentTiv: 2534,
      status: "Greenhouse TIV +37%: new glasshouse capacity; hail resistance class not provided",
    });
  });

  it("finds the top-site block by title when moved down 30 sparse Excel rows", async () => {
    const moved = changedWorkbook("xl/worksheets/sheet4.xml", xml => xml.replace(/<row\b[^>]*>[\s\S]*?<\/row>/g, row => {
      const index = Number(row.match(/\br="(\d+)"/)?.[1]);
      return index >= 14 ? row.replace(/\br="(\d+)"/, `r="${index + 30}"`)
        .replace(/\br="([A-Z]+)(\d+)"/g, (_, letters: string, n: string) => `r="${letters}${Number(n) + 30}"`) : row;
    }));
    const data = await parseExposureSchedule(moved);
    expect(data.sites).toHaveLength(12);
    expect(data.sites[0].total).toBe(740);
    expect(data.missingGeocodes).toBe(38);
  });

  it("computes findings rather than hard-coding the exemplar results", async () => {
    const data = await parseExposureSchedule(fixtureFile());
    expect(exposureFindings(data)).toEqual([
      "Largest state change: North Rhine-Westphalia +8.9%.",
      "Largest LoB change: Greenhouses and horticulture, Lower Saxony +37%.",
      "38 Nordmarsch locations not geocoded.",
    ]);
    data.states[0].change = 0.9;
    data.missingGeocodes = 2;
    expect(exposureFindings(data)[0]).toContain("Lower Saxony +90.0%");
    expect(exposureFindings(data)[2]).toContain("2 Nordmarsch");
  });

  it("derives account, years and site identifiers from a different workbook", async () => {
    const files = unzipSync(workbook);
    for (const name of Object.keys(files).filter(name => name.endsWith(".xml"))) {
      files[name] = strToU8(strFromU8(files[name]).replace(/Nordmarsch/g, "Harbour")
        .replace(/NMA-/g, "HBR-").replace(/\b2026\b/g, "2032").replace(/\b2027\b/g, "2033"));
    }
    const data = await parseExposureSchedule(fixtureFile(zipSync(files)));
    expect(data).toMatchObject({ accountName: "Harbour", priorYear: 2032, currentYear: 2033,
      priorTotal: 61500, currentTotal: 65200 });
    expect(data.sites).toHaveLength(12);
    expect(data.sites[0].id).toBe("HBR-001");
    expect(exposureFindings(data)[2]).toBe("38 Harbour locations not geocoded.");
  });

  it("uses optional CSV coordinates without upgrading postcode precision", async () => {
    const data = await parseExposureSchedule(fixtureFile(),
      '\uFEFFsite_id,latitude,longitude,note\r\nNMA-001,51.83,6.24,"Rhine port, approximate"\r\nNMA-002,53.14,8.21,"Street ""level"""');
    expect(data.sites[0]).toMatchObject({ latitude: 51.83, longitude: 6.24, coordinateSource: "csv", approximate: true, postcodeCentroid: true });
    expect(data.sites[1]).toMatchObject({ latitude: 53.14, longitude: 8.21, coordinateSource: "csv", approximate: false });
    expect(data.sites[2].coordinateSource).toBe("state-centroid");
  });

  it("rejects invalid CSV positions and warns about duplicates rather than silently plotting them", async () => {
    const data = await parseExposureSchedule(fixtureFile(),
      "id,lat,lon\nNMA-001,0,0\nNMA-002,53.1,8.2\nNMA-002,53.2,8.3\nNMA-003,,7.1");
    expect(data.sites[0].coordinateSource).toBe("state-centroid");
    expect(data.sites[1]).toMatchObject({ latitude: 53.2, longitude: 8.3 });
    expect(data.sites[2].coordinateSource).toBe("state-centroid");
    expect(data.warnings).toHaveLength(3);
    expect(data.warnings.join(" ")).toContain("Duplicate");
  });

  it("handles quoted CSV newlines and rejects incomplete CSV schemas", async () => {
    expect(csvRows('id,lat,lon,note\nNMA-001,51,7,"two\nlines, quoted"')).toEqual([
      ["id", "lat", "lon", "note"], ["NMA-001", "51", "7", "two\nlines, quoted"],
    ]);
    expect(() => csvRows('id,lat,lon\n"unterminated')).toThrow("unclosed");
    await expect(parseExposureSchedule(fixtureFile(), "id,x,y\nNMA-001,51,7")).rejects.toThrow("site_id, latitude and longitude");
  });

  it("reports unsupported formats, missing sheets/blocks and invalid numeric cells", async () => {
    const csv = fixtureFile();
    Object.defineProperty(csv, "name", { value: "exposure.csv" });
    await expect(parseExposureSchedule(csv)).rejects.toThrow("requires an XLSX");
    await expect(parseExposureSchedule(fixtureFile(new Uint8Array([1, 2, 3])))).rejects.toThrow("XLSX");
    await expect(parseExposureSchedule(changedWorkbook("xl/workbook.xml", xml => xml.replace('name="TIV by State"', 'name="Wrong sheet"')))).rejects.toThrow('worksheet "TIV by State"');
    await expect(parseExposureSchedule(changedWorkbook("xl/sharedStrings.xml", xml => xml.replace("Top sites by TIV 2027", "Unrelated sites")))).rejects.toThrow("block is missing");
    await expect(parseExposureSchedule(changedWorkbook("xl/worksheets/sheet2.xml", xml => xml.replace("<v>16800</v>", "<v>-1</v>")))).rejects.toThrow("invalid Lower Saxony TIV 2026");
  });
});

describe("offline geometry and treemap", () => {
  it("ships 16 real federal-state geometries with closed rings", () => {
    expect(GERMANY_STATES).toHaveLength(16);
    expect(new Set(GERMANY_STATES.map(feature => feature.properties.iso)).size).toBe(16);
    for (const feature of GERMANY_STATES) {
      const polygons = feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
      for (const polygon of polygons) for (const ring of polygon) {
        expect(ring.length).toBeGreaterThanOrEqual(4);
        expect(ring[0]).toEqual(ring[ring.length - 1]);
      }
      expect(statePath(feature)).toMatch(/^M/);
      expect(statePath(feature)).not.toMatch(/NaN|undefined/);
    }
  });

  it("maps combined states to one value without inventing state allocations", async () => {
    const data = await parseExposureSchedule(fixtureFile());
    expect(exposureGroup("Brandenburg", data.states)).toBe(exposureGroup("Saxony-Anhalt", data.states));
    expect(exposureGroup("Brandenburg", data.states)?.currentTiv).toBe(5500);
    expect(exposureGroup("Hamburg", data.states)?.state).toBe("Other states");
    expect(exposureGroup("Bavaria", data.states)?.currentTiv).toBe(9000);
    expect(exposureColour(0.089, 13500, 18100, "change")).toBe("#a65518");
  });

  it("makes every LoB tile area proportional to TIV within its state group", async () => {
    const data = await parseExposureSchedule(fixtureFile());
    const groups = treemapGroups(data.linesOfBusiness);
    expect(groups).toHaveLength(7);
    const tiles = groups.flatMap(group => group.tiles);
    expect(tiles).toHaveLength(28);
    for (const tile of tiles) {
      expect(tile.width * tile.height / (1000 * 640)).toBeCloseTo(tile.row.currentTiv / data.currentTotal, 8);
      expect(tile.width).toBeGreaterThan(0);
      expect(tile.height).toBeGreaterThan(0);
      expect(tile.x + tile.width).toBeLessThanOrEqual(1000.00001);
      expect(tile.y + tile.height).toBeLessThanOrEqual(640.00001);
    }
    expect(tiles.reduce((sum, tile) => sum + tile.width * tile.height, 0)).toBeCloseTo(640000);
  });

  it("keeps all text/background palette pairs above WCAG AA 4.5:1", () => {
    const luminance = (hex: string) => hex.match(/[0-9a-f]{2}/gi)!.map(value => parseInt(value, 16) / 255)
      .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
      .reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
    for (const [foreground, background] of [
      ["#26394d", "#ffffff"], ["#526174", "#ffffff"], ["#85400f", "#ffffff"],
      ["#ffffff", "#234f80"], ["#182b3d", "#ffffff"], ["#26394d", "#f0f4f8"],
      ["#75390d", "#ffecd7"], ["#42505f", "#edf0f3"], ["#61401f", "#fff6eb"],
      ...[0, .015, .03, .045, .06, .075, .08, .37].map(change => {
        const { color, background } = exposureColours(change, 0, 1, "change");
        return [color, background];
      }),
    ]) {
      const values = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
      expect((values[1] + .05) / (values[0] + .05)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
