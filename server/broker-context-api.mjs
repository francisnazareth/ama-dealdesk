import { authenticatedBindUser, BindError } from "./bind-authority.mjs";
import { BrokerQueryError } from "./broker-query.mjs";
import { workIqSettings, workIqTenantId, workIqUserCredentials, redeemWorkIqToken, WorkIqError } from "./workiq-auth.mjs";
import { WorkIqMcpClient } from "./workiq-mcp.mjs";
import { buildBrokerContext, EMPTY_BROKER_CONTEXT, resolveBrokerContext } from "./broker-context.mjs";
import { brokerContextBasis, brokerContextKey } from "./broker-context-cache.mjs";

export function createBrokerContextApi({
  sendJson, parseActor, loadContext, getCache, environment = process.env,
  redeemToken = redeemWorkIqToken, createClient = (endpoint, token) => new WorkIqMcpClient(endpoint, token),
  buildContext = buildBrokerContext, log = console.info,
}) {
  const inFlight = new Map();
  return async (request, response, pathname) => {
    const match = /^\/api\/submissions\/([A-Za-z0-9._-]{1,128})\/broker-context$/.exec(pathname);
    if (!match) return false;
    let cached = null;
    const started = Date.now();
    try {
      if (request.method !== "GET") throw new WorkIqError("authorization", "METHOD_NOT_ALLOWED", "Use GET for broker context.", 405);
      const user = authenticatedBindUser(request);
      if (!user.roles.some(role => ["Underwriter", "SeniorUnderwriter"].includes(role))) {
        throw new WorkIqError("authorization", "UNDERWRITER_REQUIRED", "Underwriter access is required.", 403);
      }
      const tenantId = workIqTenantId(request, environment);
      const metadata = resolveBrokerContext(await loadContext(match[1], parseActor(request)));
      const key = brokerContextKey(match[1], tenantId, user.userId);
      const basis = brokerContextBasis(metadata);
      const cache = await getCache();
      try { cached = await cache.read(key, basis); }
      catch {
        log({ tool: "broker-context/cache", status: "error", durationMs: Date.now() - started, resultCount: 0 });
      }
      const flightKey = `${key}:${basis}`;
      if (!inFlight.has(flightKey)) {
        const work = (async () => {
          const settings = workIqSettings(environment);
          const credentials = workIqUserCredentials(request, user, environment);
          if (credentials.tenantId !== tenantId) throw new WorkIqError("authentication", "TENANT_MISMATCH", "Signed-in tenant mismatch.", 401);
          const { accessToken } = await redeemToken(credentials, settings.scopes);
          const client = createClient(settings.endpoint, accessToken);
          await client.initialize();
          await client.listTools();
          const context = await buildContext(client, metadata);
          const stored = await cache.write(key, basis, context);
          return { ...stored, ...(context.retrieval ? { retrieval: context.retrieval } : {}) };
        })();
        inFlight.set(flightKey, work);
      }
      let result;
      try { result = await inFlight.get(flightKey); }
      finally { inFlight.delete(flightKey); }
      sendJson(response, 200, { ...result, stale: false,
        ...(!result.sources.length ? { message: EMPTY_BROKER_CONTEXT } : {}) });
    } catch (error) {
      log({ tool: "broker-context", status: "error", durationMs: Date.now() - started, resultCount: 0 });
      if (cached) {
        sendJson(response, 200, { ...cached, stale: true, message: "Showing the last successful context.",
          ...(error instanceof WorkIqError && error.retrieval ? { retrieval: error.retrieval } : {}),
          ...(!cached.sources.length ? { emptyMessage: EMPTY_BROKER_CONTEXT } : {}) });
      } else {
        const status = error instanceof BindError || error instanceof BrokerQueryError || error instanceof WorkIqError ? error.status : error.status === 404 ? 404 : 503;
        sendJson(response, status, { error: "Context unavailable", code: error instanceof WorkIqError ? error.code : "CONTEXT_UNAVAILABLE",
          ...(error instanceof WorkIqError ? { stage: error.stage, ...(error.retrieval ? { retrieval: error.retrieval } : {}) } : {}) });
      }
    }
    return true;
  };
}
