import type { SlipData, SlipLayer } from "../../submission/visualisation/parseSlip";

export interface OepPoint { returnPeriod: number; oepBlended: number }
export interface LayerLoss { name: string; elBlended: number; lossOnLine: number }
export type LayerStatus = "Working" | "Exposed" | "Mid" | "Remote";
export const SHOWN_RETURN_PERIODS = [10, 25, 50, 100, 250];

export const amount = (value: number) => value.toLocaleString("en-GB", { maximumFractionDigits: 2 });
export const premium = (value: number) => `EUR ${value.toFixed(2)}m`;
export const rate = (value: number) => `${Number((value * 100).toFixed(1))}%`;
export const points = (value: number) => `${Math.abs(value).toFixed(1)} pts`;
export const change = (value: number, decimals = 0) => `${value > 0 ? "+" : ""}${(value * 100).toFixed(decimals)}%`;
export const layerName = (name: string) => name.replace(/Layer\s*/i, "L");
export const returnPeriodLabel = (point: OepPoint) => `1-in-${point.returnPeriod} · ${amount(point.oepBlended)}m`;

export function layerTop(layer: Pick<SlipLayer, "attachment" | "limit">) {
  return layer.attachment + layer.limit;
}

export function towerTicks(layers: SlipLayer[], retention: number, top: number) {
  return [...new Set([0, retention, top, ...layers.flatMap(layer => [layer.attachment, layerTop(layer)])])].sort((a, b) => a - b);
}

export function addedLayerLimit(layer: SlipLayer) {
  if (!layer.prior || layer.attachment !== layer.prior.attachment || layer.limit <= layer.prior.limit) return undefined;
  return { name: layer.name, from: layerTop(layer.prior), to: layerTop(layer), amount: layer.limit - layer.prior.limit };
}

export function locateLoss(layers: SlipLayer[], loss: number) {
  const layer = layers.find(layer => loss >= layer.attachment && loss < layerTop(layer));
  if (!layer) return loss < layers[0].attachment ? "below retention" : "above programme";
  const previous = layers.find(next => next.attachment > loss && next.attachment - loss <= 1);
  return previous ? `just below ${layerName(previous.name)}` : `in ${layerName(layer.name)}`;
}

export function layerModel(layer: SlipLayer, points: OepPoint[], loss?: LayerLoss) {
  const shown = points.filter(point => SHOWN_RETURN_PERIODS.includes(point.returnPeriod)).sort((a, b) => a.returnPeriod - b.returnPeriod);
  if (!shown.length) return undefined;
  const top = layerTop(layer);
  const inside = shown.filter(point => point.oepBlended >= layer.attachment && point.oepBlended < top);
  const lowest = shown[0], highest = shown[shown.length - 1];
  const status: LayerStatus = lowest.oepBlended >= top ? "Working"
    : layer.attachment > highest.oepBlended ? "Remote"
    : lowest.oepBlended >= layer.attachment ? "Exposed" : "Mid";
  const below = [...shown].reverse().find(point => point.oepBlended < layer.attachment);
  const firstHit = shown.find(point => point.oepBlended >= layer.attachment);
  const exhausted = shown.find(point => point.oepBlended >= top);
  const beforeExhaustion = exhausted && [...shown].reverse().find(point => point.oepBlended < top);
  const headline = status === "Working" ? "Working layer"
    : status === "Remote" ? `Beyond 1-in-${highest.returnPeriod}`
    : below && firstHit ? `Attaches 1-in-${below.returnPeriod} to 1-in-${firstHit.returnPeriod}`
    : `Hit at 1-in-${lowest.returnPeriod}`;
  let sentence = status === "Working" ? `Fully used by a 1-in-${lowest.returnPeriod} event (${amount(lowest.oepBlended)}m).`
    : status === "Remote" ? `Not touched by any modelled return period shown; the highest shown is ${amount(highest.oepBlended)}m, below attachment ${amount(layer.attachment)}m.`
    : exhausted && beforeExhaustion ? `Exhausted between 1-in-${beforeExhaustion.returnPeriod} (${amount(beforeExhaustion.oepBlended)}m) and 1-in-${exhausted.returnPeriod} (${amount(exhausted.oepBlended)}m).`
    : `Hit by ${inside.map(point => `1-in-${point.returnPeriod} (${amount(point.oepBlended)}m)`).join(", ") || "none of the return periods shown"}.`;
  if (loss) sentence += ` Expected loss ${amount(loss.elBlended)}m · LoL ${rate(loss.lossOnLine)}.`;
  return { inside, status, headline, sentence };
}

