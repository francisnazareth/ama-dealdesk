import { authenticatedBindUser, authorityMatrix, BindError, normalizeUpn } from "./bind-authority.mjs";
import { BrokerQueryError } from "./broker-query.mjs";
import { getNow } from "./clock.mjs";
import { redeemWorkIqToken, workIqSettings, workIqUserCredentials, WorkIqError } from "./workiq-auth.mjs";
import { WorkIqMcpClient } from "./workiq-mcp.mjs";

export function createWorkIqDiagnostic({
  sendJson, environment = process.env, redeemToken = redeemWorkIqToken,
  createClient = (endpoint, token) => new WorkIqMcpClient(endpoint, token),
} = {}) {
  return async (request, response, pathname) => {
    if (pathname !== "/api/admin/workiq-diagnostic") return false;
    try {
      const user = authenticatedBindUser(request);
      if (environment.DEMO_MODE !== "true" || !authorityMatrix.demoResetAdministratorUpns.some(upn =>
        normalizeUpn(upn) === normalizeUpn(user.upn))) {
        throw new WorkIqError("authorization", "ADMIN_REQUIRED", "A configured Atlas demo administrator is required.", 403);
      }
      if (request.method !== "POST") {
        throw new WorkIqError("authorization", "METHOD_NOT_ALLOWED", "Use POST for the Work IQ diagnostic.", 405);
      }
      if (request.headers.origin !== `https://${request.headers.host}`) {
        throw new WorkIqError("authorization", "SAME_ORIGIN_REQUIRED", "Run the diagnostic from the signed-in Atlas page.", 403);
      }
      const settings = workIqSettings(environment);
      const credentials = workIqUserCredentials(request, user, environment);
      const { accessToken, wireScopes } = await redeemToken(credentials, settings.scopes);
      const client = createClient(settings.endpoint, accessToken);
      await client.initialize();
      const tools = await client.listTools();
      if (!["fetch", "retrieve"].every(name => tools.some(tool => tool.name === name))) {
        throw new WorkIqError("tools/list", "REQUIRED_TOOLS_MISSING", "Work IQ tool discovery did not include both fetch and retrieve.");
      }
      sendJson(response, 200, {
        status: "ok", requestedScopes: settings.scopes, wireScopes,
        tools: tools.map(tool => tool.name), retrievedAt: getNow().toISOString(),
      });
    } catch (error) {
      if (error instanceof BindError || error instanceof BrokerQueryError) {
        sendJson(response, error.status, { status: "unavailable", stage: "authorization", code: "SIGN_IN_REQUIRED", error: error.message });
      } else {
        const known = error instanceof WorkIqError;
        sendJson(response, known ? error.status : 502, {
          status: "unavailable", stage: known ? error.stage : "diagnostic",
          code: known ? error.code : "DIAGNOSTIC_FAILED",
          error: known ? error.message : "The Work IQ diagnostic could not complete.",
        });
      }
    }
    return true;
  };
}
