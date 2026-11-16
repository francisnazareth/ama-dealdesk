import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { mkdtemp, writeFile, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { smokeDeployment } from "./deployment-smoke.mjs";

const execute = promisify(execFile);
const runAzure = async args => (await execute("az", args, { timeout: 30_000 })).stdout;

export async function deploymentAccessToken(resourceGroup, webAppName, clientId, { run = runAzure, log = console.log } = {}) {
  if (!resourceGroup || !webAppName || !clientId) throw new Error("Deployment authentication requires a resource group, web app and deployment client ID.");
  const target = ["--resource-group", resourceGroup, "--name", webAppName];
  const id = (await run(["webapp", "show", ...target, "--query", "id", "--output", "tsv"])).trim();
  if (!id.startsWith("/subscriptions/")) throw new Error("Azure did not return the web app resource ID.");
  // The core CLI exposes AuthV1; AuthV2 extension availability differs between runners.
  const url = `https://management.azure.com${id}/config/authsettingsV2?api-version=2024-04-01`;
  const { properties } = JSON.parse(await run(["rest", "--method", "get", "--url", url, "--output", "json"]));
  const provider = properties?.identityProviders?.azureActiveDirectory;
  const auth = {
    enabled: properties?.platform?.enabled, required: properties?.globalValidation?.requireAuthentication,
    clientId: provider?.registration?.clientId, audiences: provider?.validation?.allowedAudiences,
    clients: provider?.validation?.defaultAuthorizationPolicy?.allowedApplications,
  };
  if (typeof auth.enabled !== "boolean" || (auth.enabled && typeof auth.required !== "boolean")) {
    throw new Error("Azure returned incomplete Easy Auth settings; refusing to run unauthenticated checks.");
  }
  if (!auth.enabled || !auth.required) {
    log("Easy Auth does not require authentication; running public deployment checks.");
    return undefined;
  }
  const audience = auth.audiences?.[0] || auth.clientId;
  if (!audience) throw new Error("Easy Auth requires authentication but no Microsoft provider audience is configured.");
  // An absent/empty client allowlist is unrestricted; do not turn it into a GitHub-only policy.
  if (auth.clients?.length && !auth.clients.includes(clientId)) {
    provider.validation.defaultAuthorizationPolicy.allowedApplications = [...auth.clients, clientId];
    const directory = await mkdtemp(join(tmpdir(), "atlas-deployment-auth-"));
    const file = join(directory, "authsettings.json");
    try {
      await writeFile(file, JSON.stringify({ properties }), { mode: 0o600 });
      await run(["rest", "--method", "put", "--url", url, "--body", `@${file}`, "--output", "none"]);
    } finally {
      await rm(file, { force: true });
      await rmdir(directory);
    }
    log("Added the GitHub deployment identity to the existing Easy Auth client allowlist.");
  }
  const token = (await run(["account", "get-access-token", "--resource", audience, "--query", "accessToken", "--output", "tsv"])).trim();
  if (!token) throw new Error("Azure did not return an access token for authenticated deployment checks.");
  return token;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [resourceGroup, webAppName, clientId, baseUrl, registryVersion] = process.argv.slice(2);
  deploymentAccessToken(resourceGroup, webAppName, clientId).then(async accessToken => {
    if (accessToken && process.env.GITHUB_ACTIONS === "true") console.log(`::add-mask::${accessToken}`);
    await smokeDeployment(baseUrl, registryVersion, { accessToken });
  }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
