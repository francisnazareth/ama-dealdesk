import type { SlipData, SlipLayer } from "../../submission/visualisation/parseSlip";
import { deriveSlip, layerTop } from "../../../server/slip-calculations.mjs";
import type { OepPoint } from "../../../server/slip-calculations.mjs";
import { calendarDate, daysUntil } from "../../../server/demo-clock.mjs";
export { deriveSlip, layerTop, addedLayerLimit, locateLoss, layerModel, reinstatementCount, SHOWN_RETURN_PERIODS } from "../../../server/slip-calculations.mjs";
export type { OepPoint, LayerLoss, LayerStatus } from "../../../server/slip-calculations.mjs";

export const amount = (value: number) => value.toLocaleString("en-GB", { maximumFractionDigits: 2 });
export const premium = (value: number) => `EUR ${value.toFixed(2)}m`;
export const rate = (value: number) => `${Number((value * 100).toFixed(1))}%`;
export const points = (value: number) => `${Math.abs(value).toFixed(1)} pts`;
export const change = (value: number, decimals = 0) => `${value > 0 ? "+" : ""}${(value * 100).toFixed(decimals)}%`;
export const layerName = (name: string) => name.replace(/Layer\s*/i, "L");
export const returnPeriodLabel = (point: OepPoint) => `1-in-${point.returnPeriod} · ${amount(point.oepBlended)}m`;

export function towerTicks(layers: SlipLayer[], retention: number, top: number) {
  return [...new Set([0, retention, top, ...layers.flatMap(layer => [layer.attachment, layerTop(layer)])])].sort((a, b) => a - b);
}

export function premiumTerms(deposit: number, terms: { minimumAndDepositPct?: number; instalments?: number; gnpiEstimate?: number; gnpiPriorActual?: number }) {
  return {
    minimumDeposit: terms.minimumAndDepositPct === undefined ? undefined : deposit * terms.minimumAndDepositPct,
    instalmentAmount: terms.instalments && terms.instalments > 0 ? deposit / terms.instalments : undefined,
    gnpiChange: terms.gnpiEstimate !== undefined && terms.gnpiPriorActual ? terms.gnpiEstimate / terms.gnpiPriorActual - 1 : undefined,
  };
}

export function daysToQuote(deadline: string, today: Date) {
  return daysUntil(deadline, today);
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

function paymentDetails(wording: string | undefined) {
  const counts = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  const count = wording?.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:equal\s+)?(?:quarterly\s+)?instalments?\b/i)?.[1];
  const dates = [...(wording ?? "").matchAll(/\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\b(?:\s+(\d{4}))?/gi)];
  const years = [...new Set(dates.flatMap(match => match[3] ? [match[3]] : []))];
  return {
    instalments: count ? /^\d+$/.test(count) ? Number(count) : counts.indexOf(count.toLowerCase()) + 1 : undefined,
    dates: dates.flatMap(match => {
      const year = match[3] ?? (years.length === 1 ? years[0] : undefined);
      if (!year) return [];
      const parsed = Date.parse(`${match[1]} ${match[2]} ${year} 00:00:00 GMT`);
      if (!Number.isFinite(parsed) || new Date(parsed).getUTCDate() !== Number(match[1])) {
        throw new Error("Invalid payment date in the submission brief.");
      }
      return [new Date(parsed).toISOString().slice(0, 10)];
    }),
    days: wording?.match(/\b(\d+)\s+days\b/i)?.[1],
  };
}