export function reinstatementCount(wording: string): number | undefined {
  const numeric = /^(\d+)\s*(?:@|full reinstatement)/i.exec(wording);
  if (numeric) return Number(numeric[1]);
  if (/^one full reinstatement/i.test(wording)) return 1;
  if (/^(none|nil|0|no reinstatements?)$/i.test(wording)) return 0;
  return undefined;
}

export function deriveSlip(data: SlipData, model: { ep?: OepPoint[]; aal?: number; losses?: LayerLoss[] } = {}) {
  const layers = data.layers.map(layer => {
    const expiringPremium = layer.prior ? layer.prior.limit * layer.prior.rate : undefined;
    const reinstatements = reinstatementCount(layer.reinstatements);
    return {
      ...layer, top: layerTop(layer),
      expiringPremium,
      premiumChange: expiringPremium !== undefined && expiringPremium > 0 ? layer.deposit / expiringPremium - 1 : undefined,
      rolPoints: layer.prior ? (layer.rate - layer.prior.rate) * 100 : undefined,
      added: addedLayerLimit(layer),
      changed: !!layer.prior && (layer.limit !== layer.prior.limit || layer.attachment !== layer.prior.attachment),
      maxAggregate: reinstatements === undefined ? undefined : layer.limit * (1 + reinstatements),
      model: layerModel(layer, model.ep ?? [], model.losses?.find(loss => loss.name === layer.name)),
    };
  });
  const limit = layers.reduce((sum, layer) => sum + layer.limit, 0);
  const deposit = layers.reduce((sum, layer) => sum + layer.deposit, 0);
  const top = Math.max(...layers.map(layer => layer.top));
  const hasPrior = layers.every(layer => layer.prior !== undefined);
  const expiringLimit = hasPrior ? layers.reduce((sum, layer) => sum + layer.prior!.limit, 0) : undefined;
  const expiringDeposit = hasPrior ? layers.reduce((sum, layer) => sum + layer.expiringPremium!, 0) : undefined;
  const rateEffects = hasPrior ? layers.map(layer => ({
    label: `${layerName(layer.name)} rate`, layer: layer.name, kind: "rate" as const,
    value: layer.prior!.limit * (layer.rate - layer.prior!.rate),
  })) : [];
  const limitEffects = hasPrior ? layers.filter(layer => layer.limit !== layer.prior!.limit).map(layer => ({
    label: `${layerName(layer.name)} ${layer.limit - layer.prior!.limit > 0 ? "+" : ""}${amount(layer.limit - layer.prior!.limit)}m`,
    layer: layer.name, kind: "limit" as const, value: (layer.limit - layer.prior!.limit) * layer.rate,
  })) : [];
  let running = expiringDeposit ?? 0;
  const bridge = [...rateEffects, ...limitEffects].map(step => {
    const from = running;
    running += step.value;
    return { ...step, from, to: running };
  });
  const changes = layers.filter(layer => layer.premiumChange !== undefined);
  const attention = [...changes].sort((a, b) => Number(b.changed) - Number(a.changed) || Math.abs(b.premiumChange!) - Math.abs(a.premiumChange!))[0];
  return {
    layers, limit, deposit, top, retention: data.retention, programmeRol: deposit / limit,
    expiringLimit, expiringDeposit,
    expiringProgrammeRol: expiringDeposit !== undefined && expiringLimit ? expiringDeposit / expiringLimit : undefined,
    premiumChange: expiringDeposit ? deposit / expiringDeposit - 1 : undefined,
    lowerRateCount: layers.filter(layer => layer.prior && layer.rate < layer.prior.rate).length,
    addedLimit: expiringLimit === undefined ? undefined : limit - expiringLimit,
    attention, bridge, bridgeResidual: hasPrior ? deposit - running : undefined,
    rateSavings: -rateEffects.reduce((sum, step) => sum + step.value, 0),
    limitEffect: limitEffects.reduce((sum, step) => sum + step.value, 0),
    maxAggregate: layers.every(layer => layer.maxAggregate !== undefined) ? layers.reduce((sum, layer) => sum + layer.maxAggregate!, 0) : undefined,
    aalNote: model.aal === undefined ? "Load cat model outputs to show AAL and blended OEP."
      : `AAL ${amount(model.aal)} sits ${locateLoss(data.layers, model.aal)}.`,
    compactOep: model.ep?.filter(point => [100, 250].includes(point.returnPeriod)),
  };
}

