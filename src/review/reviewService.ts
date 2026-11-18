import { requestHeaders } from "../submission/submissionService";
import type { TreatyReviewEvidence, ValueProvenance } from "../../contracts/generated/typescript/v1_14_0/review_evidence";

export type ProvenanceTarget = { path: string; artifactId: string } | { valueId: string };

async function readResponse(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { headers: requestHeaders(), signal });
  if (!response.ok) {
    const text = await response.text();
    let message = text;
    try { message = JSON.parse(text).error ?? text; } catch { /* Non-JSON HTTP errors remain visible. */ }
    throw new Error(typeof message === "string" && message ? message : `Request failed (${response.status}).`);
  }
  return response;
}

const base = (referenceId: string) => `/api/treaties/${encodeURIComponent(referenceId)}`;

export const reviewService = {
  async provenance(referenceId: string, target: ProvenanceTarget, signal?: AbortSignal): Promise<ValueProvenance> {
    const suffix = "valueId" in target ? `/${encodeURIComponent(target.valueId)}` :
      `?${new URLSearchParams({ artifactId: target.artifactId, path: target.path })}`;
    const value = await (await readResponse(`${base(referenceId)}/provenance${suffix}`, signal)).json() as ValueProvenance;
    if (value.schemaVersion !== "1.14.0" || !value.valueId || !value.source || !value.model || !value.producedBy) {
      throw new Error("The server returned invalid provenance.");
    }
    return value;
  },
  async trail(referenceId: string, signal?: AbortSignal): Promise<TreatyReviewEvidence> {
    const evidence = await (await readResponse(`${base(referenceId)}/decision-trail`, signal)).json() as TreatyReviewEvidence;
    if (evidence.schemaVersion !== "1.14.0" || !Array.isArray(evidence.events) ||
      !Array.isArray(evidence.runs) || typeof evidence.verification?.verified !== "boolean") {
      throw new Error("The server returned an invalid decision trail.");
    }
    return evidence;
  },
  async exportTrail(referenceId: string, format: "json" | "csv") {
    const response = await readResponse(`${base(referenceId)}/decision-trail/export?format=${format}`);
    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${referenceId.replace(/[^a-zA-Z0-9._-]/g, "_")}-decision-trail.${format}`;
    document.body.append(anchor);
    try { anchor.click(); } finally { anchor.remove(); URL.revokeObjectURL(url); }
  },
};
