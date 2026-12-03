// @vitest-environment node
import { describe, expect, it } from "vitest";
import { WorkIqMcpClient } from "./workiq-mcp.mjs";
import { fetchPayload, retrievalPayload } from "./broker-context.mjs";

describe.skipIf(process.env.WORKIQ_LIVE_TEST !== "1")("delegated Work IQ live integration", () => {
  it("discovers fetch/retrieve and reads Email, Teams/Meetings and message metadata as a test user", async () => {
    const token = process.env.WORKIQ_TEST_ACCESS_TOKEN;
    if (!token) throw new Error("Provide a short-lived delegated WORKIQ_TEST_ACCESS_TOKEN without printing it.");
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    expect(claims.scp?.split(" ")).toContain("WorkIQAgent.Ask");
    const client = new WorkIqMcpClient("https://workiq.svc.cloud.microsoft/mcp", token);
    await client.initialize();
    const tools = await client.listTools();
    expect(tools.map(tool => tool.name)).toEqual(expect.arrayContaining(["fetch", "retrieve"]));
    for (const names of [["Email"], ["TeamsMessages", "Meetings"]]) {
      const base = { query: "Prior broker correspondence and internal renewal discussion", strategy: "grounding" };
      const args = client.argumentsFor("retrieve", [
        { ...base, capabilities: names.map(name => ({ name })) }, { ...base, capabilities: names },
      ]);
      expect(retrievalPayload(await client.callTool("retrieve", args)).stoppedReason).toBe("completed");
    }
    const args = client.argumentsFor("fetch", [{ entityUrls: ["/me/messages?$top=100&$select=subject,receivedDateTime,from"] }]);
    const payload = fetchPayload(await client.callTool("fetch", args));
    expect(payload.results[0].statusCode).toBe(200);
  }, 90000);
});
