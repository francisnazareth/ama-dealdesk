import { readWorkbook, sheetDataRows } from "../readWorkbook";

export interface ExposureState {
  state: string;
  priorTiv: number;
  currentTiv: number;
  change: number;
}

export interface ExposureLoB extends ExposureState {
  lob: string;
  status: string;
}

export interface ExposureSite {
  id: string;
  type: string;
  location: string;
  state: string;
  pd: number;
  bi: number;
  total: number;
  floodZone: number | null;
  geocoding: string;
  note: string;
  latitude: number;
  longitude: number;
  coordinateSource: "csv" | "state-centroid";
  approximate: boolean;
  postcodeCentroid: boolean;
}

export interface ExposureData {
  states: ExposureState[];
  linesOfBusiness: ExposureLoB[];
  accountName: string;
  priorYear: number;
  currentYear: number;
  accountStates: ExposureState[];
  sites: ExposureSite[];
  priorTotal: number;
  currentTotal: number;
  change: number;
  missingGeocodes: number;
  warnings: string[];
}

// Display anchors only: never substitute these approximate positions for risk geocodes.
export const STATE_CENTROIDS: Record<string, [number, number]> = {
  "Lower Saxony": [52.75, 9.2],
  "North Rhine-Westphalia": [51.5, 7.5],
  "Schleswig-Holstein": [54.2, 9.8],
  "Mecklenburg-Western Pomerania": [53.8, 12.4],
  Bavaria: [48.9, 11.4],
  "Saxony-Anhalt": [52, 11.6],
  Brandenburg: [52.4, 13.8],
  "Saxony-Anhalt and Brandenburg": [52.2, 12.7],
  "Other states": [50.5, 9.8],
};

const percentageChange = (before: number, after: number) => before ? after / before - 1 : 0;
const numberCell = (value: string | undefined, field: string) => {
  if (!value?.trim()) throw new Error(`Exposure schedule: missing ${field}.`);
  const parsed = Number(value.replace(/,/g, "").trim());
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`Exposure schedule: invalid ${field}.`);
  return parsed;
};

function requiredSheet(sheets: Map<string, string[][]>, name: string) {
  const sheet = [...sheets].find(([key]) => key.trim().toLowerCase() === name.toLowerCase())?.[1];
  if (!sheet) throw new Error(`Exposure schedule: worksheet "${name}" is missing.`);
  return sheet;
}

function column(header: string[], pattern: RegExp, label: string) {
  const index = header.findIndex(cell => pattern.test(cell?.trim() ?? ""));
  if (index < 0) throw new Error(`Exposure schedule: missing ${label} column.`);
  return index;
}

function stateRows(sheet: string[][], priorYear: number, currentYear: number): ExposureState[] {
  const header = sheet[2] ?? [];
  const before = column(header, new RegExp(`^TIV ${priorYear}\\b`, "i"), `TIV ${priorYear}`);
  const after = column(header, new RegExp(`^TIV ${currentYear}\\b`, "i"), `TIV ${currentYear}`);
  const rows = sheetDataRows(sheet).filter(row => !/^(?:note|source|footer)\b/i.test(row[0]));
  if (!rows.length) throw new Error("Exposure schedule: no state exposures found.");
  return rows.map(row => {
    const priorTiv = numberCell(row[before], `${row[0]} TIV ${priorYear}`);
    const currentTiv = numberCell(row[after], `${row[0]} TIV ${currentYear}`);
    return { state: row[0].trim(), priorTiv, currentTiv, change: percentageChange(priorTiv, currentTiv) };
  });
}

