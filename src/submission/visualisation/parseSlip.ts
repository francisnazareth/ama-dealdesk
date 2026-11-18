import type { ProgrammeLayer, VisualiserSource } from "./types";

type Value = Record<string, unknown>;
function object(value: unknown): Value {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Structured treaty terms are not available.");
  return value as Value;
}
function number(value: unknown, label: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error(`Missing or invalid ${label}.`);
  return value;
}
export interface SlipLayer extends ProgrammeLayer {
  sourceIndex?: number;
  rate: number;
  deposit: number;
  reinstatements: string;
  prior?: { limit: number; attachment: number; rate: number; deposit: number };
}
export interface SlipData {
  layers: SlipLayer[];
  retention: number;
  limit: number;
  top: number;
  deposit: number;
  terms: { label: string; value: string; prior?: string }[];
}
export const money = (value: number) => value.toLocaleString("en-GB", { maximumFractionDigits: 2 });
export const percent = (value: number) => `${Number((value * 100).toFixed(1))}%`;
export const short = (name: string) => name.replace(/Layer\s*/i, "L");
function hours(value: unknown): string {
  const grouped = new Map<number, string[]>();
  const add = (hour: unknown, perils: string[]) => {
    const n = number(hour, "hours clause");
    grouped.set(n, [...(grouped.get(n) ?? []), ...perils]);
  };
  if (Array.isArray(value)) value.forEach(v => {
    const entry = object(v);
    if (!Array.isArray(entry.perils)) throw new Error("Invalid hours-clause perils.");
    add(entry.hours, entry.perils.map(String));
  });
  else Object.entries(object(value)).forEach(([peril, hour]) => add(hour, [peril]));
  return [...grouped].map(([hour, perils]) => `${hour}h ${perils.join("/")}`).join(", ");
}
function period(value: unknown) {
  const p = object(value);
  return `${String(p.inception ?? p.start ?? "Not reported")} \u2013 ${String(p.expiry ?? p.end ?? "Not reported")}`;
}
function reinstatements(value: unknown) {
  return String(value ?? "Not reported").replace(/^One full reinstatement at 100% additional premium$/i, "1 @ 100%");
}
export async function parseSlip(source: VisualiserSource): Promise<SlipData> {
  if (!source.currentTerms) throw new Error("Reading slip extraction is not yet complete. Word files are not parsed in the browser.");
  const current = object(source.currentTerms), prior = source.priorTerms === undefined ? undefined : object(source.priorTerms);
  if (current.currency !== "EUR") throw new Error("Only EUR treaty terms can be visualised.");
  if (!Array.isArray(current.layers) || !current.layers.length) throw new Error("The extracted slip has no layers.");
  const priorLayers = prior && Array.isArray(prior.layers) ? prior.layers.map(object) : [];
  const layers = current.layers.map((value, sourceIndex) => {
    const layer = object(value);
    if (typeof layer.name !== "string" || !layer.name.trim()) throw new Error("Missing layer name.");
    const name = layer.name;
    const old = priorLayers.find(item => item.name === name);
    const limit = number(layer.limit, "layer limit") / 1e6, attachment = number(layer.attachment, "attachment") / 1e6;
    if (limit <= 0) throw new Error("Layer limits must be positive.");
    return {
      sourceIndex, name, limit, attachment, exhaustion: attachment + limit,
      rate: number(layer.proposedRateOnLine ?? layer.rateOnLine, "rate on line"),
      deposit: number(layer.depositPremium100Pct, "deposit premium") / 1e6,
      reinstatements: reinstatements(layer.reinstatements),
      ...(old ? { prior: {
        limit: number(old.limit, "expiring limit") / 1e6, attachment: number(old.attachment, "expiring attachment") / 1e6,
        rate: number(old.rateOnLine, "expiring rate"), deposit: number(old.depositPremium100Pct, "expiring deposit") / 1e6,
      } } : {}),
    };
  }).sort((a, b) => a.attachment - b.attachment);
  for (let i = 1; i < layers.length; i++) {
    if (Math.abs(layers[i].attachment - layers[i - 1].exhaustion) > .0001) throw new Error("The extracted layer programme has gaps or overlaps.");
  }
  const deposit = layers.reduce((sum, layer) => sum + layer.deposit, 0);
  const statedDeposit = current.depositPremiumTotal100Pct ?? current.depositPremium;
  if (statedDeposit !== undefined && Math.abs(number(statedDeposit, "total deposit") / 1e6 - deposit) > .001) throw new Error("The slip deposit total does not match its layers.");
  const oldReinstatements = priorLayers.map(layer => reinstatements(layer.reinstatements));
  const gnpi = (terms: Value) => {
    const value = terms.gnpiEstimate ?? (terms.gnpi && object(terms.gnpi).estimateAtBinding);
    return value === undefined ? "Not reported" : `GNPI (EUR ${money(number(value, "GNPI") / 1e6)}m)`;
  };
  return {
    layers, retention: layers[0].attachment, limit: layers.reduce((sum, layer) => sum + layer.limit, 0),
    top: Math.max(...layers.map(layer => layer.exhaustion)), deposit,
    terms: [
      { label: "Period", value: period(current.period), prior: prior && period(prior.period) },
      { label: "Currency", value: String(current.currency), prior: prior && String(prior.currency) },
      { label: "Reinstatements", value: [...new Set(layers.map(layer => layer.reinstatements))].join("; "), prior: prior && [...new Set(oldReinstatements)].join("; ") },
      { label: "Hours clause", value: hours(current.hoursClauses), prior: prior && hours(prior.hoursClauses) },
      { label: "Premium adjustment base", value: gnpi(current), prior: prior && gnpi(prior) },
    ],
  };
}
export function slipFindings(data: SlipData) {
  const changes = data.layers.flatMap(layer => layer.prior && layer.prior.deposit > 0
    ? [{ layer, change: (layer.deposit / layer.prior.deposit - 1) * 100 }] : []);
  const biggest = changes.sort((a, b) => Math.abs(b.change) - Math.abs(a.change))[0];
  return [
    `EUR ${money(data.limit)}m limit, top EUR ${money(data.top)}m`,
    `EUR ${money(data.deposit)}m total deposit premium`,
    ...(biggest ? [`${short(biggest.layer.name)} premium ${biggest.change >= 0 ? "+" : ""}${Math.round(biggest.change)}%${biggest.layer.prior && biggest.layer.rate < biggest.layer.prior.rate && biggest.change > 0 ? " despite lower ROL" : ""}`] : []),
  ];
}
