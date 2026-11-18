import type { ContractPreviewData, TermsDraft } from "../terms/types";
import type { BindApproval, BindContext, BindState, BindUser, FirmOrderInput, QuoteMessage, QuotePreview } from "./types";

export class BindRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string,
    readonly draft?: { id: string; webLink: string }) { super(message); }
}

async function json<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(url, { method, headers: body === undefined ? {} : { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value = await response.json();
  if (!response.ok) throw new BindRequestError(typeof value.error === "string" ? value.error :
    `Quote request failed (HTTP ${response.status}).`, response.status, value.code, value.draft);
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
    `/api/terms-drafts/${encodeURIComponent(draftId)}/quote-approval`, "POST", { termsHash }),
  quotePreview: (draftId: string, termsHash: string) => json<QuotePreview>(
    `/api/terms-drafts/${encodeURIComponent(draftId)}/quote-preview`, "POST", { termsHash }),
  releaseQuote: async (draftId: string, message: QuoteMessage) => {
    const release = () => json<{ state: BindState; draft: { id: string; webLink: string; attachmentNote?: string } }>(
      `/api/terms-drafts/${encodeURIComponent(draftId)}/quote-release`, "POST", message);
    try { return await release(); }
    catch (error) {
      if (!(error instanceof BindRequestError) || error.status !== 401 || error.code !== "GRAPH_TOKEN_EXPIRED") throw error;
    }
    const refreshed = await fetch("/.auth/refresh", { credentials: "same-origin", redirect: "error", cache: "no-store" });
    if (!refreshed.ok) throw new Error("Outlook sign-in could not be refreshed. Sign in again or copy the quote.");
    return release();
  },
  copyQuote: (draftId: string, message: QuoteMessage) => json<{ state: BindState }>(
    `/api/terms-drafts/${encodeURIComponent(draftId)}/quote-copy`, "POST", message),
  firmOrder: (draftId: string, input: FirmOrderInput) => json<{ state: BindState }>(
    `/api/terms-drafts/${encodeURIComponent(draftId)}/firm-order`, "POST", input),
  bind: (draftId: string, termsHash: string) => json<{ state: BindState }>(
    `/api/terms-drafts/${encodeURIComponent(draftId)}/bind`, "POST", { termsHash }),
  replace: (draftId: string, clauseId: string) => json<TermsDraft>(
    `/api/terms-drafts/${encodeURIComponent(draftId)}/replace-house-standard`, "POST", { clauseId }),
  reset: (reference: string) => json<{ state: BindState }>(`/api/terms-drafts/${encodeURIComponent(reference)}/reset-demo`, "POST", {}),
  pending: (continuation?: string) => json<{ approvals: BindApproval[]; continuation: string | null }>(
    `/api/bind-approvals${continuation ? `?continuation=${encodeURIComponent(continuation)}` : ""}`),
  approval: (id: string, partitionKey: string) => json<{ approval: BindApproval; state: BindState; preview: ContractPreviewData }>(
    `/api/bind-approvals/${encodeURIComponent(id)}?partitionKey=${encodeURIComponent(partitionKey)}`),
  decide: (id: string, partitionKey: string, action: "APPROVE" | "REJECT", comment: string) =>
    json<{ state: BindState; approval: BindApproval }>(`/api/bind-approvals/${encodeURIComponent(id)}`, "POST", { partitionKey, action, comment }),
};
