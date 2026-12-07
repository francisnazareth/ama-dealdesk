import { requestHeaders } from "./submissionService";

export interface BrokerContextSource {
  id: string;
  type: "email" | "teams" | "meeting";
  title: string;
  url: string;
  date: string | null;
  sender?: string | null;
  label?: "Broker" | "Internal";
}
export interface BrokerContextDiagnostics {
  internalRequests: unknown[];
  grounding: Record<string, unknown> | null;
}
export interface BrokerContext {
  emailCount: number;
  lastContact: string | null;
  bullets: Array<{ label: "Broker" | "Internal"; text: string; sourceIds: string[] }>;
  sources: BrokerContextSource[];
  retrievedAt: string;
  stale: boolean;
  retrieval?: { internal: number; internalAccepted: number };
  diagnostics?: BrokerContextDiagnostics;
}
export type BrokerContextLoader = (submissionId: string, signal: AbortSignal,
  options?: { refresh?: boolean; diagnostics?: boolean }) => Promise<BrokerContext>;

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const validDate = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
const validDiagnostics = (value: unknown): value is BrokerContextDiagnostics => record(value) &&
  Array.isArray(value.internalRequests) && (value.grounding === null || record(value.grounding));
export class BrokerContextError extends Error {
  constructor(message: string, readonly diagnostics?: BrokerContextDiagnostics) { super(message); }
}
function validContext(value: unknown): value is BrokerContext {
  if (!record(value) || typeof value.emailCount !== "number" || !Number.isInteger(value.emailCount) ||
      value.emailCount < 0 || value.emailCount > 100 || !(value.lastContact === null || validDate(value.lastContact)) ||
      !validDate(value.retrievedAt) || typeof value.stale !== "boolean" ||
      !Array.isArray(value.sources) || !Array.isArray(value.bullets) || value.bullets.length > 6 ||
      (value.diagnostics !== undefined && !validDiagnostics(value.diagnostics)) ||
      (value.retrieval !== undefined && (!record(value.retrieval) ||
        !Number.isInteger(value.retrieval.internal) || Number(value.retrieval.internal) < 0 ||
        !Number.isInteger(value.retrieval.internalAccepted) || Number(value.retrieval.internalAccepted) < 0))) return false;
  const sources = new Map<string, string>();
  for (const source of value.sources) {
    if (!record(source) || typeof source.id !== "string" || typeof source.title !== "string" ||
        !["email", "teams", "meeting"].includes(String(source.type)) ||
        typeof source.url !== "string" || !source.url.startsWith("https://") ||
        !(source.date === null || validDate(source.date)) ||
        (source.sender !== undefined && source.sender !== null && typeof source.sender !== "string") ||
        (source.label !== undefined && !["Broker", "Internal"].includes(String(source.label))) ||
        (source.type !== "email" && source.label !== undefined && source.label !== "Internal")) return false;
    sources.set(source.id, String(source.label ?? (source.type === "email" ? "Broker" : "Internal")));
  }
  return value.bullets.every(bullet => record(bullet) && ["Broker", "Internal"].includes(String(bullet.label)) &&
    typeof bullet.text === "string" && Array.isArray(bullet.sourceIds) && bullet.sourceIds.length > 0 &&
    bullet.sourceIds.every(id => typeof id === "string" && sources.has(id) &&
      sources.get(id) === bullet.label));
}

export const loadBrokerContext: BrokerContextLoader = async (submissionId, signal, options = {}) => {
  const parameters = new URLSearchParams();
  if (options.refresh || options.diagnostics) parameters.set("refresh", "1");
  if (options.diagnostics) parameters.set("diagnostics", "1");
  const response = await fetch(`/api/submissions/${encodeURIComponent(submissionId)}/broker-context${parameters.size ? `?${parameters}` : ""}`, {
    credentials: "same-origin", redirect: "error", cache: "no-store", headers: requestHeaders(), signal,
  });
  if (!response.headers.get("content-type")?.includes("application/json")) throw new BrokerContextError("Context unavailable");
  const result: unknown = await response.json();
  if (!response.ok || !validContext(result)) {
    const diagnostics = record(result) && validDiagnostics(result.diagnostics) ? result.diagnostics : undefined;
    throw new BrokerContextError("Context unavailable", diagnostics);
  }
  return result;
};
