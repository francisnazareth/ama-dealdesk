import { buildMarketNews, cacheableMarketNews } from "./market-news.mjs";
import { getNow } from "./clock.mjs";

export function createMarketNewsApi({
  sendJson, authorize, getCache, build = buildMarketNews, now = getNow, logger = console,
}) {
  let inFlight;
  let lastSuccessful;
  const log = (status, start) => logger.warn({
    query: null, status, duration: Math.round(performance.now() - start), resultCount: 0,
  });

  async function load() {
    let record;
    const start = performance.now();
    try {
      const cache = await getCache();
      record = await cache.read();
      if (record?.body) lastSuccessful = record.body;
      const claim = await cache.claim(record, now());
      if (!claim) {
        const latest = await cache.read();
        if (latest?.body) lastSuccessful = latest.body;
        return latest?.body ?? lastSuccessful ?? null;
      }
      const value = cacheableMarketNews(await build());
      lastSuccessful = await cache.complete(claim, value);
      return lastSuccessful;
    } catch {
      log("unavailable_using_cache", start);
      return record?.body ?? lastSuccessful ?? null;
    }
  }

  return async (request, response, pathname) => {
    if (pathname !== "/api/market-news") return false;
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Market news is read-only." });
      return true;
    }
    authorize(request);
    if (new URL(request.url, "http://localhost").search) {
      sendJson(response, 400, { error: "Market news accepts no query parameters; only configured public queries are permitted." });
      return true;
    }
    if (!inFlight) inFlight = load().finally(() => { inFlight = undefined; });
    const result = await inFlight;
    sendJson(response, result ? 200 : 503, result ?? { error: "Market news unavailable" });
    return true;
  };
}
