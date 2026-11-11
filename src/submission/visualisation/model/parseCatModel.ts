import { readWorkbook, sheetDataRows } from "../readWorkbook";
import type { ProgrammeLayer } from "../types";

export interface CatModelEp {
  returnPeriod: number;
  probability: number;
  oepA: number;
  oepB: number;
  oepBlended: number;
  aepA: number;
  aepB: number;
  aepBlended: number;
}

export interface CatModelAal {
  peril: string;
  a: number;
  b: number;
  blended: number;
  modelBBasis: string;
}

export interface CatModelLayer extends ProgrammeLayer {
  elA: number;
  elB: number;
  elBlended: number;
  lossOnLine: number;
  pAttachA: number;
  pAttachB: number;
  pExhaustA: number;
  pExhaustB: number;
}

export interface CatModelRun {
  vendor: string;
  version: string;
  runId: string;
  date: string;
}

export interface CatModelData {
  ep: CatModelEp[];
  layers: ProgrammeLayer[];
  layerLossCost: CatModelLayer[];
  /** Includes the workbook's reported Total, always last. */
  aal: CatModelAal[];
  aalTotal: CatModelAal;
  blendWeight: number;
  modelA: CatModelRun;
  modelB: CatModelRun;
  metadata: { item: string; a: string; b: string }[];
  readme: string[];
  modelBExcludesBi: boolean;
}

const number = (value: string | undefined, cell: string, probability = false) => {
  if (!value?.trim()) throw new Error(`Missing catastrophe model value: ${cell}.`);
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || (probability && parsed > 1)) {
    throw new Error(`Invalid catastrophe model value: ${cell}.`);
  }
  return parsed;
};

function runDate(value: string) {
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const serial = Number(value);
    const date = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
    if (!Number.isFinite(date.getTime())) throw new Error("Invalid catastrophe model run date.");
    return date.toISOString().slice(0, 10);
  }
  return value;
}

export async function parseCatModel(file: Blob): Promise<CatModelData> {
  const workbook = await readWorkbook(file);
  const sheet = (name: string) => {
    const rows = workbook.get(name);
    if (!rows) throw new Error(`Missing catastrophe model sheet: ${name}.`);
    return rows;
  };
  const epSheet = sheet("OEP and AEP");
  const ep = sheetDataRows(epSheet).map((row, i): CatModelEp => {
    const values = Array.from({ length: 8 }, (_, col) =>
      number(row[col], `OEP and AEP row ${i + 4}, column ${col + 1}`, col === 1));
    if (values[0] <= 0) throw new Error("Return periods must be positive.");
    return {
      returnPeriod: values[0], probability: values[1],
      oepA: values[2], oepB: values[3], oepBlended: values[4],
      aepA: values[5], aepB: values[6], aepBlended: values[7],
    };
  }).sort((a, b) => a.returnPeriod - b.returnPeriod);
  if (!ep.length || new Set(ep.map(row => row.returnPeriod)).size !== ep.length) {
    throw new Error("The catastrophe model needs unique return periods.");
  }
  const blendWeight = number(epSheet[3]?.[10], "OEP and AEP!K4", true);
  const aalSheet = sheet("AAL by Peril");
  const aalRow = (row: string[]): CatModelAal => ({
    peril: row[0].trim(), a: number(row[1], `${row[0]} AAL A`),
    b: number(row[2], `${row[0]} AAL B`), blended: number(row[3], `${row[0]} AAL blended`),
    modelBBasis: row[4]?.trim() ?? "",
  });
  const total = aalSheet.find(row => /^total$/i.test(row?.[0]?.trim() ?? ""));
  if (!total) throw new Error("Missing catastrophe model AAL Total.");
  const aalTotal = aalRow(total);
  const aal = [...sheetDataRows(aalSheet).map(aalRow), aalTotal];
  const layerLossCost = sheetDataRows(sheet("Layer Loss Cost")).map((row): CatModelLayer => {
    const n = (col: number) => number(row[col], `${row[0]} loss cost column ${col + 1}`, col >= 8);
    const layer = {
      name: row[0].trim(), limit: n(1), attachment: n(2), exhaustion: n(3),
      elA: n(4), elB: n(5), elBlended: n(6), lossOnLine: n(7),
      pAttachA: n(8), pAttachB: n(9), pExhaustA: n(10), pExhaustB: n(11),
    };
    if (layer.limit <= 0 || layer.exhaustion <= layer.attachment) {
      throw new Error(`Invalid catastrophe model layer: ${layer.name}.`);
    }
    return layer;
  }).sort((a, b) => a.attachment - b.attachment);
  if (!layerLossCost.length) throw new Error("The catastrophe model has no layer loss costs.");
  const layers = layerLossCost.map(({ name, limit, attachment, exhaustion }) => ({ name, limit, attachment, exhaustion }));
  const metadata = sheetDataRows(sheet("Run Metadata")).map(row => ({
    item: row[0].trim(), a: row[1]?.trim() ?? "", b: row[2]?.trim() ?? "",
  }));
  const run = (column: "a" | "b"): CatModelRun => {
    const value = (label: RegExp) => {
      const result = metadata.find(row => label.test(row.item))?.[column];
      if (!result) throw new Error(`Missing catastrophe model provenance: ${label.source}.`);
      return result;
    };
    return {
      vendor: value(/^model vendor/i), version: value(/^model version$/i),
      runId: value(/^analysis run id$/i), date: runDate(value(/^run date$/i)),
    };
  };
  const readme = (workbook.get("README") ?? []).filter(Boolean)
    .map(row => row.filter(Boolean).join(": ")).filter(Boolean);
  const biMetadata = metadata.filter(row => /business interruption/i.test(row.item)).map(row => row.b);
  const biEvidence = [...readme, ...biMetadata, ...aal.map(row => row.modelBBasis)].join(" ");
  const modelBExcludesBi = /(?:model b[^.]*?(?:excludes (?:business interruption|BI)|does not model business interruption)|not modelled[^.]*?(?:BI|property damage only)|property damage only|BI[^.]*?excluded)/i.test(biEvidence);
  return {
    ep, layers, layerLossCost, aal, aalTotal, blendWeight,
    modelA: run("a"), modelB: run("b"), metadata, readme, modelBExcludesBi,
  };
}

