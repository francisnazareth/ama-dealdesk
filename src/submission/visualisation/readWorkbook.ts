import { strFromU8, unzipSync } from "fflate";

export async function readWorkbook(file: Blob): Promise<Map<string, string[][]>> {
  if (!file.size) throw new Error("The workbook is not available for preview.");
  return workbookSheets(await file.arrayBuffer());
}

export function workbookSheets(bytes: ArrayBuffer): Map<string, string[][]> {
  if (new Uint8Array(bytes)[0] !== 0x50 || new Uint8Array(bytes)[1] !== 0x4b) throw new Error("Preview requires an XLSX workbook.");
  let expandedBytes = 0, parts = 0;
  const files = unzipSync(new Uint8Array(bytes), {
    filter: entry => {
      const selected = /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(entry.name);
      if (selected) {
        expandedBytes += entry.originalSize;
        if (++parts > 128 || entry.originalSize > 20 * 1024 * 1024 || expandedBytes > 64 * 1024 * 1024) {
          throw new Error("The workbook XML is too large to preview.");
        }
      }
      return selected;
    },
  });
  const xml = (name: string) => {
    if (!files[name]) throw new Error(`Workbook part not found: ${name}`);
    const document = new DOMParser().parseFromString(strFromU8(files[name]), "application/xml");
    if (document.querySelector("parsererror")) throw new Error(`Invalid workbook XML: ${name}`);
    return document;
  };
  const strings = files["xl/sharedStrings.xml"]
    ? [...xml("xl/sharedStrings.xml").getElementsByTagName("si")].map(el => el.textContent ?? "") : [];
  const relations = new Map([...xml("xl/_rels/workbook.xml.rels").getElementsByTagName("Relationship")]
    .map(el => [el.getAttribute("Id"), el.getAttribute("Target") ?? ""]));
  const result = new Map<string, string[][]>();
  for (const sheet of xml("xl/workbook.xml").getElementsByTagName("sheet")) {
    const name = sheet.getAttribute("name") ?? "";
    const target = relations.get(sheet.getAttribute("r:id")) ?? "";
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    if (!/^xl\/worksheets\/[^/]+\.xml$/.test(path)) throw new Error("Invalid worksheet relationship.");
    const rows: string[][] = [];
    for (const row of xml(path).getElementsByTagName("row")) {
      const values: string[] = [];
      for (const cell of row.getElementsByTagName("c")) {
        const address = cell.getAttribute("r")?.match(/^([A-Z]+)\d+$/);
        if (!address) throw new Error("Invalid worksheet cell address.");
        const column = [...address[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
        const value = cell.getAttribute("t") === "inlineStr"
          ? cell.getElementsByTagName("is")[0]?.textContent ?? ""
          : cell.getElementsByTagName("v")[0]?.textContent ?? "";
        values[column] = cell.getAttribute("t") === "s" ? strings[Number(value)] ?? "" : value;
      }
      rows[Number(row.getAttribute("r")) - 1] = values;
    }
    result.set(name, rows);
  }
  return result;
}

export function sheetDataRows(sheet: string[][], start = 3) {
  const end = sheet.findIndex((row, i) => i >= start && /^total$/i.test(row?.[0]?.trim() ?? ""));
  return sheet.slice(start, end >= 0 ? end : undefined).filter(row => row?.[0]?.trim());
}