export function deriveSlipDetails(currentValue: unknown, priorValue?: unknown, libraryValue?: unknown, quoteDeadline?: string, briefValue?: unknown) {
  const current = record(currentValue), prior = record(priorValue), period = record(current.period);
  const brief = record(briefValue), placementDates = record(brief.dates), briefTerms = record(brief.terms);
  const programme = record(brief.programme), totals = record(brief.totals), cedent = record(brief.parties).cedent;
  const library = list(record(libraryValue).clauses).map(record);
  const priorClauses = list(prior.clauses).map(record);
  const clauses = list(current.clauses ?? current.clauseRefs ?? briefTerms.clauses).map(value => {
    const item = typeof value === "string" ? { clauseId: value } : record(value);
    const id = text(item.clauseId ?? item.ref ?? item.reference) ?? "Reference not reported";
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
  const paymentText = paymentDetails(text(briefTerms.payment));
  const minimumPct = text(briefTerms.minimumDepositPremium)?.match(/(\d+(?:\.\d+)?)\s*%/)?.[1];
  const adjustmentDays = text(briefTerms.adjustment)?.match(/\bwithin\s+(\d+)\s+days\b/i)?.[1];
  const gnpi = numeric(current.gnpiEstimate ?? record(current.gnpi).estimateAtBinding ?? totals.gnpi);
  const priorGnpi = numeric(current.gnpiPriorActual ?? record(prior.gnpi).actualFinal ?? totals.priorGnpi);
  const perils = text(current.perilsWording) ?? text(current.perils) ?? text(programme.perils);
  const exclusion = perils?.match(/[^.]*excluded[^.]*/i)?.[0];
  const inception = dateValue(period.inception ?? period.start ?? placementDates.inception);
  const expiry = dateValue(period.expiry ?? period.end ?? placementDates.expiry);
  const coverMonths = inception && expiry ? Math.round((Date.parse(expiry) - Date.parse(inception)) / 86_400_000 / 30.4375) : undefined;
  return {
    cedent: text(record(current.cedent).name) ?? text(current.cedent) ?? text(record(cedent).name) ?? text(cedent),
    division: text(record(current.cedent).division), city: text(record(current.cedent).city),
    programme: text(current.programmeName) ?? text(programme.type) ?? text(programme.name), umr: text(current.umr), currency: text(current.currency),
    basis: period.basis === "losses_occurring" ? "losses occurring during" : text(period.basis ?? programme.periodBasis)?.replaceAll("_", " "), territory: text(current.territory), interest: text(current.interest),
    perils: perils?.replace(/[^.]*excluded[^.]*/ig, "").split(/,\s*/).map(value => value.trim().replace(/\.$/, ""))
      .filter(value => value && !/^as original$/i.test(value)) ?? list(current.perils).flatMap(value => text(value) ? [String(value)] : []),
    exclusions: exclusion ?? text(current.exclusions), hours, maxHours: Math.max(0, ...hours.map(row => row.hours)),
    inception, expiry, coverMonths, submission: dateValue(placementDates.submission ?? current.submissionDate),
    quote: dateValue((quoteDeadline || undefined) ?? placementDates.quoteDeadline ?? current.quoteDeadline),
    firmOrder: dateValue(placementDates.firmOrderDeadline ?? current.firmOrderDate),
    gnpi: gnpi === undefined ? undefined : gnpi / 1e6, priorGnpi: priorGnpi === undefined ? undefined : priorGnpi / 1e6,
    priorYear: numeric(prior.underwritingYear) ?? (numeric(current.underwritingYear) === undefined ? undefined : Number(current.underwritingYear) - 1),
    minimumPct: numeric(current.minimumAndDepositPct) ?? (minimumPct === undefined ? undefined : Number(minimumPct) / 100),
    instalments: numeric(payment.instalments ?? current.instalments) ?? paymentText.instalments,
    paymentDates: list(payment.dates ?? paymentText.dates).map(dateValue).filter((value): value is string => value !== undefined),
    paymentDays: numeric(payment.days) ?? (paymentText.days === undefined ? undefined : Number(paymentText.days)),
    adjustmentDays: numeric(current.adjustmentDays ?? payment.adjustmentDays) ?? (adjustmentDays === undefined ? undefined : Number(adjustmentDays)),
    brokerage: numeric(current.brokeragePct ?? briefTerms.brokerage), clauses, matchedCount: clauses.filter(clause => clause.matched).length,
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
  const todayDate = calendarDate(today);
  const start = Math.min(...dates), end = Math.max(...dates);
  const coverStart = 5 + .62 * 90, coverEnd = 95;
  const position = (date: string) => end === start ? coverStart : 5 + (Date.parse(date) - start) / (end - start) * (coverStart - 5);
  const todayTime = Date.parse(todayDate);
  const todayPosition = details.inception && details.expiry && todayTime > Date.parse(details.inception)
    ? coverStart + (todayTime - Date.parse(details.inception)) / Math.max(1, Date.parse(details.expiry) - Date.parse(details.inception)) * (coverEnd - coverStart)
    : position(todayDate);
  return {
    coverStart, coverEnd, events: [
      { label: "Submission", date: details.submission }, { label: "Quote deadline", date: details.quote },
      { label: "Firm order", date: details.firmOrder }, { label: "Inception", date: details.inception },
      { label: "Expiry", date: details.expiry },
    ].map(event => ({ ...event, position: event.date ? event.label === "Expiry" ? coverEnd : position(event.date) : undefined })),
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
