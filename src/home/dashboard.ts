import type { DemoUser } from "../domain";
import type { SubmissionOrigin } from "../submission/types";
import { calendarDate, daysUntil } from "../../server/clock.mjs";

export type DashboardStatus = "Draft" | "InReview" | "Exceptions" | "Ready" | "Bound";
export type DashboardFilter = "all" | "review" | "exceptions" | "renewals" | "governance";
export type DashboardStep = "intake" | "reconstruction" | "pricing" | "terms" | "contract" | "bind";
export interface DashboardSort {
  column: "updatedAt" | "grossPremium" | "confidence" | "ownerName";
  direction: "ascending" | "descending";
}

export interface DashboardSubmission extends SubmissionOrigin {
  id: string;
  treatyKey: string;
  treatyName: string;
  broker: string;
  classOfBusiness: string;
  currency: string | null;
  grossPremium: number | null;
  confidence: number | null;
  ownerId: string | null;
  ownerName: string;
  status: DashboardStatus;
  updatedAt: string;
  inceptionDate: string | null;
  quoteDeadline: string | null;
  missingDocuments: boolean;
  intakeConfirmed: boolean;
  exposureStarted: boolean;
  exposureReady: boolean;
  pricingStarted: boolean;
  pricingComplete: boolean;
  termsDrafted: boolean;
  termsReleased: boolean;
  exposureEscalations: number;
  pricingEscalations: number;
  termsEscalations: number;
  governanceStatus: "GREEN" | "AMBER" | "RED" | null;
  releaseBlocked: boolean;
  canDelete: boolean;
}

export const statusLabels: Record<DashboardStatus, string> = {
  Draft: "Draft", InReview: "In review", Exceptions: "Exceptions", Ready: "Ready", Bound: "Bound",
};

export function nextAction(row: DashboardSubmission): { label: string; step: DashboardStep } {
  if (row.status === "Bound") return { label: "View contract", step: "contract" };
  if (row.missingDocuments) return { label: "Upload missing files", step: "intake" };
  if (!row.intakeConfirmed) return { label: "Confirm details", step: "intake" };
  if (row.exposureEscalations > 0) return { label: "Review exposure exceptions", step: "reconstruction" };
  if (row.pricingEscalations > 0) return { label: "Review pricing exceptions", step: "pricing" };
  if (row.termsDrafted && row.releaseBlocked) return { label: "Resolve governance hold", step: "terms" };
  if (row.termsEscalations > 0) return { label: "Review terms exceptions", step: "terms" };
  if (row.status === "Ready") return { label: "Approve and bind", step: "bind" };
  if (row.termsDrafted) return { label: "Release terms", step: "terms" };
  if (row.pricingComplete) return { label: "Review terms", step: "terms" };
  if (row.exposureReady || row.pricingStarted) return { label: "Review technical pricing", step: "pricing" };
  if (row.exposureStarted) return { label: "View exposure reconstruction", step: "reconstruction" };
  return { label: "Start underwriting", step: "intake" };
}

export function actionPath(row: DashboardSubmission) {
  const { step } = nextAction(row);
  return step === "intake"
    ? `/submissions/${encodeURIComponent(row.id)}/edit`
    : step === "bind" ? "/" : `/treaties/${encodeURIComponent(row.id)}/${step}`;
}

export function isAssigned(row: DashboardSubmission, user: DemoUser) {
  return row.ownerId === user.id ||
    row.ownerName.toLocaleLowerCase() === user.name.toLocaleLowerCase() ||
    row.ownerName.toLocaleLowerCase() === user.email.toLocaleLowerCase();
}

export function localDate(value: string | null) {
  if (!value) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function renewalRows(rows: DashboardSubmission[], now: Date) {
  const bound = new Set(rows.filter(row => row.status === "Bound").map(row => row.treatyKey));
  return rows.filter(row => {
    const inception = localDate(row.inceptionDate);
    return !bound.has(row.treatyKey) && inception?.getFullYear() === now.getFullYear() + 1 &&
      inception.getMonth() === 0 && inception.getDate() === 1;
  });
}

export function dashboardStats(rows: DashboardSubmission[], user: DemoUser, now: Date) {
  const assigned = rows.filter(row => isAssigned(row, user));
  const review = assigned.filter(row => row.status === "InReview" || row.status === "Exceptions");
  const weekEnd = new Date(now);
  weekEnd.setDate(weekEnd.getDate() + 7);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const exposure = assigned.reduce((sum, row) => sum + row.exposureEscalations, 0);
  const pricing = assigned.reduce((sum, row) => sum + row.pricingEscalations, 0);
  const terms = assigned.reduce((sum, row) => sum + row.termsEscalations, 0);
  const inception = new Date(now.getFullYear() + 1, 0, 1);
  const seasonStart = new Date(now.getFullYear(), 9, 1);
  const seasonDays = daysUntil(calendarDate(inception), seasonStart);
  return {
    review: review.length,
    dueThisWeek: review.filter(row => {
      const deadline = localDate(row.quoteDeadline);
      return deadline && deadline >= startToday && deadline <= weekEnd;
    }).length,
    exposure, pricing, terms, exceptions: exposure + pricing + terms,
    renewals: new Set(renewalRows(rows, now).map(row => row.treatyKey)).size,
    daysToInception: daysUntil(calendarDate(inception), now),
    seasonProgress: Math.max(0, Math.min(1,
      -daysUntil(calendarDate(seasonStart), now) / seasonDays,
    )),
    inSeason: now.getMonth() >= 9,
    governanceStatus: rows.some(row => row.governanceStatus === "RED") ? "RED" as const
      : rows.some(row => row.governanceStatus === "AMBER") ? "AMBER" as const : "GREEN" as const,
    releasesOnHold: rows.filter(row => row.releaseBlocked).length,
  };
}

export function filterDashboard(rows: DashboardSubmission[], filter: DashboardFilter, user: DemoUser, now: Date) {
  if (filter === "renewals") return renewalRows(rows, now);
  const governanceAlerts = rows.some(row => row.governanceStatus === "RED" || row.governanceStatus === "AMBER");
  return rows.filter(row => filter === "all" ||
    (filter === "review" && isAssigned(row, user) && ["InReview", "Exceptions"].includes(row.status)) ||
    (filter === "exceptions" && isAssigned(row, user) &&
      row.exposureEscalations + row.pricingEscalations + row.termsEscalations > 0) ||
    (filter === "governance" && (row.governanceStatus !== null) &&
      (!governanceAlerts || row.governanceStatus !== "GREEN")));
}

const ownerCollator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

export function sortDashboard(
  rows: DashboardSubmission[],
  sort: DashboardSort = { column: "updatedAt", direction: "descending" },
) {
  const updated = (row: DashboardSubmission) => localDate(row.updatedAt)?.getTime() ?? null;
  const value = (row: DashboardSubmission) => sort.column === "updatedAt" ? updated(row) : row[sort.column];
  return [...rows].sort((a, b) => {
    const left = value(a), right = value(b);
    if (left == null || right == null) return left == null ? right == null ? 0 : 1 : -1;
    const comparison = typeof left === "number" && typeof right === "number"
      ? left - right : ownerCollator.compare(String(left), String(right));
    return comparison * (sort.direction === "ascending" ? 1 : -1) ||
      (updated(b) ?? -Infinity) - (updated(a) ?? -Infinity) || 0;
  });
}
