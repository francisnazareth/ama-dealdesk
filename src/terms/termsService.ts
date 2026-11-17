import { SESSION_STORAGE_KEY } from "../auth";
import type { ContractFields, ContractPreviewData, TermsDraft } from "./types";

function headers(): Record<string, string> {
  const session = localStorage.getItem(SESSION_STORAGE_KEY);
  return session ? { "X-Atlas-Demo-Session": session } : {};
}

async function responseJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof body.error === "string"
        ? body.error
        : "Terms drafting request failed.",
    );
  }
  return body as T;
}

export const termsService = {
  async getPreview(referenceId: string): Promise<ContractPreviewData | null> {
    const response = await fetch(
      `/api/terms-drafts/${encodeURIComponent(referenceId)}/preview`,
      { headers: headers() },
    );
    if (response.status === 202 || response.status === 404) return null;
    return responseJson<ContractPreviewData>(response);
  },

  async getDraft(referenceId: string): Promise<TermsDraft | null> {
    const response = await fetch(
      `/api/terms-drafts/${encodeURIComponent(referenceId)}`,
      { headers: headers() },
    );
    if (response.status === 202 || response.status === 404) return null;
    return responseJson<TermsDraft>(response);
  },

  async resolveEscalation(
    draftId: string,
    escalationKey: string,
    input: {
      action: "APPROVE" | "REJECT";
      reason: string;
      alternativeClauseId?: string;
      rateOnLine?: number;
    },
  ): Promise<TermsDraft> {
    const response = await fetch(
      `/api/terms-drafts/${encodeURIComponent(draftId)}/escalations/${encodeURIComponent(escalationKey)}`,
      {
        method: "POST",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    return responseJson<TermsDraft>(response);
  },

  async saveContent(
    draftId: string,
    input: {
      clauses: Array<{ clauseId: string; title: string; text: string }>;
      subjectivities: Array<{ source: string; text: string }>;
      contractFields?: ContractFields;
      reason: string;
    },
  ): Promise<TermsDraft> {
    const response = await fetch(
      `/api/terms-drafts/${encodeURIComponent(draftId)}/content`,
      {
        method: "PUT",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    return responseJson<TermsDraft>(response);
  },

  async saveLetterheadDefaults(draftId: string, reason: string): Promise<void> {
    const response = await fetch(
      `/api/terms-drafts/${encodeURIComponent(draftId)}/letterhead-defaults`,
      {
        method: "POST",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      },
    );
    await responseJson(response);
  },

  async release(draftId: string): Promise<TermsDraft> {
    const response = await fetch(
      `/api/terms-drafts/${encodeURIComponent(draftId)}/release`,
      { method: "POST", headers: headers() },
    );
    return responseJson<TermsDraft>(response);
  },

  async downloadDocument(draftId: string, fileName: string) {
    const response = await fetch(
      `/api/terms-drafts/${encodeURIComponent(draftId)}/document`,
      { headers: headers() },
    );
    if (!response.ok) {
      await responseJson(response);
      return;
    }
    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
  },
};
