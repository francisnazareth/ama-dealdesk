import { requestHeaders } from "./submissionService";

export interface BrokerContextSource {
  id: string;
  type: "email" | "teams" | "meeting";
  title: string;
  url: string;
  date: string | null;
}
export interface BrokerContext {
  emailCount: number;
  lastContact: string | null;
  bullets: Array<{ label: "Broker" | "Internal"; text: string; sourceIds: string[] }>;
  sources: BrokerContextSource[];
  retrievedAt: string;
  stale: boolean;
}
export type BrokerContextLoader = (submissionId: string, signal: AbortSignal) => Promise<BrokerContext>;

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const validDate = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
function validContext(value: unknown): value is BrokerContext {
  if (!record(value) || typeof value.emailCount !== "number" || !Number.isInteger(value.emailCount) ||
      value.emailCount < 0 || value.emailCount > 100 || !(value.lastContact === null || validDate(value.lastContact)) ||
      !validDate(value.retrievedAt) || typeof value.stale !== "boolean" ||
      !Array.isArray(value.sources) || !Array.isArray(value.bullets) || value.bullets.length > 6) return false;
  const sources = new Map<string, string>();
  for (const source of value.sources) {
    if (!record(source) || typeof source.id !== "string" || typeof source.title !== "string" ||
        !["email", "teams", "meeting"].includes(String(source.type)) ||
        typeof source.url !== "string" || !source.url.startsWith("https://") ||
        !(source.date === null || validDate(source.date))) return false;
    sources.set(source.id, String(source.type));
  }
  return value.bullets.every(bullet => record(bullet) && ["Broker", "Internal"].includes(String(bullet.label)) &&
    typeof bullet.text === "string" && Array.isArray(bullet.sourceIds) && bullet.sourceIds.length > 0 &&
    bullet.sourceIds.every(id => typeof id === "string" && sources.has(id) &&
      (sources.get(id) === "email" ? "Broker" : "Internal") === bullet.label));
}

export const loadBrokerContext: BrokerContextLoader = async (submissionId, signal) => {
  const response = await fetch(`/api/submissions/${encodeURIComponent(submissionId)}/broker-context`, {
    credentials: "same-origin", redirect: "error", cache: "no-store", headers: requestHeaders(), signal,
  });
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) throw new Error("Context unavailable");
  const result: unknown = await response.json();
  if (!validContext(result)) throw new Error("Context unavailable");
  return result;
};
