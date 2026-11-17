import type { ContractPreviewData, TermsDraft } from "../terms/types";
import type { BindApproval, BindContext, BindState, BindUser } from "./types";

async function json<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(url, { method, headers: body === undefined ? {} : { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value = await response.json();
  if (!response.ok) throw new Error(typeof value.error === "string" ? value.error : `Bind request failed (HTTP ${response.status}).`);
  return value as T;
}
export const bindService = {
  async principal(): Promise<BindUser | null> {
    const response = await fetch("/api/auth/principal");
    if (response.status === 401) return null;
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "The signed-in identity could not be loaded.");
    return body as BindUser;
  },
  context: (reference: string) => json<BindContext>(`/api/terms-drafts/${encodeURIComponent(reference)}/bind`),
  request: (draftId: string, termsHash: string) => json<{ state: BindState; approval: BindApproval | null }>(
    `/api/terms-drafts/${encodeURIComponent(draftId)}/bind`, "POST", { termsHash }),
  replace: (draftId: string, clauseId: string) => json<TermsDraft>(
    `/api/terms-drafts/${encodeURIComponent(draftId)}/replace-house-standard`, "POST", { clauseId }),
  reset: (draftId: string) => json<{ state: BindState }>(`/api/terms-drafts/${encodeURIComponent(draftId)}/reset-demo`, "POST", {}),
  pending: (continuation?: string) => json<{ approvals: BindApproval[]; continuation: string | null }>(
    `/api/bind-approvals${continuation ? `?continuation=${encodeURIComponent(continuation)}` : ""}`),
  approval: (id: string, partitionKey: string) => json<{ approval: BindApproval; state: BindState; preview: ContractPreviewData }>(
    `/api/bind-approvals/${encodeURIComponent(id)}?partitionKey=${encodeURIComponent(partitionKey)}`),
  decide: (id: string, partitionKey: string, action: "APPROVE" | "REJECT", comment: string) =>
    json<{ state: BindState; approval: BindApproval }>(`/api/bind-approvals/${encodeURIComponent(id)}`, "POST", { partitionKey, action, comment }),
};
