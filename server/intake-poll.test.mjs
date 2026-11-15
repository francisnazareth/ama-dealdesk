// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIntakePoll } from "./intake-poll.mjs";

const azure = vi.hoisted(() => ({ getToken: vi.fn() }));
vi.mock("@azure/identity", () => ({
  DefaultAzureCredential: class { getToken = azure.getToken; },
}));
const workflowApi = "https://management.azure.com/subscriptions/ce7a58d1-520e-4caa-9d50-a91a2b6d9066/resourceGroups/rg-ama-2027/providers/Microsoft.Logic/workflows/la-email-from-broker";
const portalUrl = "https://portal.azure.com/#@caldova27253403.onmicrosoft.com/resource/subscriptions/ce7a58d1-520e-4caa-9d50-a91a2b6d9066/resourceGroups/rg-ama-2027/providers/Microsoft.Logic/workflows/la-email-from-broker/logicApp";
const triggerName = "Shared mailbox (V2)";
const discovery = () => new Response(JSON.stringify({
  value: [{ name: triggerName, properties: { state: "Enabled" } }],
}));
const actor = { userId: "test-presenter", email: "presenter@example.invalid" };
const storageError = statusCode => Object.assign(new Error("Blob conflict"), { statusCode });

describe("immediate intake poll", () => {
  let handler, deps, blob, state, sequence, fetcher, events;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("LOGICAPP_WORKFLOW_URL", portalUrl);
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    state = undefined;
    sequence = 0;
    events = [];
    blob = {
      getProperties: vi.fn(async () => {
        if (!state) throw storageError(404);
        return { ...state };
      }),
      uploadData: vi.fn(async (_body, options) => {
        if (options.conditions.ifNoneMatch === "*" && state) throw storageError(412);
        if (options.conditions.ifMatch && options.conditions.ifMatch !== state?.etag) throw storageError(412);
        state = { etag: String(++sequence), metadata: options.metadata };
      }),
    };
    deps = {
      getBackend: () => ({ submissions: { getBlockBlobClient: () => blob } }),
      uploadJson: vi.fn(async (_container, path, event) => events.push({ path, event })),
      parseActor: vi.fn(() => actor),
    };
    azure.getToken.mockReset().mockResolvedValue({ token: "secret-access-token" });
    fetcher = vi.fn(async (_url, options) => options.method === "GET" ? discovery() : new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetcher);
    handler = createIntakePoll(deps);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  async function call(handle = handler, method = "POST") {
    const response = {
      writeHead: vi.fn(), end: vi.fn(), setHeader: vi.fn(),
    };
    expect(await handle({ method, headers: {} }, response, "/api/intake/poll-now")).toBe(true);
    return { status: response.writeHead.mock.calls[0][0], headers: response.writeHead.mock.calls[0][1],
      body: JSON.parse(response.end.mock.calls[0][0]) };
  }
  const runs = () => fetcher.mock.calls.filter(([, options]) => options.method === "POST");
  it.each([200, 202])("runs the configured ARM trigger and records HTTP %i without logging the token", async status => {
    fetcher.mockImplementation(async (_url, options) => options.method === "GET" ? discovery() : new Response(null, { status }));
    expect(await call()).toMatchObject({ status, body: { status: "poll_requested" } });
    expect(azure.getToken).toHaveBeenCalledWith("https://management.azure.com/.default", expect.any(Object));
    expect(fetcher).toHaveBeenNthCalledWith(1, `${workflowApi}/triggers?api-version=2019-05-01`,
      expect.objectContaining({ method: "GET", headers: { Authorization: "Bearer secret-access-token" } }));
    expect(fetcher).toHaveBeenNthCalledWith(2,
      `${workflowApi}/triggers/${encodeURIComponent(triggerName)}/run?api-version=2019-05-01`,
      expect.objectContaining({ method: "POST", headers: { Authorization: "Bearer secret-access-token" }, redirect: "error", signal: expect.any(AbortSignal) }),
    );
    expect(events).toEqual([{ path: expect.stringMatching(/^\.intake\/poll-events\/.+\.json$/),
      event: expect.objectContaining({ pipelineEvent: "intake.poll_requested", actor, details: { status, azureStatus: status } }) }]);
    expect(JSON.stringify(console.info.mock.calls)).not.toContain("secret-access-token");
  });
  it.each([undefined, "  "])("returns 501 when the single URL is missing or blank (%s) without acquiring a token", async value => {
    vi.stubEnv("LOGICAPP_WORKFLOW_URL", value);
    expect((await call()).status).toBe(501);
    expect(fetcher).not.toHaveBeenCalled();
    expect(azure.getToken).not.toHaveBeenCalled();
    expect(blob.getProperties).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith("Intake poll is not configured", { missing: ["LOGICAPP_WORKFLOW_URL"] });
    expect(events[0].event.details).toEqual({ status: 501 });
  });
  it("throttles across handler instances and restarts until the full five seconds have elapsed", async () => {
    expect((await call()).status).toBe(202);
    vi.setSystemTime(Date.now() + 4999);
    expect(await call(createIntakePoll(deps))).toMatchObject({ status: 429, headers: { "Retry-After": "5" } });
    expect(runs()).toHaveLength(1);
    vi.setSystemTime(Date.now() + 1);
    expect((await call(createIntakePoll(deps))).status).toBe(202);
    expect(runs()).toHaveLength(2);
    expect(events.map(item => item.event.details.status)).toEqual([202, 429, 202]);
  });
  it("admits only one of two simultaneous polls through the atomic storage condition", async () => {
    const results = await Promise.all([call(), call(createIntakePoll(deps))]);
    expect(results.map(result => result.status).sort()).toEqual([202, 429]);
    expect(runs()).toHaveLength(1);
  });
  it.each(["discovery", "run"])("passes Azure %s errors through as 502 and records both statuses", async stage => {
    fetcher.mockImplementation(async (_url, options) => {
      if (stage === "run" && options.method === "GET") return discovery();
      return new Response(JSON.stringify({ error: { code: "AuthorizationFailed", message: "Trigger execution is forbidden." } }), { status: 403 });
    });
    expect(await call()).toMatchObject({ status: 502, body: { error: "Trigger execution is forbidden.", azureStatus: 403 } });
    expect(events[0].event.details).toEqual({ status: 502, azureStatus: 403 });
  });
  it.each([workflowApi, portalUrl.replace("@caldova27253403.onmicrosoft.com/", "")])("accepts a copied ARM or tenant-free portal workflow URL: %s", async value => {
    vi.stubEnv("LOGICAPP_WORKFLOW_URL", value);
    expect((await call()).status).toBe(202);
    expect(runs()[0][0]).toBe(`${workflowApi}/triggers/${encodeURIComponent(triggerName)}/run?api-version=2019-05-01`);
  });
  it.each([
    "https://example.invalid" + workflowApi.slice("https://management.azure.com".length),
    portalUrl.replace("https://portal.azure.com/", "http://portal.azure.com/"),
    portalUrl.replace("https://portal.azure.com/", "https://user:password@portal.azure.com/"),
    portalUrl.replace("la-email-from-broker", "other%2Ftriggers%2Fmanual"),
    "not a URL",
  ])("rejects invalid targets before acquiring credentials or making requests: %s", async value => {
    vi.stubEnv("LOGICAPP_WORKFLOW_URL", value);
    expect((await call()).status).toBe(501);
    expect(fetcher).not.toHaveBeenCalled();
    expect(azure.getToken).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith("Intake poll has an invalid LOGICAPP_WORKFLOW_URL");
  });
  it("caches discovered triggers, refreshes after five minutes and rediscovers when the URL changes", async () => {
    expect((await call()).status).toBe(202);
    vi.setSystemTime(Date.now() + 8000);
    expect((await call()).status).toBe(202);
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "GET")).toHaveLength(1);
    vi.setSystemTime(Date.now() + 300_000);
    expect((await call()).status).toBe(202);
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "GET")).toHaveLength(2);
    vi.stubEnv("LOGICAPP_WORKFLOW_URL", portalUrl.replace("la-email-from-broker", "other-mailbox"));
    vi.setSystemTime(Date.now() + 8000);
    expect((await call()).status).toBe(202);
    expect(runs().at(-1)[0]).toContain("/workflows/other-mailbox/triggers/");
  });
  it.each([
    { value: [] },
    { value: [{ name: "disabled", properties: { state: "Disabled" } }] },
    { value: [{ name: "first", properties: { state: "Enabled" } }, { name: "second", properties: { state: "Enabled" } }] },
    { value: [{ name: triggerName, properties: { state: "Enabled" } }], nextLink: "https://example.invalid/triggers" },
  ])("does not guess or run a trigger when discovery is empty, disabled, ambiguous or incomplete", async payload => {
    fetcher.mockResolvedValue(new Response(JSON.stringify(payload)));
    expect(await call()).toMatchObject({ status: 502, body: { error: "The Logic App must have exactly one enabled trigger for automatic mailbox polling." } });
    expect(runs()).toHaveLength(0);
  });
  it("rediscovers the trigger after a cached trigger is no longer found", async () => {
    expect((await call()).status).toBe(202);
    vi.setSystemTime(Date.now() + 8000);
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Trigger not found." } }), { status: 404 }));
    expect(await call()).toMatchObject({ status: 502, body: { error: "Trigger not found.", azureStatus: 404 } });
    vi.setSystemTime(Date.now() + 8000);
    expect((await call()).status).toBe(202);
    expect(fetcher.mock.calls.filter(([, options]) => options.method === "GET")).toHaveLength(2);
  });
  it("handles authentication, transport and malformed Azure failures without logging sensitive error text", async () => {
    azure.getToken.mockRejectedValueOnce(new Error("Sensitive secret-access-token"));
    expect((await call()).status).toBe(502);
    expect(fetcher).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + 5000);
    fetcher.mockRejectedValueOnce(new Error("Sensitive secret-access-token"));
    expect((await call()).status).toBe(502);
    vi.setSystemTime(Date.now() + 5000);
    fetcher.mockResolvedValueOnce(new Response("not JSON", { status: 503 }));
    expect(await call()).toMatchObject({ status: 502, body: { azureStatus: 503 } });
    expect(JSON.stringify(console.error.mock.calls)).not.toContain("secret-access-token");
  });
  it("fails closed when the shared throttle cannot be read and logs timeline persistence failures", async () => {
    blob.getProperties.mockRejectedValue(storageError(503));
    deps.uploadJson.mockRejectedValue(storageError(503));
    expect((await call()).status).toBe(502);
    expect(fetcher).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith("Intake poll timeline persistence failed", expect.objectContaining({ status: 502 }));
  });
  it("keeps the endpoint demo-gated, session-authorized and POST-only", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    expect((await call()).status).toBe(404);
    expect(deps.parseActor).not.toHaveBeenCalled();
    vi.stubEnv("DEMO_MODE", "true");
    expect((await call(handler, "GET")).status).toBe(405);
    expect(deps.parseActor).toHaveBeenCalledOnce();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
