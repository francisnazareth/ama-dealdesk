// @vitest-environment node
import { Readable } from "node:stream";
import { ConfidentialClientApplication } from "@azure/msal-node";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authorityMatrix } from "./bind-authority.mjs";
import { redeemWorkIqToken, workIqSettings, workIqUserCredentials } from "./workiq-auth.mjs";
import { readMcpResponse, WorkIqMcpClient } from "./workiq-mcp.mjs";

const endpoint = "https://workiq.svc.cloud.microsoft/mcp";
const scope = "api://workiq.svc.cloud.microsoft/WorkIQAgent.Ask";
const tenantId = "11111111-1111-4111-8111-111111111111";
const clientId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const environment = {
  WORKIQ_ENDPOINT: endpoint, WORKIQ_SCOPE: scope, DEMO_MODE: "true",
  WEBSITE_INSTANCE_ID: "test-instance", MICROSOFT_PROVIDER_AUTHENTICATION_SECRET: "private-client-secret",
};
const idToken = `header.${Buffer.from(JSON.stringify({
  tid: tenantId, aud: clientId, oid: userId, exp: 4102444800, iss: `https://login.microsoftonline.com/${tenantId}/v2.0`,
})).toString("base64url")}.signature`;
const tools = [{ name: "fetch", inputSchema: { type: "object" } }, { name: "retrieve", inputSchema: { type: "object" } }];
const json = (body, headers = {}) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json", ...headers } });
const rpc = (id, result, headers) => json({ jsonrpc: "2.0", id, result }, headers);
const noLog = () => {};

function request(upn = authorityMatrix.demoResetAdministratorUpns[0], roles = ["Underwriter.Write"]) {
  return Object.assign(Readable.from([]), {
    method: "POST",
    headers: {
      host: "atlas.example.test", origin: "https://atlas.example.test",
      "x-ms-client-principal": Buffer.from(JSON.stringify({ claims: [
        { typ: "oid", val: userId }, { typ: "preferred_username", val: upn }, { typ: "name", val: "Test User" },
        ...roles.map(val => ({ typ: "roles", val })),
      ] })).toString("base64"),
      "x-ms-token-aad-id-token": idToken,
      "x-ms-token-aad-refresh-token": "private-refresh-token",
      "x-ms-token-aad-access-token": "original-graph-token",
    },
  });
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("Work IQ delegated token redemption", () => {
  it("verifies the actual MSAL wire scopes with a simulated Entra rejection, without a live token request", async () => {
    const credentials = workIqUserCredentials(request(), { userId }, environment);
    const authority = `https://login.microsoftonline.com/${tenantId}/v2.0`;
    const fetcher = vi.fn(async () => json({
      error: "invalid_grant", error_description: "AADSTS65001: Simulated consent-required response.",
      error_codes: [65001],
    }));
    await expect(redeemWorkIqToken(credentials, [scope, "offline_access"], {
      fetcher, log: noLog,
      createClient: configuration => new ConfidentialClientApplication({
        ...configuration,
        auth: {
          ...configuration.auth, knownAuthorities: ["login.microsoftonline.com"],
          authorityMetadata: JSON.stringify({
            authorization_endpoint: `${authority}/authorize`, token_endpoint: `${authority}/token`,
            issuer: authority, jwks_uri: `${authority}/keys`, end_session_endpoint: `${authority}/logout`,
          }),
        },
      }),
    })).rejects.toMatchObject({ stage: "token", code: "invalid_grant" });
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, options] = fetcher.mock.calls[0];
    const tokenUrl = new URL(url);
    expect(`${tokenUrl.origin}${tokenUrl.pathname}`).toBe(`${authority}/token`);
    const body = new URLSearchParams(options.body);
    expect(new Set(body.get("scope").split(" "))).toEqual(new Set([scope, "offline_access", "openid", "profile"]));
    expect(body.get("grant_type")).toBe("refresh_token");
    expect(body.get("client_id")).toBe(clientId);
  });

  it("uses only trusted identity metadata and never uses a Graph or ID token as an assertion", async () => {
    const req = request();
    const credentials = workIqUserCredentials(req, { userId }, environment);
    const log = vi.fn();
    let msalConfiguration;
    const acquire = vi.fn(async input => {
      await msalConfiguration.system.networkClient.sendPostRequestAsync("https://login.microsoftonline.com/token", {
        body: new URLSearchParams({ scope: [...input.scopes, "openid", "profile"].join(" "), refresh_token: input.refreshToken }).toString(),
      });
      return { accessToken: "private-workiq-token", account: { localAccountId: userId, tenantId } };
    });
    const fetcher = vi.fn(async () => json({ access_token: "private-workiq-token" }));
    const result = await redeemWorkIqToken(credentials, workIqSettings(environment).scopes, {
      createClient: config => { msalConfiguration = config; return { acquireTokenByRefreshToken: acquire }; }, fetcher, log,
    });
    expect(acquire).toHaveBeenCalledWith({ refreshToken: "private-refresh-token", scopes: [scope, "offline_access"] });
    expect(msalConfiguration.auth).toEqual({ clientId, authority: `https://login.microsoftonline.com/${tenantId}`,
      clientSecret: environment.MICROSOFT_PROVIDER_AUTHENTICATION_SECRET });
    expect(msalConfiguration.system.loggerOptions.piiLoggingEnabled).toBe(false);
    expect(result.wireScopes).toEqual([scope, "offline_access", "openid", "profile"]);
    expect(req.headers["x-ms-token-aad-access-token"]).toBe("original-graph-token");
    expect(fetcher.mock.calls[0][1].body).not.toContain("original-graph-token");
    expect(fetcher.mock.calls[0][1].body).not.toContain(idToken);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private-|original-graph-token/);
    expect(log).toHaveBeenCalledWith({ tool: "token/redemption", status: "ok", durationMs: expect.any(Number), resultCount: 1 });
  });

  it("returns the Entra error without exposing any supplied credentials or logging the error body", async () => {
    const credentials = workIqUserCredentials(request(), { userId }, environment);
    const log = vi.fn();
    const errorMessage = `AADSTS65001: Consent required. ${credentials.refreshToken} ${credentials.clientSecret} ${idToken} original-graph-token`;
    await expect(redeemWorkIqToken(credentials, [scope, "offline_access"], {
      createClient: () => ({ acquireTokenByRefreshToken: async () => {
        throw { errorCode: "invalid_grant", errorMessage };
      } }), log,
    })).rejects.toMatchObject({
      stage: "token", code: "invalid_grant",
      message: "AADSTS65001: Consent required. [REDACTED] [REDACTED] [REDACTED] [REDACTED]",
    });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private-|AADSTS|original-graph-token/);
  });

  it("rejects a missing refresh token, mismatched identity and unexpected Work IQ destination", () => {
    const req = request();
    expect(() => workIqUserCredentials(req, { userId: "another-user" }, environment)).toThrow("does not match");
    delete req.headers["x-ms-token-aad-refresh-token"];
    expect(() => workIqUserCredentials(req, { userId }, environment)).toThrow("no refresh token");
    expect(() => workIqSettings({ ...environment, WORKIQ_ENDPOINT: "https://other.example.test/mcp" })).toThrow("Configure WORKIQ_ENDPOINT");
  });

  it("uses an active Easy Auth session even when its metadata ID token has expired", () => {
    const req = request();
    const claims = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8"));
    req.headers["x-ms-token-aad-id-token"] =
      `header.${Buffer.from(JSON.stringify({ ...claims, exp: 1 })).toString("base64url")}.signature`;
    expect(workIqUserCredentials(req, { userId }, environment).refreshToken).toBe("private-refresh-token");
    expect(req.headers["x-ms-token-aad-access-token"]).toBe("original-graph-token");
    expect(() => workIqUserCredentials(req, { userId: "another-user" }, environment)).toThrow("does not match");
  });
});

