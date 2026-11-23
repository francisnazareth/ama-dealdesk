// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { deploymentAccessToken } from "./deployment-auth.mjs";

const id = "/subscriptions/sub/resourceGroups/rg-atlas/providers/Microsoft.Web/sites/atlas-web";
const clients = ["atlas-client", "logic-app-client"];
const settings = (overrides = {}) => ({
  properties: {
    platform: { enabled: true },
    globalValidation: { requireAuthentication: true },
    login: { tokenStore: { enabled: true } },
    identityProviders: { azureActiveDirectory: {
      registration: { clientId: "atlas-client" },
      validation: { allowedAudiences: ["api://atlas"], defaultAuthorizationPolicy: { allowedApplications: clients } },
    } },
    ...overrides,
  },
});
const mockSettings = configuration => vi.fn().mockResolvedValueOnce(id).mockResolvedValueOnce(JSON.stringify(configuration));

it("uses the AuthV2 ARM API without depending on the runner's auth CLI extension", async () => {
  const run = mockSettings(settings()).mockResolvedValueOnce("").mockResolvedValueOnce("deployment-token\n");
  await expect(deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { run, log: vi.fn() })).resolves.toBe("deployment-token");
  expect(run.mock.calls[1][0]).toEqual([
    "rest", "--method", "get", "--url", `https://management.azure.com${id}/config/authsettingsV2?api-version=2024-04-01`, "--output", "json",
  ]);
  expect(run.mock.calls[3][0]).toEqual(["account", "get-access-token", "--resource", "api://atlas", "--query", "accessToken", "--output", "tsv"]);
});

it("preserves browser/Logic App callers and all other settings when adding the deployment identity", async () => {
  let file;
  const run = mockSettings(settings()).mockImplementationOnce(async args => {
    file = args[args.indexOf("--body") + 1].slice(1);
    const updated = JSON.parse(readFileSync(file, "utf8"));
    const expected = settings();
    expected.properties.identityProviders.azureActiveDirectory.validation.defaultAuthorizationPolicy.allowedApplications = [...clients, "github-client"];
    expect(updated).toEqual(expected);
    return "";
  }).mockResolvedValueOnce("deployment-token");
  await deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { run, log: vi.fn() });
  expect(existsSync(file)).toBe(false);
});

it.each([null, [], [...clients, "github-client"]])("does not narrow or unnecessarily rewrite an existing allowed-client policy", async allowedApplications => {
  const configuration = settings();
  configuration.properties.identityProviders.azureActiveDirectory.validation.defaultAuthorizationPolicy.allowedApplications = allowedApplications;
  const run = mockSettings(configuration).mockResolvedValueOnce("deployment-token");
  await deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { run });
  expect(run).toHaveBeenCalledTimes(3);
  expect(run.mock.calls.some(([args]) => args.includes("put"))).toBe(false);
});

it("does not request a token or change settings when Easy Auth is not required", async () => {
  const run = mockSettings(settings({ platform: { enabled: false } }));
  await expect(deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { run, log: vi.fn() })).resolves.toBeUndefined();
  expect(run).toHaveBeenCalledTimes(2);
});

it("publishes only the slides paths while preserving authentication, existing exclusions and caller policies", async () => {
  const configuration = settings();
  configuration.properties.globalValidation.excludedPaths = ["/existing-public"];
  const run = mockSettings(configuration).mockImplementationOnce(async args => {
    const file = args[args.indexOf("--body") + 1].slice(1);
    const updated = JSON.parse(readFileSync(file, "utf8"));
    const expected = settings();
    expected.properties.globalValidation.excludedPaths = [
      "/existing-public", "/slides", "/slides/*", "/presentation", "/presentation/*",
    ];
    expected.properties.identityProviders.azureActiveDirectory.validation.defaultAuthorizationPolicy.allowedApplications = [...clients, "github-client"];
    expect(updated).toEqual(expected);
    return "";
  }).mockResolvedValueOnce("deployment-token");
  await deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { publicSlides: true, run, log: vi.fn() });
  expect(run.mock.calls.filter(([args]) => args.includes("put"))).toHaveLength(1);
});

it("does not rewrite settings when the public slides paths and deployment identity already exist", async () => {
  const configuration = settings();
  configuration.properties.globalValidation.excludedPaths = ["/slides", "/slides/*", "/presentation", "/presentation/*"];
  configuration.properties.identityProviders.azureActiveDirectory.validation.defaultAuthorizationPolicy.allowedApplications = [...clients, "github-client"];
  const run = mockSettings(configuration).mockResolvedValueOnce("deployment-token");
  await deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { publicSlides: true, run });
  expect(run).toHaveBeenCalledTimes(3);
});

it("refuses to overwrite malformed Easy Auth exclusions", async () => {
  const configuration = settings();
  configuration.properties.globalValidation.excludedPaths = "*";
  await expect(deploymentAccessToken("rg-atlas", "atlas-web", "github-client", {
    publicSlides: true, run: mockSettings(configuration),
  })).rejects.toThrow("invalid Easy Auth excluded paths");
});

it("fails explicitly if authentication cannot be configured or a token cannot be acquired", async () => {
  const run = mockSettings(settings()).mockRejectedValueOnce(new Error("update forbidden"));
  await expect(deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { run })).rejects.toThrow("update forbidden");
  const noToken = mockSettings(settings()).mockResolvedValueOnce("").mockResolvedValueOnce("");
  await expect(deploymentAccessToken("rg-atlas", "atlas-web", "github-client", { run: noToken, log: vi.fn() })).rejects.toThrow("did not return an access token");
  await expect(deploymentAccessToken("rg-atlas", "atlas-web", "github-client", {
    run: mockSettings(settings({ platform: { enabled: null } })),
  })).rejects.toThrow("incomplete Easy Auth settings");
});
