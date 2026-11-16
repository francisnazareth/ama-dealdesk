import type {
  BrokerQueryDraft, BrokerQueryEditedMessage, BrokerQueryOutlookDraft,
} from "../../server/broker-query-template.mjs";
import { requestHeaders } from "./submissionService";

export class BrokerQueryClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly draft?: BrokerQueryOutlookDraft,
  ) { super(message); }
}

export interface BrokerQueryClient {
  draft(submissionId: string): Promise<BrokerQueryDraft>;
  createOutlookDraft(submissionId: string, message: BrokerQueryEditedMessage): Promise<BrokerQueryOutlookDraft>;
  recordCopy(submissionId: string, message: BrokerQueryEditedMessage): Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function createBrokerQueryClient(fetcher: typeof fetch = fetch): BrokerQueryClient {
  async function post<T>(submissionId: string, action: string, body: unknown): Promise<T> {
    const response = await fetcher(`/api/submissions/${encodeURIComponent(submissionId)}/broker-query/${action}`, {
      method: "POST", credentials: "same-origin", redirect: "error",
      headers: { "Content-Type": "application/json", ...requestHeaders() },
      body: JSON.stringify(body),
    });
    if (!response.headers.get("content-type")?.includes("application/json")) {
      throw new BrokerQueryClientError("The broker query service is unavailable. Check your sign-in and try again.", response.status, "INVALID_RESPONSE");
    }
    const payload: unknown = await response.json();
    if (!response.ok) {
      const saved = isRecord(payload) && isRecord(payload.draft) &&
        typeof payload.draft.id === "string" && typeof payload.draft.webLink === "string"
        ? { id: payload.draft.id, webLink: payload.draft.webLink } : undefined;
      throw new BrokerQueryClientError(
        isRecord(payload) && typeof payload.error === "string" ? payload.error : `Broker query request failed (HTTP ${response.status}).`,
        response.status, isRecord(payload) && typeof payload.code === "string" ? payload.code : "REQUEST_FAILED", saved,
      );
    }
    return payload as T;
  }
  return {
    draft(submissionId) {
      return post(submissionId, "draft", { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    },
    async createOutlookDraft(submissionId, message) {
      try { return await post(submissionId, "outlook-draft", message); }
      catch (error) {
        if (!(error instanceof BrokerQueryClientError) || error.status !== 401 || error.code !== "GRAPH_TOKEN_EXPIRED") throw error;
      }
      let refreshed: Response;
      try {
        refreshed = await fetcher("/.auth/refresh", { credentials: "same-origin", redirect: "error", cache: "no-store" });
      } catch {
        throw new BrokerQueryClientError("Your Outlook sign-in could not be refreshed. Sign in again or copy this query.", 401, "GRAPH_UNAVAILABLE");
      }
      if (!refreshed.ok) {
        throw new BrokerQueryClientError("Your Outlook sign-in could not be refreshed. Sign in again or copy this query.", 401, "GRAPH_UNAVAILABLE");
      }
      return post(submissionId, "outlook-draft", message);
    },
    async recordCopy(submissionId, message) {
      await post(submissionId, "copied", {
        to: message.to, cc: message.cc, issueIds: message.issueIds, warningsHash: message.warningsHash,
      });
    },
  };
}

export const brokerQueryClient = createBrokerQueryClient();