describe("Work IQ streamable HTTP discovery", () => {
  it("parses JSON and SSE with multiline data, CRLF boundaries split over chunks, and notifications", async () => {
    expect(await readMcpResponse(rpc(1, { tools }), 1)).toEqual({ tools });
    const chunks = [
      ': ping\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\n',
      'event: message\r\ndata: {"jsonrpc":"2.0",\r\ndata: "id":1,"result":',
      JSON.stringify({ tools }) + '}\r',
      '\n\r\n',
    ];
    const response = new Response(new ReadableStream({
      start(controller) { for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk)); controller.close(); },
    }), { headers: { "content-type": "text/event-stream" } });
    expect(await readMcpResponse(response, 1)).toEqual({ tools });
  });

  it("initializes, acknowledges, lists schemas and passes the session and protocol headers without calling tools", async () => {
    const log = vi.fn();
    const fetcher = vi.fn()
      .mockResolvedValueOnce(rpc(1, { protocolVersion: "2025-03-26" }, { "Mcp-Session-Id": "session-one" }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(rpc(2, { tools }));
    const client = new WorkIqMcpClient(endpoint, "private-workiq-token", { fetcher, log });
    await client.initialize();
    expect(await client.listTools()).toEqual(tools);
    expect(fetcher.mock.calls.map(([, options]) => JSON.parse(options.body).method))
      .toEqual(["initialize", "notifications/initialized", "tools/list"]);
    expect(fetcher.mock.calls[1][1].headers).toMatchObject({
      Accept: "application/json, text/event-stream", "Mcp-Session-Id": "session-one", "MCP-Protocol-Version": "2025-03-26",
    });
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).not.toHaveProperty("id");
    expect(log.mock.calls.every(([row]) => Object.keys(row).sort().join() === "durationMs,resultCount,status,tool")).toBe(true);
    expect(JSON.stringify(log.mock.calls)).not.toContain("private-workiq-token");
    await expect(client.request("tools/call", { name: "ask" })).rejects.toMatchObject({ code: "TOOL_FORBIDDEN" });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("continues tool discovery with returned cursors and rejects malformed or RPC error responses", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(rpc(1, { tools: [tools[0]], nextCursor: "page2" }))
      .mockResolvedValueOnce(rpc(2, { tools: [tools[1]] }));
    const client = new WorkIqMcpClient(endpoint, "token", { fetcher, log: noLog });
    expect(await client.listTools()).toEqual(tools);
    expect(JSON.parse(fetcher.mock.calls[1][1].body).params).toEqual({ cursor: "page2" });
    await expect(readMcpResponse(json({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "untrusted detail" } }), 1))
      .rejects.toMatchObject({ code: "RPC_-32602" });
    await expect(readMcpResponse(rpc(99, {}), 1)).rejects.toMatchObject({ code: "RPC_RESPONSE_MISSING" });
    await expect(readMcpResponse(new Response("{", { headers: { "content-type": "application/json" } }), 1))
      .rejects.toMatchObject({ code: "INVALID_JSON" });
  });

  it("aborts stalled SSE replies after eight seconds and logs only status, name, duration and count", async () => {
    vi.useFakeTimers();
    const log = vi.fn();
    const fetcher = vi.fn(async (_url, { signal }) => new Response(new ReadableStream({
      start(controller) { signal.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError"))); },
    }), { headers: { "content-type": "text/event-stream" } }));
    const client = new WorkIqMcpClient(endpoint, "secret", { fetcher, log });
    const result = expect(client.request("tools/list")).rejects.toMatchObject({ code: "MCP_TIMEOUT", status: 504 });
    await vi.advanceTimersByTimeAsync(8000);
    await result;
    expect(log).toHaveBeenCalledWith({ tool: "tools/list", status: "error", durationMs: 8000, resultCount: 0 });
  });
});
