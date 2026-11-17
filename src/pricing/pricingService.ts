import { SESSION_STORAGE_KEY } from "../auth";
import type {
  BiAdjustmentApproval,
  BiAdjustmentReview,
  PricingLayerAction,
  QuotedLayerInput,
  TechnicalPricingResult,
} from "./types";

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
        : "Technical pricing request failed.",
    );
  }
  return body as T;
}

export const pricingService = {
  async saveParticipation(resultId: string, input: { ourLinePct: number; placementRole: "Lead" | "Follow" }): Promise<TechnicalPricingResult> {
    return responseJson<TechnicalPricingResult>(await fetch(`/api/technical-pricing/${encodeURIComponent(resultId)}/participation`, {
      method: "PUT", headers: { ...headers(), "Content-Type": "application/json" }, body: JSON.stringify(input),
    }));
  },
  async getResult(referenceId: string): Promise<TechnicalPricingResult | null> {
    const response = await fetch(
      `/api/technical-pricing/${encodeURIComponent(referenceId)}`,
      { headers: headers() },
    );
    if (response.status === 202) return null;
    if (response.status === 404) return null;
    return responseJson<TechnicalPricingResult>(response);
  },

  async getBiAdjustment(resultId: string): Promise<BiAdjustmentReview> {
    const response = await fetch(
      `/api/technical-pricing/${encodeURIComponent(resultId)}/bi-adjustment`,
      { headers: headers() },
    );
    return responseJson<BiAdjustmentReview>(response);
  },

  async approveBiAdjustment(resultId: string, approval: BiAdjustmentApproval): Promise<{ requestId: string }> {
    const response = await fetch(
      `/api/technical-pricing/${encodeURIComponent(resultId)}/bi-adjustment`,
      {
        method: "POST",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify(approval),
      },
    );
    return responseJson<{ requestId: string }>(response);
  },

  async decideLayer(
    resultId: string,
    layer: string,
    action: PricingLayerAction,
    reason: string,
    rateOnLine?: number,
  ): Promise<TechnicalPricingResult> {
    const response = await fetch(
      `/api/technical-pricing/${encodeURIComponent(resultId)}/layers/${encodeURIComponent(layer)}/decision`,
      {
        method: "POST",
        headers: {
          ...headers(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action, reason, rateOnLine }),
      },
    );
    return responseJson<TechnicalPricingResult>(response);
  },

  async quoteLayer(resultId: string, layer: string, input: QuotedLayerInput): Promise<TechnicalPricingResult> {
    const response = await fetch(
      `/api/technical-pricing/${encodeURIComponent(resultId)}/layers/${encodeURIComponent(layer)}/decision`,
      {
        method: "POST",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    return responseJson<TechnicalPricingResult>(response);
  },
};
