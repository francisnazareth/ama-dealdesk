import { authenticatedBindUser, BindError } from "./bind-authority.mjs";
import { BrokerQueryError } from "./broker-query.mjs";
import { workIqSettings, workIqTenantId, workIqUserCredentials, redeemWorkIqToken, WorkIqError } from "./workiq-auth.mjs";
import { WorkIqMcpClient } from "./workiq-mcp.mjs";
import { buildBrokerContext, EMPTY_BROKER_CONTEXT, resolveBrokerContext } from "./broker-context.mjs";
import { brokerContextBasis, brokerContextKey } from "./broker-context-cache.mjs";

export function redactBrokerDiagnostics(value, secrets = []) {
  return JSON.parse(JSON.stringify(value, (key, entry) => {
    if (/token|secret|password|authorization|cookie/i.test(key)) return "[REDACTED]";
    if (entry && typeof entry === "object" &&
        (Object.hasOwn(entry, "contentProtection") || Object.hasOwn(entry, "markdown")) && entry.contentProtection !== "allowed") {
      return { id: entry.id, entityType: entry.entityType, contentProtection: entry.contentProtection ?? null,
        markdown: "[REDACTED: content protection does not allow this source]" };
    }
    if (typeof entry !== "string") return entry;
    for (const secret of secrets.filter(Boolean)) entry = entry.split(secret).join("[REDACTED]");
    return entry.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED]")
      .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]");
  }));
}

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
    let diagnostics = null;
    const started = Date.now();
    try {
      if (request.method !== "GET") throw new WorkIqError("authorization", "METHOD_NOT_ALLOWED", "Use GET for broker context.", 405);
      const user = authenticatedBindUser(request);
      if (!user.roles.some(role => ["Underwriter", "SeniorUnderwriter"].includes(role))) {
        throw new WorkIqError("authorization", "UNDERWRITER_REQUIRED", "Underwriter access is required.", 403);
      }
      const tenantId = workIqTenantId(request, environment);
      const parameters = new URL(request.url ?? pathname, "https://atlas.invalid").searchParams;
      if ([...parameters].some(([name, value]) => !["refresh", "diagnostics"].includes(name) || value !== "1") ||
          parameters.getAll("refresh").length > 1 || parameters.getAll("diagnostics").length > 1) {
        throw new WorkIqError("request", "INVALID_CONTEXT_OPTIONS", "Use refresh=1 or diagnostics=1.", 400);
      }
      const inspect = parameters.get("diagnostics") === "1";
      const refresh = inspect || parameters.get("refresh") === "1";
      if (inspect) diagnostics = { internalRequests: [], grounding: null };
      const metadata = resolveBrokerContext(await loadContext(match[1], parseActor(request)));
      const key = brokerContextKey(match[1], tenantId, user.userId);
      const basis = brokerContextBasis(metadata);
      const cache = await getCache();
      try { if (!refresh) cached = await cache.read(key, basis); }
      catch {
        log({ tool: "broker-context/cache", status: "error", durationMs: Date.now() - started, resultCount: 0 });
      }
      const flightKey = `${key}:${basis}`;
      const work = async () => {
        const settings = workIqSettings(environment);
        const credentials = workIqUserCredentials(request, user, environment);
        if (credentials.tenantId !== tenantId) throw new WorkIqError("authentication", "TENANT_MISMATCH", "Signed-in tenant mismatch.", 401);
        const { accessToken } = await redeemToken(credentials, settings.scopes);
        const client = createClient(settings.endpoint, accessToken);
        await client.initialize();
        await client.listTools();
        const context = await buildContext(client, metadata, {
          ...(inspect ? { onInternalResponse: entry => diagnostics.internalRequests.push(redactBrokerDiagnostics(entry,
            [accessToken, credentials.refreshToken, credentials.clientSecret, credentials.idToken, credentials.graphToken])) } : {}),
        });
        if (diagnostics) diagnostics.grounding = context.retrieval ?? null;
        const stored = await cache.write(key, basis, context);
        return { ...stored, ...(context.retrieval ? { retrieval: context.retrieval } : {}) };
      };
      let result;
      if (refresh) result = await work();
      else {
        if (!inFlight.has(flightKey)) inFlight.set(flightKey, work());
        try { result = await inFlight.get(flightKey); }
        finally { inFlight.delete(flightKey); }
      }
      sendJson(response, 200, { ...result, stale: false,
        ...(diagnostics ? { diagnostics } : {}),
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
          ...(diagnostics ? { diagnostics: { ...diagnostics, grounding: error.retrieval ?? diagnostics.grounding } } : {}),
          ...(error instanceof WorkIqError ? { stage: error.stage, ...(error.retrieval ? { retrieval: error.retrieval } : {}) } : {}) });
      }
    }
    return true;
  };
}