/** A small RFC-4180 reader, including quoted commas, escaped quotes and CRLF. */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '"') {
      if (quoted && source[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === "," && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && source[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = []; cell = "";
    } else cell += ch;
  }
  if (quoted) throw new Error("Exposure geocodes CSV contains an unclosed quoted field.");
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function geocodes(text: string | undefined, warnings: string[]) {
  const result = new Map<string, [number, number]>();
  if (!text?.trim()) return result;
  const [header = [], ...rows] = csvRows(text);
  const normalized = header.map(cell => cell.toLowerCase().replace(/[\s_-]/g, ""));
  const id = normalized.findIndex(cell => ["siteid", "id"].includes(cell));
  const lat = normalized.findIndex(cell => ["latitude", "lat"].includes(cell));
  const lon = normalized.findIndex(cell => ["longitude", "lon", "lng", "long"].includes(cell));
  if ([id, lat, lon].some(index => index < 0)) throw new Error("Exposure geocodes CSV needs site_id, latitude and longitude columns.");
  for (const row of rows) {
    const latitude = Number(row[lat]), longitude = Number(row[lon]);
    // This German schedule should not silently plot 0,0 or transposed coordinates.
    if (!row[id] || !row[lat] || !row[lon] || !Number.isFinite(latitude) || !Number.isFinite(longitude)
      || latitude < 47 || latitude > 56 || longitude < 5 || longitude > 16) {
      warnings.push(`Ignored invalid coordinates for ${row[id] || "unnamed site"}; using an approximate state anchor.`);
      continue;
    }
    const key = row[id].toUpperCase();
    if (result.has(key)) warnings.push(`Duplicate coordinates for ${key}; the last valid row is used.`);
    result.set(key, [latitude, longitude]);
  }
  return result;
}

export async function parseExposureSchedule(file: Blob, geocodesCsv?: string): Promise<ExposureData> {
  const name = "name" in file ? String(file.name) : "";
  if (name && !/\.xlsx$/i.test(name)) throw new Error("Exposure preview requires an XLSX workbook.");
  const sheets = await readWorkbook(file);
  const stateSheet = requiredSheet(sheets, "TIV by State");
  const years = [...new Set((stateSheet[2] ?? []).flatMap(cell => {
    const match = /^TIV (\d{4})\b/i.exec(cell.trim());
    return match ? [Number(match[1])] : [];
  }))].sort((a, b) => a - b);
  if (years.length !== 2) throw new Error("Exposure schedule: expected two distinct TIV comparison years.");
  const [priorYear, currentYear] = years;
  const states = stateRows(stateSheet, priorYear, currentYear);
  const lobSheet = requiredSheet(sheets, "TIV by State and LoB");
  const header = lobSheet[2] ?? [];
  const before = column(header, new RegExp(`^TIV ${priorYear}\\b`, "i"), `TIV ${priorYear}`);
  const after = column(header, new RegExp(`^TIV ${currentYear}\\b`, "i"), `TIV ${currentYear}`);
  const lob = column(header, /^Line of business$/i, "Line of business");
  const status = column(header, /^Data status$/i, "Data status");
  const linesOfBusiness = sheetDataRows(lobSheet).filter(row => states.some(state => state.state === row[0])).map(row => {
    const priorTiv = numberCell(row[before], `${row[0]} ${row[lob]} TIV ${priorYear}`);
    const currentTiv = numberCell(row[after], `${row[0]} ${row[lob]} TIV ${currentYear}`);
    return { state: row[0].trim(), lob: row[lob], status: row[status] || "Not provided",
      priorTiv, currentTiv, change: percentageChange(priorTiv, currentTiv) };
  });
  if (!linesOfBusiness.length) throw new Error("Exposure schedule: no state / line of business detail found.");
  const accounts = [...sheets].filter(([name]) => /^Key Account\s*-\s*\S/i.test(name.trim()));
  if (accounts.length !== 1) throw new Error("Exposure schedule: expected exactly one Key Account worksheet.");
  const [accountSheetName, accountSheet] = accounts[0];
  const accountName = accountSheetName.replace(/^Key Account\s*-\s*/i, "").trim();
  const accountStates = stateRows(accountSheet, priorYear, currentYear);
  const title = new RegExp(`^Top sites by TIV ${currentYear}\\b`, "i");
  const titleRow = accountSheet.findIndex(row => row?.some(cell => title.test(cell?.trim() ?? "")));
  if (titleRow < 0) throw new Error(`Exposure schedule: "Top sites by TIV ${currentYear}" block is missing.`);
  const siteHeaderRow = accountSheet.findIndex((row, i) => i > titleRow && /^Site ID$/i.test(row?.[0]?.trim() ?? ""));
  if (siteHeaderRow < 0) throw new Error("Exposure schedule: top-site headers are missing.");
  const siteHeader = accountSheet[siteHeaderRow];
  const siteColumns = {
    type: column(siteHeader, /^Site type$/i, "Site type"),
    location: column(siteHeader, /^Location$/i, "Location"),
    pd: column(siteHeader, /^Property damage TIV$/i, "Property damage TIV"),
    bi: column(siteHeader, /^Business interruption TIV$/i, "Business interruption TIV"),
    zone: column(siteHeader, /^Flood zone$/i, "Flood zone"),
    geocoding: column(siteHeader, /^Geocoding$/i, "Geocoding"),
    note: siteHeader.findIndex(cell => /^Note$/i.test(cell)),
  };
  const warnings: string[] = [];
  const coordinates = geocodes(geocodesCsv, warnings);
  const block = sheetDataRows(accountSheet, siteHeaderRow + 1);
  const missingGeocodes = block.reduce((sum, row) => sum + Number(row[siteColumns.geocoding]?.match(/(\d+)\s+locations?\s+not\s+geocoded/i)?.[1] ?? 0), 0);
  const sites = block.filter(row => row[0]?.trim() && !/^(?:other|bi)$|^(?:note|source|footer)\b/i.test(row[0].trim())).map(row => {
    const id = row[0].trim();
    const location = row[siteColumns.location] ?? "";
    const state = Object.keys(STATE_CENTROIDS).find(key => key !== "Other states" && location.includes(key)) ?? "Other states";
    const coordinate = coordinates.get(id.toUpperCase());
    const [latitude, longitude] = coordinate ?? STATE_CENTROIDS[state];
    const pd = numberCell(row[siteColumns.pd], `${id} property damage`);
    const bi = numberCell(row[siteColumns.bi], `${id} business interruption`);
    const geocoding = row[siteColumns.geocoding] || "Not provided";
    const postcodeCentroid = /postcode/i.test(geocoding);
    return { id, type: row[siteColumns.type] || "", location, state, pd, bi, total: pd + bi,
      floodZone: Number(row[siteColumns.zone]?.match(/[1-4]/)?.[0]) || null, geocoding,
      note: row[siteColumns.note] || "", latitude, longitude,
      coordinateSource: coordinate ? "csv" as const : "state-centroid" as const,
      approximate: !coordinate || postcodeCentroid, postcodeCentroid };
  }).sort((a, b) => b.total - a.total);
  if (!sites.length) throw new Error(`Exposure schedule: no ${accountName} top sites found.`);
  const priorTotal = states.reduce((sum, row) => sum + row.priorTiv, 0);
  const currentTotal = states.reduce((sum, row) => sum + row.currentTiv, 0);
  if (!currentTotal) throw new Error(`Exposure schedule: no positive ${currentYear} exposure found.`);
  for (const state of states) {
    const detail = linesOfBusiness.filter(row => row.state === state.state).reduce((sum, row) => sum + row.currentTiv, 0);
    if (Math.abs(detail - state.currentTiv) > 0.01) warnings.push(`${state.state}: state and LoB totals do not reconcile.`);
  }
  return { states, linesOfBusiness, accountName, priorYear, currentYear, accountStates, sites, priorTotal, currentTotal,
    change: percentageChange(priorTotal, currentTotal), missingGeocodes, warnings };
}

export function exposureFindings(data: ExposureData): string[] {
  const state = [...data.states].sort((a, b) => b.change - a.change)[0];
  const lob = [...data.linesOfBusiness].sort((a, b) => b.change - a.change)[0];
  return [
    ...(state ? [`Largest state change: ${state.state} +${(state.change * 100).toFixed(1)}%.`] : []),
    ...(lob ? [`Largest LoB change: ${lob.lob}, ${lob.state} +${(lob.change * 100).toFixed(0)}%.`] : []),
    `${data.missingGeocodes} ${data.accountName} locations not geocoded.`,
  ];
}
