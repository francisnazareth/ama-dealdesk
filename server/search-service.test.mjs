// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { SearchService, cleanEmailBody, retrySearch, searchSettings } from "./search-service.mjs";

const settings = { endpoint: "https://search.invalid", openaiEndpoint: "https://openai.invalid",
  index: "atlas-submissions", deployment: "embedding", dimensions: 3 };
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers });
function create(fetcher) {
  return new SearchService(settings, { fetcher, credential: { getToken: vi.fn(async () => ({ token: "test-token" })) }, wait: async () => {} });
}
describe("managed identity hybrid search", () => {
  it("uses keyword, vector and semantic ranking with isolated partitions and optional references", async () => {
    const fetcher = vi.fn(async url => url.includes("/embeddings")
      ? json({ data: [{ index: 0, embedding: [0.1, 0.2, 0.3] }] })
      : json({ value: [{ content: "168 consecutive hours for flood", fileName: "slip.docx",
        section: "Risk Details", locator: "table 2 row 9", docRole: "slip", "@search.score": 1, "@search.rerankerScore": 3.5 }] }));
    const service = create(fetcher);
    expect((await service.SearchSubmission("SUB-ONE", "hours clause for flood"))[0].rerankerScore).toBe(3.5);
    let body = JSON.parse(fetcher.mock.calls[1][1].body);
    expect(body).toMatchObject({ search: "hours clause for flood", filter: "(submissionId eq 'SUB-ONE' and isReference eq false)",
      queryType: "semantic", semanticConfiguration: "default", vectorFilterMode: "preFilter" });
    expect(body.vectorQueries[0]).toMatchObject({ kind: "vector", fields: "contentVector", k: 50 });
    await service.SearchSubmission("SUB-TWO", "sanctions", 3, true, ["slip"]);
    body = JSON.parse(fetcher.mock.lastCall[1].body);
    expect(body.filter).toBe("((submissionId eq 'SUB-TWO' and isReference eq false) or isReference eq true) and (docRole eq 'slip')");
    expect(body.filter).not.toContain("SUB-ONE");
    expect(service.credential.getToken.mock.calls.map(call => call[0])).toEqual([
      "https://cognitiveservices.azure.com/.default", "https://search.azure.com/.default",
      "https://cognitiveservices.azure.com/.default", "https://search.azure.com/.default",
    ]);
    await expect(service.SearchSubmission("SUB-ONE' or true", "hours")).rejects.toMatchObject({ status: 400 });
    await expect(service.SearchSubmission("SUB-ONE", "hours", 3, false, ["unknown"])).rejects.toMatchObject({ status: 400 });
  });
  it("retries 429/503 at most five times and respects Retry-After", async () => {
    const operation = vi.fn().mockRejectedValue(Object.assign(new Error("Busy"), { status: 503, retryAfterMs: 7000 }));
    const wait = vi.fn(async () => {});
    await expect(retrySearch(operation, wait)).rejects.toThrow("Busy");
    expect(operation).toHaveBeenCalledTimes(5);
    expect(wait.mock.calls.every(([milliseconds]) => milliseconds >= 7000)).toBe(true);
    const fetcher = vi.fn(async () => json({}, 503, { "retry-after": "7" }));
    const service = new SearchService(settings, { fetcher, credential: { getToken: async () => ({ token: "test-token" }) }, wait });
    await expect(service.write([{ id: "one", "@search.action": "mergeOrUpload" }])).rejects.toMatchObject({ status: 503 });
    expect(fetcher).toHaveBeenCalledTimes(5);
  });
  it("rejects wrong embedding dimensions without querying Search", async () => {
    const fetcher = vi.fn(async () => json({ data: [{ index: 0, embedding: [0.1] }] }));
    await expect(create(fetcher).SearchSubmission("SUB-ONE", "hours")).rejects.toMatchObject({ status: 502 });
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it("indexes cleaned email immediately with deterministic IDs and removes leftovers", async () => {
    const writes = [];
    const fetcher = vi.fn(async (url, options) => {
      const input = JSON.parse(options.body);
      if (url.includes("/embeddings")) return json({ data: input.input.map((_, index) => ({ index, embedding: [0.1, 0.2, 0.3] })) });
      if (url.includes("/docs/search")) return json({ value: [{ id: "stale-email" }] });
      writes.push(input.value);
      return json({ value: input.value.map(row => ({ key: row.id, status: true, statusCode: 200 })) });
    });
    const bundle = { submissionId: "SUB-ONE", subject: "Weserstein renewal", emailBodyHtml: "<p>Please quote.</p><p>Kind regards<br>Signature</p>",
      receivedAt: "2026-11-14T00:00:00Z" };
    expect(await create(fetcher).indexEmail(bundle)).toEqual({ email: 1 });
    expect(writes[0][0]).toMatchObject({ docRole: "email", fileName: "email.html", content: "Subject: Weserstein renewal\n\nPlease quote." });
    expect(writes[1]).toEqual([{ id: "stale-email", "@search.action": "delete" }]);
    const id = writes[0][0].id;
    await create(fetcher).indexEmail(bundle);
    expect(writes[2][0].id).toBe(id);
    expect(cleanEmailBody("<script>hidden</script>Risk &amp; exposure\nDisclaimer\nprivate")).toBe("Risk & exposure");
  });
  it("fails fast on missing settings and normalizes the OpenAI v1 endpoint", () => {
    expect(() => searchSettings({})).toThrow("AZURE_SEARCH_ENDPOINT");
    expect(searchSettings({ AZURE_SEARCH_ENDPOINT: "https://search.invalid", AZURE_OPENAI_ENDPOINT: "https://openai.invalid/openai/v1",
      AZURE_OPENAI_EMBEDDING_DEPLOYMENT: "embedding" }).openaiEndpoint).toBe("https://openai.invalid");
  });
});
