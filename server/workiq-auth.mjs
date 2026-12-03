import { ConfidentialClientApplication } from "@azure/msal-node";
import { getNow } from "./clock.mjs";

export class WorkIqError extends Error {
  constructor(stage, code, message, status = 502) {
    super(message);
    this.stage = stage;
    this.code = code;
    this.status = status;
  }
}

const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const header = (request, name) => typeof request.headers[name] === "string" ? request.headers[name] : "";

export function workIqTenantId(request, environment = process.env) {
  if (!environment.WEBSITE_INSTANCE_ID) throw new WorkIqError("authentication", "EASY_AUTH_REQUIRED", "Work IQ requires Easy Auth.", 401);
  const principal = JSON.parse(Buffer.from(header(request, "x-ms-client-principal"), "base64").toString("utf8"));
  const tenant = principal.claims.find(claim => ["tid", "http://schemas.microsoft.com/identity/claims/tenantid"].includes(claim.typ))?.val;
  if (!guid.test(tenant)) throw new WorkIqError("authentication", "TENANT_MISSING", "Your signed-in tenant is unavailable.", 401);
  return tenant;
}

export function workIqSettings(environment = process.env) {
  if (environment.WORKIQ_ENDPOINT !== "https://workiq.svc.cloud.microsoft/mcp" ||
      environment.WORKIQ_SCOPE !== "api://workiq.svc.cloud.microsoft/WorkIQAgent.Ask") {
    throw new WorkIqError("configuration", "WORKIQ_NOT_CONFIGURED",
      "Configure WORKIQ_ENDPOINT and WORKIQ_SCOPE for the Microsoft Work IQ service.", 503);
  }
  return { endpoint: environment.WORKIQ_ENDPOINT, scopes: [environment.WORKIQ_SCOPE, "offline_access"] };
}

export function workIqUserCredentials(request, user, environment = process.env, now = getNow()) {
  if (!environment.WEBSITE_INSTANCE_ID) {
    throw new WorkIqError("authentication", "EASY_AUTH_REQUIRED", "Work IQ requires a deployed Easy Auth user session.", 401);
  }
  const refreshToken = header(request, "x-ms-token-aad-refresh-token");
  if (!refreshToken) {
    throw new WorkIqError("authentication", "REFRESH_TOKEN_MISSING",
      "Your Easy Auth session has no refresh token. Sign out and sign in again.", 401);
  }
  const idToken = header(request, "x-ms-token-aad-id-token");
  let claims;
  try { claims = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")); }
  catch { throw new WorkIqError("authentication", "ID_TOKEN_INVALID", "Easy Auth did not supply valid identity metadata.", 401); }
  // Easy Auth validates and injects this header. The ID token is metadata, never an OBO assertion.
  if (!guid.test(claims.tid) || !guid.test(claims.aud) || claims.oid !== user.userId ||
      !Number.isFinite(claims.exp) || claims.exp * 1000 <= now.getTime() ||
      ![`https://login.microsoftonline.com/${claims.tid}/v2.0`, `https://sts.windows.net/${claims.tid}/`].includes(claims.iss)) {
    throw new WorkIqError("authentication", "IDENTITY_METADATA_MISMATCH",
      "Easy Auth identity metadata is expired or does not match the signed-in user.", 401);
  }
  const clientSecret = environment.MICROSOFT_PROVIDER_AUTHENTICATION_SECRET;
  if (!clientSecret?.trim()) {
    throw new WorkIqError("configuration", "CLIENT_CREDENTIAL_MISSING",
      "The existing MICROSOFT_PROVIDER_AUTHENTICATION_SECRET setting is unavailable.", 503);
  }
  return { tenantId: claims.tid, clientId: claims.aud, userId: user.userId, refreshToken, clientSecret, idToken,
    graphToken: header(request, "x-ms-token-aad-access-token") };
}

export function redactWorkIqError(message, secrets = []) {
  let value = String(message);
  for (const secret of secrets) {
    if (secret) value = value.split(secret).join("[REDACTED]");
  }
  return value.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED]").slice(0, 3000);
}

export async function redeemWorkIqToken(credentials, scopes, {
  fetcher = fetch, createClient = config => new ConfidentialClientApplication(config), log = console.info,
} = {}) {
  const started = Date.now();
  const signal = AbortSignal.timeout(8000);
  let wireScopes = [];
  let status = "error";
  const send = async (method, url, options = {}) => {
    if (method === "POST") wireScopes = [...new Set(new URLSearchParams(options.body).get("scope")?.split(" ").filter(Boolean))];
    const response = await fetcher(url, {
      method, headers: options.headers, ...(method === "POST" ? { body: options.body } : {}),
      signal, redirect: "error",
    });
    return { status: response.status, headers: Object.fromEntries(response.headers), body: await response.json() };
  };
  try {
    const client = createClient({
      auth: {
        clientId: credentials.clientId,
        authority: `https://login.microsoftonline.com/${credentials.tenantId}`,
        clientSecret: credentials.clientSecret,
      },
      system: {
        loggerOptions: { piiLoggingEnabled: false, loggerCallback: () => {} },
        networkClient: {
          sendGetRequestAsync: (url, options) => send("GET", url, options),
          sendPostRequestAsync: (url, options) => send("POST", url, options),
        },
      },
    });
    const result = await client.acquireTokenByRefreshToken({ refreshToken: credentials.refreshToken, scopes: [...scopes] });
    if (!result?.accessToken || result.account?.localAccountId !== credentials.userId ||
        result.account?.tenantId !== credentials.tenantId) {
      throw new WorkIqError("token", "TOKEN_IDENTITY_MISMATCH", "Work IQ token redemption did not confirm the signed-in user.");
    }
    if (!wireScopes.length) throw new WorkIqError("token", "TOKEN_REQUEST_UNCONFIRMED", "The requested token scopes could not be confirmed.");
    status = "ok";
    return { accessToken: result.accessToken, wireScopes };
  } catch (error) {
    if (error instanceof WorkIqError) throw error;
    if (signal.aborted) throw new WorkIqError("token", "TOKEN_TIMEOUT", "Work IQ token redemption timed out after 8 seconds.", 504);
    const code = typeof error.errorCode === "string" && /^[a-z0-9_-]{1,100}$/i.test(error.errorCode)
      ? error.errorCode : "TOKEN_REDEMPTION_FAILED";
    throw new WorkIqError("token", code,
      redactWorkIqError(error.errorMessage ?? "Work IQ token redemption failed before a token was acquired.",
        [credentials.refreshToken, credentials.clientSecret, credentials.idToken, credentials.graphToken]));
  } finally {
    log({ tool: "token/redemption", status, durationMs: Date.now() - started, resultCount: status === "ok" ? 1 : 0 });
  }
}
