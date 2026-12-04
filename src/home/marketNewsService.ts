import { SESSION_STORAGE_KEY } from "../auth";

export interface MarketNews {
  bullets: string[];
  articles: Array<{ title: string; source: string; date: string | null; url: string; thumbnailUrl?: string | null }>;
  retrievedAt: string;
}

function isArticle(value: unknown): value is MarketNews["articles"][number] {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  if (typeof row.title !== "string" || typeof row.source !== "string" || typeof row.url !== "string" ||
      (row.thumbnailUrl !== undefined && row.thumbnailUrl !== null && typeof row.thumbnailUrl !== "string") ||
      (row.date !== null && (typeof row.date !== "string" || !Number.isFinite(Date.parse(row.date))))) return false;
  try {
    const url = new URL(row.url);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}

function thumbnailUrl(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* Retain readable article cards when optional image metadata is unusable. */ }
  return undefined;
}

export async function loadMarketNews(signal: AbortSignal): Promise<MarketNews> {
  const session = localStorage.getItem(SESSION_STORAGE_KEY);
  const response = await fetch("/api/market-news", {
    credentials: "same-origin", signal,
    headers: session ? { "X-Atlas-Demo-Session": session } : {},
  });
  if (!response.ok) throw new Error("Market news unavailable");
  const value: unknown = await response.json();
  if (!value || typeof value !== "object") throw new Error("Market news unavailable");
  const body = value as Record<string, unknown>;
  if (!Array.isArray(body.bullets) || body.bullets.length !== 3 ||
      !body.bullets.every((bullet: unknown) => typeof bullet === "string" && bullet.trim()) ||
      !Array.isArray(body.articles) || !body.articles.length || body.articles.length > 6 ||
      !body.articles.every(isArticle) || typeof body.retrievedAt !== "string" ||
      !Number.isFinite(Date.parse(body.retrievedAt))) throw new Error("Market news unavailable");
  return {
    bullets: body.bullets,
    articles: body.articles.map(article => ({ ...article, thumbnailUrl: thumbnailUrl(article.thumbnailUrl) })),
    retrievedAt: body.retrievedAt,
  };
}
