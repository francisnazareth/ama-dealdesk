import { workbookSheets as readSheets, sheetDataRows } from "../visualisation/readWorkbook";

export type TriangleRow = {
  accidentYear: number;
  cumulative: (number | null)[] | null;
  status: "reported" | "missing";
};
export type TriangleData = {
  ages: number[];
  incurred: TriangleRow[];
  paid: TriangleRow[];
  missingYears: number[];
  valuationDate?: string;
  events: {
    accidentYear: number;
    event: string;
    dateOfLoss: string;
    peril: string;
    grossIndexed: number;
    accountShares?: Record<string, number>;
  }[];
  units: "EUR m";
};

type RecordValue = Record<string, unknown>;
function record(value: unknown): RecordValue {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Expected a loss-history object.");
  }
  return value as RecordValue;
}
function numeric(value: unknown, label: string): number {
  if (value === null || value === undefined || value === "" ||
      !["number", "string"].includes(typeof value)) throw new Error(`${label} is missing or invalid.`);
  const result = Number(value);
  if (!Number.isFinite(result) || result < 0) throw new Error(`${label} must be a non-negative number.`);
  return result;
}
function yearNumber(value: unknown): number {
  const year = numeric(value, "Accident year");
  if (!Number.isInteger(year) || year < 1900 || year > 2200) throw new Error("Invalid accident year.");
  return year;
}
function normalise(
  ages: number[], incurred: TriangleRow[], paid: TriangleRow[],
  missing: number[], events: TriangleData["events"], valuationDate?: string,
): TriangleData {
  if (!ages.length || ages.some((age, i) => age <= 0 || !Number.isInteger(age) || (i > 0 && age <= ages[i - 1]))) {
    throw new Error("Development ages must be increasing positive months.");
  }
  for (const rows of [incurred, paid]) {
    if (!rows.length) throw new Error("Both incurred and paid triangles are required.");
    if (new Set(rows.map(row => row.accidentYear)).size !== rows.length) throw new Error("Duplicate accident year.");
  }
  const years = [...new Set([...incurred, ...paid].map(row => row.accidentYear).concat(missing))].sort((a, b) => a - b);
  const missingYears = [...new Set(missing.concat([...incurred, ...paid].filter(row => row.status === "missing").map(row => row.accidentYear)))].sort((a, b) => a - b);
  const align = (rows: TriangleRow[]): TriangleRow[] => years.map(accidentYear => {
    const row = rows.find(item => item.accidentYear === accidentYear);
    if (!row || row.status === "missing" || missing.includes(accidentYear)) {
      if (!missingYears.includes(accidentYear)) missingYears.push(accidentYear);
      return { accidentYear, status: "missing", cumulative: null };
    }
    if (!row.cumulative || row.cumulative.length > ages.length) throw new Error(`Invalid development values for ${accidentYear}.`);
    return { ...row, cumulative: ages.map((_, i) => row.cumulative?.[i] ?? null) };
  });
  const alignedIncurred = align(incurred);
  const alignedPaid = align(paid);
  return {
    ages,
    incurred: alignedIncurred,
    paid: alignedPaid,
    missingYears: missingYears.sort((a, b) => a - b), events, valuationDate, units: "EUR m",
  };
}

function fromLossHistory(source: unknown): TriangleData {
  const seed = record(source);
  if (String(seed.docType).toLowerCase().replace(/[\s_-]/g, "") !== "losshistory") throw new Error("Expected a LossHistory document.");
  if (seed.currency !== undefined && seed.currency !== "EUR") throw new Error("Only EUR loss histories can be visualised.");
  if (!Array.isArray(seed.developmentAgesMonths) || !Array.isArray(seed.events) ||
      !Array.isArray(seed.missingAccidentYears)) throw new Error("The loss-history document is incomplete.");
  const rows = (value: unknown): TriangleRow[] => {
    if (!Array.isArray(value)) throw new Error("The loss-history triangle is missing.");
    return value.map(value => {
      const row = record(value);
      const cumulative = row.cumulative;
      if (cumulative !== null && !Array.isArray(cumulative)) throw new Error("Invalid cumulative loss series.");
      const values = Array.isArray(cumulative) ? cumulative.map(v => v === null ? null : numeric(v, "Cumulative loss") / 1e6) : null;
      return {
        accidentYear: yearNumber(row.accidentYear),
        cumulative: values,
        status: row.status === "missing" || !values?.some(v => v !== null) ? "missing" : "reported",
      };
    });
  };
  return normalise(
    seed.developmentAgesMonths.map(v => numeric(v, "Development age")), rows(seed.incurredTriangle), rows(seed.paidTriangle),
    seed.missingAccidentYears.map(yearNumber),
    seed.events.map(value => {
      const event = record(value);
      const shares = event.keyAccountShareIndexed === undefined ? undefined : record(event.keyAccountShareIndexed);
      return {
        accidentYear: yearNumber(event.accidentYear), event: String(event.event ?? ""),
        dateOfLoss: String(event.dateOfLoss ?? ""), peril: String(event.peril ?? ""),
        grossIndexed: numeric(event.grossIncurredIndexed, "Gross indexed loss") / 1e6,
        ...(shares ? { accountShares: Object.fromEntries(Object.entries(shares).map(([account, amount]) =>
          [account, numeric(amount, `${account} share`) / 1e6])) } : {}),
      };
    }), typeof seed.valuationDate === "string" ? seed.valuationDate : undefined,
  );
}

