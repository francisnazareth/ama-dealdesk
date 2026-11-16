import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrokerQueryEditedMessage } from "../../server/broker-query-template.mjs";
import { createBrokerQueryClient } from "./brokerQueryService";

const message: BrokerQueryEditedMessage = {
  to: "alex@example.test", cc: "", subject: "Subject", body: "Reviewed body", issueIds: ["loss"], warningsHash: "hash",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

afterEach(() => vi.restoreAllMocks());

describe("broker query HTTP client", () => {
  it("refreshes Easy Auth once on expiry, then retries the same draft request once", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ error: "Expired", code: "GRAPH_TOKEN_EXPIRED" }, 401))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(json({ id: "graph-id", webLink: "https://outlook.office.com/mail/drafts/id/graph-id" }, 201));
    const client = createBrokerQueryClient(fetcher);
    const result = await client.createOutlookDraft("SUB-test", message);
    expect(result.id).toBe("graph-id");
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([
      "/api/submissions/SUB-test/broker-query/outlook-draft", "/.auth/refresh",
      "/api/submissions/SUB-test/broker-query/outlook-draft",
    ]);
    expect(fetcher.mock.calls[1][1]?.credentials).toBe("same-origin");
    expect(fetcher.mock.calls[2][1]?.body).toBe(fetcher.mock.calls[0][1]?.body);
  });

  it("does not enter a retry loop after a second 401 or refresh failure", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ error: "Expired", code: "GRAPH_TOKEN_EXPIRED" }, 401))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(json({ error: "Still expired", code: "GRAPH_TOKEN_EXPIRED" }, 401));
    await expect(createBrokerQueryClient(fetcher).createOutlookDraft("SUB-test", message)).rejects.toMatchObject({ status: 401 });
    expect(fetcher).toHaveBeenCalledTimes(3);
    const failedRefresh = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ error: "Expired", code: "GRAPH_TOKEN_EXPIRED" }, 401))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(createBrokerQueryClient(failedRefresh).createOutlookDraft("SUB-test", message)).rejects.toMatchObject({
      status: 401, code: "GRAPH_UNAVAILABLE",
    });
    expect(failedRefresh).toHaveBeenCalledTimes(2);
  });

  it("copies audit metadata only, omitting the email subject and body", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ recorded: true }));
    await createBrokerQueryClient(fetcher).recordCopy("SUB-test", message);
    const sent = JSON.parse(String(fetcher.mock.calls[0][1]?.body)) as Record<string, unknown>;
    expect(sent).toEqual({ to: "alex@example.test", cc: "", issueIds: ["loss"], warningsHash: "hash" });
    expect(sent.body).toBeUndefined();
    expect(sent.subject).toBeUndefined();
  });
});
