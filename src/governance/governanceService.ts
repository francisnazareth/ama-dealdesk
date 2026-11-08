import { SESSION_STORAGE_KEY } from "../auth";
import type { GovernancePortfolio, GovernanceState } from "./types";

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
        : "Model Governance request failed.",
    );
  }
  return body as T;
}

export const governanceService = {
  async getState(treatyId: string): Promise<GovernanceState> {
    const response = await fetch(
      `/api/governance/${encodeURIComponent(treatyId)}`,
      { headers: headers() },
    );
    return responseJson<GovernanceState>(response);
  },

  async acknowledge(
    treatyId: string,
    findingId: string,
    reason: string,
  ): Promise<GovernanceState> {
    const response = await fetch(
      `/api/governance/${encodeURIComponent(treatyId)}/findings/${encodeURIComponent(findingId)}/acknowledge`,
      {
        method: "POST",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      },
    );
    return responseJson<GovernanceState>(response);
  },

  async getPortfolio(): Promise<GovernancePortfolio> {
    const response = await fetch("/api/governance", { headers: headers() });
    return responseJson<GovernancePortfolio>(response);
  },

  async downloadRecord(treatyId: string) {
    const response = await fetch(
      `/api/governance/${encodeURIComponent(treatyId)}/record`,
      { headers: headers() },
    );
    if (!response.ok) {
      await responseJson(response);
      return;
    }
    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${treatyId}-governance-record.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  },
};