function fromWorkbook(bytes: ArrayBuffer): TriangleData {
  const sheets = readSheets(bytes);
  const triangle = (name: string) => {
    const sheet = sheets.get(name);
    if (!sheet) throw new Error(`Missing sheet: ${name}.`);
    const header = sheet[2] ?? [];
    if (!/^accident year$/i.test(header[0]?.trim())) throw new Error(`${name}: expected headers on row 3.`);
    const ageColumns = header.flatMap((label, column) => {
      const match = label.trim().match(/^(\d+)m$/i);
      return match ? [{ column, age: Number(match[1]) }] : [];
    });
    const missing = [...(sheet[1]?.join(" ") ?? "").matchAll(/AY\s+(\d{4})\s+data to follow/gi)].map(match => Number(match[1]));
    const rows: TriangleRow[] = sheetDataRows(sheet).map(row => {
      const values = ageColumns.map(({ column }) => !row[column]?.trim() ? null : numeric(row[column], `${name} loss`));
      return { accidentYear: yearNumber(row[0]), cumulative: values, status: values.some(v => v !== null) ? "reported" : "missing" };
    });
    return { ages: ageColumns.map(item => item.age), rows, missing };
  };
  const incurred = triangle("Incurred Triangle");
  const paid = triangle("Paid Triangle");
  if (incurred.ages.join() !== paid.ages.join()) throw new Error("Incurred and paid development ages do not match.");
  const eventsSheet = sheets.get("Event Listing");
  if (!eventsSheet) throw new Error("Missing sheet: Event Listing.");
  const header = (eventsSheet[2] ?? []).map(label => label.toLowerCase().trim());
  const column = (label: string | RegExp) => {
    const index = header.findIndex(cell => typeof label === "string" ? cell === label : label.test(cell));
    if (index < 0) throw new Error(`Event Listing: missing ${label} column.`);
    return index;
  };
  const year = column("year"), event = column("event"), date = column("date of loss"), peril = column("peril");
  const gross = column(/^gross incurred \(\d{4} indexed\)$/);
  const shares = (eventsSheet[2] ?? []).flatMap((label, column) => {
    const match = /^of which (.+?) \(indexed\)$/i.exec(label.trim());
    return match ? [{ account: match[1], column }] : [];
  });
  const missing = [...incurred.missing, ...paid.missing];
  const events = sheetDataRows(eventsSheet).filter(row => !(missing.includes(Number(row[year])) &&
    (!row[gross]?.trim() || !Number.isFinite(Number(row[gross]))))).map(row => ({
    accidentYear: yearNumber(row[year]), event: row[event] ?? "", dateOfLoss: dateText(row[date] ?? ""),
    peril: row[peril] ?? "", grossIndexed: numeric(row[gross], "Gross indexed loss"),
    accountShares: Object.fromEntries(shares.filter(share => row[share.column]?.trim()).map(share =>
      [share.account, numeric(row[share.column], `${share.account} share`)])),
  }));
  const valuationDate = sheets.get("Incurred Triangle")?.[1]?.join(" ")
    .match(/\bValuation\s+(\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]+\s+\d{4})/i)?.[1];
  return normalise(incurred.ages, incurred.rows, paid.rows, [...incurred.missing, ...paid.missing], events, valuationDate);
}

function dateText(value: string) {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return value;
  return new Date(Date.UTC(1899, 11, 30) + Number(value) * 86400000).toISOString().slice(0, 10);
}

export async function parseLossTriangles(file?: Blob, lossHistory?: unknown): Promise<TriangleData> {
  if (lossHistory !== undefined) return fromLossHistory(lossHistory);
  if (!file?.size) throw new Error("The loss-triangle workbook is not available for preview.");
  const bytes = await file.arrayBuffer();
  if (new Uint8Array(bytes)[0] !== 0x50 || new Uint8Array(bytes)[1] !== 0x4b) {
    throw new Error("Triangle preview requires an XLSX workbook with incurred, paid and event sheets. XLS/CSV uploads remain available on the File tab.");
  }
  return fromWorkbook(bytes);
}

export function yearLabel(data: TriangleData, year: number): string {
  const events = data.events.filter(event => event.accidentYear === year);
  const largest = events.reduce<TriangleData["events"][number] | undefined>((best, event) =>
    !best || event.grossIndexed > best.grossIndexed ? event : best, undefined);
  return `${year}${largest ? ` ${largest.event}` : ""}`;
}

export function largestYear(data: TriangleData): number {
  const ultimate = (row: TriangleRow) => [...(row.cumulative ?? [])].reverse().find(value => value !== null) ?? 0;
  return [...data.incurred].filter(row => row.status === "reported")
    .sort((a, b) => ultimate(b) - ultimate(a))[0]?.accidentYear
    ?? data.incurred[0].accidentYear;
}

export function triangleFindings(data: TriangleData): string[] {
  const changes = data.incurred.flatMap(row => {
    const values = row.cumulative?.flatMap((value, i) => value === null ? [] : [{ value, age: data.ages[i] }]) ?? [];
    if (values.length < 2 || values[0].value <= 0) return [];
    const first = values[0], last = values[values.length - 1], prior = values[values.length - 2];
    return [{ year: row.accidentYear, first, last, total: (last.value / first.value - 1) * 100, prior }];
  });
  const largest = [...changes].sort((a, b) => b.total - a.total)[0];
  const latest = [...changes].sort((a, b) => b.year - a.year)[0];
  const findings = data.missingYears.map(year => `AY ${year} missing`);
  const signed = (value: number, decimals: number) => `${value >= 0 ? "+" : ""}${value.toFixed(decimals)}%`;
  if (largest) findings.push(`${yearLabel(data, largest.year)} ${signed(largest.total, 0)} ${largest.first.age}\u2192${largest.last.age}m`);
  if (latest && latest.prior.value > 0 && latest.year !== largest?.year) {
    findings.push(`${latest.year} ${signed((latest.last.value / latest.prior.value - 1) * 100, 1)} ${latest.prior.age}\u2192${latest.last.age}m`);
  }
  return findings;
}
