// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createNewsClient } from "./market-news.mjs";

describe.skipIf(process.env.WEBIQ_LIVE_TEST !== "1")("Web IQ live news integration", () => {
  it("returns HTTP 200 and at least one result for a configured public query", async () => {
    const client = createNewsClient({
      fetcher: async (url, options) => {
        const response = await fetch(url, options);
        expect(response.status).toBe(200);
        return response;
      },
    });
    const results = await client.search(client.queries[0]);
    expect(results.length).toBeGreaterThan(0);
  }, 30000);
});
