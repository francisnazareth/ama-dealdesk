// @vitest-environment node
import { expect, it, vi } from "vitest";
import { deploymentAccessToken } from "./deployment-auth.mjs";

const settings = { enabled: true, required: true, clientId: "atlas-client", audiences: ["api://atlas"], clients: ["atlas-client", "logic-app-client"] };

it("preserves browser and Logic App callers while allowing the deployment identity and requesting the app audience", async () => {
  const run = vi.fn().mockResolvedValueOnce(JSON.stringify(settings)).mockResolvedValueOnce("").mockResolvedValueOnce("deployment-token\n");
  await expect(deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { run, log: vi.fn() })).resolves.toBe("deployment-token");
  expect(run.mock.calls[1][0]).toContain(`identityProviders.azureActiveDirectory.validation.defaultAuthorizationPolicy.allowedApplications=["atlas-client","logic-app-client","github-client"]`);
  expect(run.mock.calls[2][0]).toEqual(["account", "get-access-token", "--resource", "api://atlas", "--query", "accessToken", "--output", "tsv"]);
});

it.each([null, [], [...settings.clients, "github-client"]])("does not narrow or unnecessarily rewrite an existing allowed-client policy", async clients => {
  const run = vi.fn().mockResolvedValueOnce(JSON.stringify({ ...settings, clients })).mockResolvedValueOnce("deployment-token");
  await deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { run });
  expect(run).toHaveBeenCalledTimes(2);
  expect(run.mock.calls.some(([args]) => args.includes("update"))).toBe(false);
});

it("does not request a token or change settings when Easy Auth is not required", async () => {
  const run = vi.fn().mockResolvedValueOnce(JSON.stringify({ enabled: false, required: false }));
  await expect(deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { run, log: vi.fn() })).resolves.toBeUndefined();
  expect(run).toHaveBeenCalledOnce();
});

it("fails explicitly if authentication cannot be configured or a token cannot be acquired", async () => {
  const run = vi.fn().mockResolvedValueOnce(JSON.stringify(settings)).mockRejectedValueOnce(new Error("update forbidden"));
  await expect(deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { run })).rejects.toThrow("update forbidden");
  const noToken = vi.fn().mockResolvedValueOnce(JSON.stringify({ ...settings, clients: [] })).mockResolvedValueOnce("");
  await expect(deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { run: noToken })).rejects.toThrow("did not return an access token");
  await expect(deploymentAccessToken("rg-atlas", "atlas-web", "github-client", {
    run: vi.fn().mockResolvedValueOnce(JSON.stringify({ enabled: null, required: null })),
  })).rejects.toThrow("incomplete Easy Auth settings");
});
