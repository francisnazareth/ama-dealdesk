import { SESSION_STORAGE_KEY } from "../auth";
import type {
  EscalationResolutionAction,
  ExposureReconstructionResult,
} from "./types";

function sessionHeaders(): Record<string, string> {
  const session = localStorage.getItem(SESSION_STORAGE_KEY);
  return session ? { "X-Atlas-Demo-Session": session } : {};
}

async function responseJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof body.error === "string"
        ? body.error
        : "Exposure reconstruction request failed.",
    );
  }
  return body as T;
}

export const reconstructionService = {
  async getResult(referenceId: string): Promise<ExposureReconstructionResult | null> {
    const response = await fetch(
      `/api/exposure-reconstruction/${encodeURIComponent(referenceId)}`,
      { headers: sessionHeaders() },
    );
    if (response.status === 404) return null;
    return responseJson<ExposureReconstructionResult>(response);
  },

  async resolveFinding(
    resultId: string,
    findingId: string,
    action: EscalationResolutionAction,
    comment: string,
  ): Promise<ExposureReconstructionResult> {
    const response = await fetch(
      `/api/exposure-reconstruction/${encodeURIComponent(resultId)}/findings/${encodeURIComponent(findingId)}/resolve`,
      {
        method: "POST",
        headers: {
          ...sessionHeaders(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action, comment }),
      },
    );
    return responseJson<ExposureReconstructionResult>(response);
  },
};