export function premiumTerms(deposit: number, terms: { minimumAndDepositPct?: number; instalments?: number; gnpiEstimate?: number; gnpiPriorActual?: number }) {
  return {
    minimumDeposit: terms.minimumAndDepositPct === undefined ? undefined : deposit * terms.minimumAndDepositPct,
    instalmentAmount: terms.instalments && terms.instalments > 0 ? deposit / terms.instalments : undefined,
    gnpiChange: terms.gnpiEstimate !== undefined && terms.gnpiPriorActual ? terms.gnpiEstimate / terms.gnpiPriorActual - 1 : undefined,
  };
}

export function daysToQuote(deadline: string, today: Date) {
  const parsed = Date.parse(`${deadline}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || !Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== deadline || !Number.isFinite(today.getTime())) {
    throw new Error("A valid quote deadline and current date are required.");
  }
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((parsed - now) / 86_400_000);
}

export function quoteDueLabel(deadline: string, today: Date) {
  const days = daysToQuote(deadline, today);
  return days < 0 ? `quote overdue by ${Math.abs(days)} ${days === -1 ? "day" : "days"}` : days === 0 ? "quote due today" : `quote due in ${days} ${days === 1 ? "day" : "days"}`;
}

export function bandLabelY(midpoint: number, lower: number, upper: number, lines: number[]) {
  const candidates = [midpoint, ...lines.flatMap(line => [line - 18, line + 18]), lower + 14, upper - 14]
    .filter(value => value >= lower + 12 && value <= upper - 8);
  return candidates.find(value => lines.every(line => Math.abs(line - value) >= 15));
}

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue => value !== null && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};
const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : undefined;
const numeric = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
const list = (value: unknown) => Array.isArray(value) ? value : [];
export const CLAUSE_GROUPS = ["General", "Cat & claims", "Regulatory & security", "Exclusions"] as const;
export const displayDate = (date: string | undefined) => date ? new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "Not reported";
function dateValue(value: unknown) {
  const date = text(value);
  if (!date) return undefined;
  daysToQuote(date, new Date(0));
  return date;
}
function clauseGroup(category: string) {
  return /excl|^EXC/i.test(category) ? CLAUSE_GROUPS[3] : /cat|claim|^CLM/i.test(category) ? CLAUSE_GROUPS[1]
    : /reg|security|^SEC/i.test(category) ? CLAUSE_GROUPS[2] : CLAUSE_GROUPS[0];
}

export function deriveSlipDetails(currentValue: unknown, priorValue?: unknown, libraryValue?: unknown, quoteDeadline?: string) {
  const current = record(currentValue), prior = record(priorValue), period = record(current.period);
  const library = list(record(libraryValue).clauses).map(record);
  const priorClauses = list(prior.clauses).map(record);
  const clauses = list(current.clauses).map(value => {
    const item = typeof value === "string" ? { clauseId: value } : record(value);
    const id = text(item.clauseId ?? item.ref) ?? "Reference not reported";
    const standard = library.find(clause => clause.clauseId === id);
    const old = priorClauses.find(clause => clause.clauseId === id);
    const changed = !!old && ((item.text !== undefined && old.text !== item.text) || (item.version !== undefined && old.version !== item.version));
    const matched = !!standard && standard.status === "approved" && !changed &&
      (item.text === undefined || item.text === standard.text) && (item.version === undefined || item.version === standard.version);
    return { id, title: text(item.title ?? item.name) ?? text(standard?.title) ?? id,
      group: clauseGroup(text(item.category ?? standard?.category) ?? id.replace(/^CL-/, "")), matched, changed };
  });
  const hoursValue = current.hoursClauses;
  const hours = Array.isArray(hoursValue) ? hoursValue.flatMap(value => {
    const item = record(value), count = numeric(item.hours);
    return count === undefined ? [] : list(item.perils).flatMap(peril => typeof peril === "string" ? [{ peril, hours: count }] : []);
  }) : Object.entries(record(hoursValue)).flatMap(([peril, value]) => numeric(value) === undefined ? [] : [{ peril, hours: Number(value) }]);
  const payment = record(current.paymentTerms);
  const gnpi = numeric(current.gnpiEstimate ?? record(current.gnpi).estimateAtBinding);
  const priorGnpi = numeric(current.gnpiPriorActual ?? record(prior.gnpi).actualFinal);
  const perils = text(current.perils);
  const exclusion = perils?.match(/[^.]*excluded[^.]*/i)?.[0];
  const inception = dateValue(period.inception ?? period.start), expiry = dateValue(period.expiry ?? period.end);
  const coverMonths = inception && expiry ? Math.round((Date.parse(expiry) - Date.parse(inception)) / 86_400_000 / 30.4375) : undefined;
  return {
    cedent: text(record(current.cedent).name) ?? text(current.cedent),
    division: text(record(current.cedent).division), city: text(record(current.cedent).city),
    programme: text(current.programmeName), umr: text(current.umr), currency: text(current.currency),
    basis: period.basis === "losses_occurring" ? "losses occurring during" : text(period.basis)?.replaceAll("_", " "), territory: text(current.territory), interest: text(current.interest),
    perils: perils?.replace(/[^.]*excluded[^.]*/ig, "").split(/,\s*|\s+and\s+/).filter(Boolean) ?? [],
    exclusions: exclusion ?? text(current.exclusions), hours, maxHours: Math.max(0, ...hours.map(row => row.hours)),
    inception, expiry, coverMonths, submission: dateValue(current.submissionDate),
    quote: dateValue(current.quoteDeadline ?? (quoteDeadline || undefined)), firmOrder: dateValue(current.firmOrderDate),
    gnpi: gnpi === undefined ? undefined : gnpi / 1e6, priorGnpi: priorGnpi === undefined ? undefined : priorGnpi / 1e6,
    priorYear: numeric(prior.underwritingYear) ?? (numeric(current.underwritingYear) === undefined ? undefined : Number(current.underwritingYear) - 1),
    minimumPct: numeric(current.minimumAndDepositPct), instalments: numeric(payment.instalments ?? current.instalments),
    paymentDates: list(payment.dates).map(dateValue).filter((value): value is string => value !== undefined),
    paymentDays: numeric(payment.days), adjustmentDays: numeric(current.adjustmentDays ?? payment.adjustmentDays),
    brokerage: numeric(current.brokeragePct), clauses, matchedCount: clauses.filter(clause => clause.matched).length,
  };
}
export type SlipDetails = ReturnType<typeof deriveSlipDetails>;

export function comparisonGeometry(data: SlipData) {
  const derived = deriveSlip(data);
  const premiumScale = Math.max(...derived.layers.flatMap(layer => [layer.deposit, layer.expiringPremium ?? 0]), 1);
  const values = derived.expiringDeposit === undefined ? [] : [derived.expiringDeposit, derived.deposit, ...derived.bridge.flatMap(step => [step.from, step.to])];
  const minimum = values.length ? Math.max(0, Math.floor(Math.min(...values))) : 0;
  const maximum = values.length ? Math.max(minimum + 1, Math.ceil(Math.max(...values))) : 1;
  return { ...derived, premiumScale, minimum, maximum,
    bridgeBars: derived.expiringDeposit === undefined ? [] : [
      { label: "Expiring", value: derived.expiringDeposit, from: minimum, to: derived.expiringDeposit, kind: "total" },
      ...derived.bridge, { label: "Proposed", value: derived.deposit, from: minimum, to: derived.deposit, kind: "total" },
    ],
    takeaway: derived.expiringDeposit === undefined ? "Expiring terms are not available."
      : `${derived.rateSavings >= 0 ? "Lower rates save" : "Rate increases add"} ${amount(Math.abs(derived.rateSavings))}m; ${derived.layers.filter(layer => layer.prior && layer.limit !== layer.prior.limit).map(layer => `the ${layer.limit > layer.prior!.limit ? "extra" : "removed"} ${amount(Math.abs(layer.limit - layer.prior!.limit))}m on ${layerName(layer.name)} ${layer.limit > layer.prior!.limit ? "adds" : "saves"} ${amount(Math.abs((layer.limit - layer.prior!.limit) * layer.rate))}m`).join("; ") || "limits are unchanged"}.`,
  };
}
export function timelineGeometry(details: SlipDetails, today: Date) {
  const placement = [details.submission, details.quote, details.firmOrder, details.inception].filter((value): value is string => !!value);
  const dates = placement.map(value => Date.parse(value));
  const todayDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const start = Math.min(...dates, Date.parse(todayDate)), end = Math.max(...dates);
  const position = (date: string) => end === start ? 60 : 5 + (Date.parse(date) - start) / (end - start) * 55;
  const todayTime = Date.parse(todayDate);
  const todayPosition = details.inception && details.expiry && todayTime > Date.parse(details.inception)
    ? 60 + (todayTime - Date.parse(details.inception)) / Math.max(1, Date.parse(details.expiry) - Date.parse(details.inception)) * 35
    : position(todayDate);
  return {
    events: [
      { label: "Submission", date: details.submission }, { label: "Quote deadline", date: details.quote },
      { label: "Firm order", date: details.firmOrder }, { label: "Inception", date: details.inception },
      { label: "Expiry", date: details.expiry },
    ].map(event => ({ ...event, position: event.date ? event.label === "Expiry" ? 95 : position(event.date) : undefined })),
    todayPosition: dates.length && Number.isFinite(today.getTime()) ? Math.max(5, Math.min(95, todayPosition)) : undefined,
    days: details.quote ? daysToQuote(details.quote, today) : undefined,
    due: details.quote ? quoteDueLabel(details.quote, today) : "Quote deadline not reported",
  };
}
export function premiumDetailValues(data: SlipData, details: SlipDetails) {
  return { ...premiumTerms(data.deposit, { minimumAndDepositPct: details.minimumPct, instalments: details.instalments,
    gnpiEstimate: details.gnpi, gnpiPriorActual: details.priorGnpi }),
    adjustmentRates: data.layers.map(layer => ({ name: layer.name, rate: details.gnpi ? layer.deposit / details.gnpi : undefined })) };
}
export function largestFloodSite(sites: { id: string; floodZone: number | null; total: number }[]) {
  return [...sites].filter(site => site.floodZone !== null && site.floodZone > 0).sort((a, b) => b.total - a.total)[0];
}