export const CAT_MODEL_VIEWS: { value: string; label: string }[] = [
  { value: "ep", label: "EP curves" },
  { value: "layers", label: "Layer loss cost" },
  { value: "aal", label: "AAL by peril" },
];

export const modelNumber = (value: number) => value.toLocaleString("en-GB", { maximumFractionDigits: 3 });

export function modelLayersDiffer(data: CatModelData, slipLayers?: ProgrammeLayer[]) {
  if (!slipLayers?.length) return false;
  const sorted = [...slipLayers].sort((a, b) => a.attachment - b.attachment);
  return sorted.length !== data.layers.length || data.layers.some((layer, i) =>
    !sorted[i] || (["limit", "attachment", "exhaustion"] as const).some(key =>
      Math.abs(layer[key] - sorted[i][key]) > 1e-8));
}

export function catModelFindings(data: CatModelData, slipLayers?: ProgrammeLayer[]): string[] {
  const layers = [...(slipLayers?.length ? slipLayers : data.layers)].sort((a, b) => a.attachment - b.attachment);
  const findings: string[] = [];
  const epFindings: string[] = [];
  for (const rp of [100, 250]) {
    const point = data.ep.find(row => row.returnPeriod === rp);
    if (!point) continue;
    const loss = point.oepBlended;
    const layer = layers.find(layer => loss >= layer.attachment && loss < layer.exhaustion);
    const next = layers.find(layer => layer.attachment > loss);
    const position = layer ? `reaches ${layer.name}` : next === layers[0] ? "within retention" : "outside the programme layers";
    const near = next && next.attachment - loss <= Math.max(1, next.attachment * .01)
      ? `, just under ${next.name} attachment €${modelNumber(next.attachment)}m` : "";
    epFindings.push(`1-in-${rp} OEP €${modelNumber(loss)}m ${position}${near}`);
  }
  if (epFindings.length) findings.push(epFindings.join("; "));
  const gap = data.aal.filter(row => !/^total$/i.test(row.peril))
    .sort((a, b) => Math.abs(b.a - b.b) - Math.abs(a.a - a.b))[0];
  if (gap) findings.push(`Largest model gap: ${gap.peril} A €${modelNumber(gap.a)}m / B €${modelNumber(gap.b)}m`);
  if (data.modelBExcludesBi) findings.push("Model B excludes BI");
  if (modelLayersDiffer(data, slipLayers)) findings.push("Model layers differ from slip");
  return findings;
}

export function catModelProvenance(data: CatModelData): string {
  const describe = (label: string, run: CatModelRun) =>
    `${label}: ${run.vendor}, version ${run.version}, run ${run.runId}, ${run.date}`;
  return `${describe("A", data.modelA)}; ${describe("B", data.modelB)}. Blend weight on A: ${modelNumber(data.blendWeight * 100)}%.`;
}
