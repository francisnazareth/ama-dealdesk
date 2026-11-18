import { SESSION_STORAGE_KEY } from "../auth";
import type { SubmissionDraftSummary } from "../submission/types";
import type { DashboardExceptions, DashboardSubmission } from "./dashboard";

export interface HomeData {
  submissions: DashboardSubmission[];
  drafts: SubmissionDraftSummary[];
  exceptions: DashboardExceptions;
}

export async function loadHomeData(): Promise<HomeData> {
  const session = localStorage.getItem(SESSION_STORAGE_KEY);
  const response = await fetch("/api/home-dashboard", {
    credentials: "same-origin",
    headers: session ? { "X-Atlas-Demo-Session": session } : {},
  });
  if (!response.ok) {
    const body = await response.json() as { error?: string };
    throw new Error(body.error ?? `Dashboard request failed (${response.status}).`);
  }

  return response.json() as Promise<HomeData>;
}

export async function assignOwner(submissionId: string, userId: string | null): Promise<
  Pick<DashboardSubmission, "ownerId" | "ownerName" | "updatedAt">
> {
  const session = localStorage.getItem(SESSION_STORAGE_KEY);
  const response = await fetch(`/api/submissions/${encodeURIComponent(submissionId)}/owner`, {
    method: "PATCH", credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(session ? { "X-Atlas-Demo-Session": session } : {}) },
    body: JSON.stringify({ userId }),
  });
  if (!response.ok) {
    const body = await response.json() as { error?: string };
    throw new Error(body.error ?? `Assignment failed (${response.status}).`);
  }
  return response.json() as Promise<Pick<DashboardSubmission, "ownerId" | "ownerName" | "updatedAt">>;
}
