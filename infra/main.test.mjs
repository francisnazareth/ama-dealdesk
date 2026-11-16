// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const template = JSON.parse(readFileSync(new URL("./main.json", import.meta.url), "utf8"));
const { resources } = template;
const referenceResources = Object.values(resources.referenceImport.properties.template.resources);
const referenceJob = referenceResources.find(resource => resource.type === "Microsoft.App/jobs");
const searchId = "[resourceId('Microsoft.Search/searchServices', parameters('searchIntegration').serviceName)]";

describe("automated reference initialization", () => {
  it("runs a bounded manual job in the existing private network, separate from application startup", () => {
    const job = referenceJob;
    expect(job).toMatchObject({
      type: "Microsoft.App/jobs",
      properties: {
        environmentId: "[resourceId('Microsoft.App/managedEnvironments', parameters('containerAppsEnvironmentName'))]",
        configuration: {
          triggerType: "Manual", replicaTimeout: 300, replicaRetryLimit: 1,
          manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 },
        },
      },
    });
    expect(job.dependsOn.some(dependency => dependency.includes("acrPullRoleDefinitionId"))).toBe(true);
    expect(job.dependsOn.some(dependency => dependency.includes("Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments"))).toBe(true);
    expect(resources.referenceImport.dependsOn).toEqual(expect.arrayContaining([
      "containerAppsEnvironment", "cosmosReferenceData", "cosmosPrivateDnsZoneGroup", "cosmosPrivateDnsVnetLink",
    ]));
    expect(template.parameters.initializeReferenceDataOnStartup.defaultValue).toBe(false);
  });

  it("restricts the job identity to registry pulls and the reference container, and scopes GitHub control to the job", () => {
    const registryAssignment = referenceResources.find(resource => resource.scope?.includes("Microsoft.ContainerRegistry/registries"));
    const cosmosAssignment = referenceResources.find(resource => resource.type === "Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments");
    const deploymentAssignment = referenceResources.find(resource => resource.scope?.includes("Microsoft.App/jobs"));
    expect(registryAssignment.scope)
      .toBe("[resourceId('Microsoft.ContainerRegistry/registries', parameters('containerRegistryName'))]");
    expect(cosmosAssignment.properties.scope)
      .toBe("[format('{0}/dbs/{1}/colls/{2}', resourceId('Microsoft.DocumentDB/databaseAccounts', parameters('cosmosAccountName')), parameters('cosmosDatabaseName'), parameters('cosmosReferenceContainerName'))]");
    expect(deploymentAssignment.scope)
      .toBe("[resourceId('Microsoft.App/jobs', parameters('jobName'))]");
    const env = referenceJob.properties.template.containers[0].env;
    expect(env.find(item => item.name === "AZURE_CLIENT_ID").value)
      .toContain("Microsoft.ManagedIdentity/userAssignedIdentities");
    expect(env.some(item => /key|secret|password/i.test(item.name))).toBe(false);
  });

  it("gates application and worker deployment on the reference import job completing", () => {
    const workflow = readFileSync(new URL("../.github/workflows/main_ama-dealdesk-adafc151.yml", import.meta.url), "utf8");
    const initialize = workflow.indexOf("- name: Initialize and verify Cosmos reference data");
    expect(initialize).toBeGreaterThan(workflow.indexOf("- name: Verify tested artifact provenance"));
    expect(workflow).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(workflow).toContain("github.event.workflow_run.head_repository.full_name == github.repository");
    expect(workflow).toContain("ref: ${{ github.event.workflow_run.head_sha }}");
    expect(workflow).toContain('pull ci-plan "${CI_HEAD_SHA}"');
    expect(workflow).toContain('pull web-package "${CI_HEAD_SHA}"');
    expect(workflow).not.toContain("docker build");
    expect(workflow).not.toContain("npm ci");
    for (const step of ["Deploy to Azure Web App", "Deploy submission intake worker", "Deploy treaty orchestrator"]) {
      expect(workflow.indexOf(`- name: ${step}`)).toBeGreaterThan(initialize);
    }
    expect(workflow.indexOf("- name: Record successful release state"))
      .toBeGreaterThan(workflow.indexOf("- name: Smoke test deployed contracts and health"));
    expect(workflow).toContain("node scripts/run-reference-import.mjs");
    expect(workflow).toContain('--startup-file "npm start"');
  });
});

it("restricts the deployed analysis model to regional or DataZone processing without a global fallback", () => {
  const sku = template.parameters.foundryModelSkuName;
  expect(sku.allowedValues).toEqual(["Standard", "DataZoneStandard"]);
  expect(sku.allowedValues).toContain(sku.defaultValue);
  expect(resources.foundryModelDeployment.sku.name).toBe("[parameters('foundryModelSkuName')]");
  expect(template.parameters.searchEmbeddingModelSkuName.allowedValues).toEqual(["Standard", "DataZoneStandard"]);
  expect(resources.searchEmbeddingDeployment.sku.name).toBe("[parameters('searchEmbeddingModelSkuName')]");
});

it("keeps Foundry and its project in the selected model region without moving application or private networking", () => {
  expect(resources.foundryAccount.location).toBe("[parameters('foundryLocation')]");
  expect(resources.foundryProject.location).toBe("[parameters('foundryLocation')]");
  for (const [name, resource] of Object.entries(resources)) {
    if (!["foundryAccount", "foundryProject"].includes(name) && resource.location && resource.location !== "global") {
      expect(resource.location).toBe("[parameters('location')]");
    }
  }
});

it("recreates the configured Drive voice model and matching BYOM profile without substituting a different model", () => {
  expect(resources.voiceModelDeployment).toMatchObject({
    condition: "[variables('voiceEnabled')]",
    sku: { name: "[parameters('voiceIntegration').skuName]", capacity: "[parameters('voiceIntegration').capacity]" },
    properties: {
      model: {
        name: "[parameters('voiceIntegration').modelName]",
        version: "[parameters('voiceIntegration').modelVersion]",
      },
    },
  });
  expect(template.variables.voiceEnvironment).toContain("parameters('voiceIntegration').profile");
});

describe("fresh Search provisioning", () => {
  it("creates a regional, private-only Search service rather than referencing an existing service", () => {
    expect(resources.searchService).toMatchObject({
      type: "Microsoft.Search/searchServices",
      condition: "[variables('searchEnabled')]",
      location: "[parameters('location')]",
      properties: { publicNetworkAccess: "disabled", disableLocalAuth: true },
    });
    expect(resources.searchService.existing).not.toBe(true);
    expect(resources.searchService.properties.authOptions).toBeUndefined();
  });

  it("creates the endpoint and DNS chain before starting either Search client", () => {
    expect(resources.searchPrivateEndpoint.properties.privateLinkServiceConnections).toEqual([
      {
        name: "[parameters('searchPrivateEndpointName')]",
        properties: { privateLinkServiceId: searchId, groupIds: ["searchService"] },
      },
    ]);
    expect(resources.searchPrivateEndpoint.dependsOn).toContain("searchService");
    expect(resources.searchPrivateDnsVnetLink.dependsOn).toEqual(
      expect.arrayContaining(["searchPrivateDnsZone", "virtualNetwork"]),
    );
    expect(resources.searchPrivateDnsZoneGroup.properties.privateDnsZoneConfigs[0].properties.privateDnsZoneId)
      .toBe("[resourceId('Microsoft.Network/privateDnsZones', 'privatelink.search.windows.net')]");
    expect(resources.searchPrivateDnsZoneGroup.dependsOn).toEqual(
      expect.arrayContaining(["searchPrivateEndpoint", "searchPrivateDnsVnetLink"]),
    );
    for (const name of ["webApp", "submissionIntakeContainerApp"]) {
      expect(resources[name].dependsOn).toContain("searchPrivateDnsZoneGroup");
    }
    for (const name of ["searchPrivateEndpoint", "searchPrivateDnsZone", "searchPrivateDnsVnetLink", "searchPrivateDnsZoneGroup"]) {
      expect(resources[name].condition).toBe(resources.searchService.condition);
      expect(resources[name].existing).not.toBe(true);
    }
  });

  it("grants only the required scoped roles to the app and intake system identities after Search exists", () => {
    const assignments = Object.values(resources).filter(resource =>
      resource.type === "Microsoft.Authorization/roleAssignments" && resource.scope === searchId,
    );
    expect(assignments).toHaveLength(3);
    expect(assignments.map(resource => [
      resource.properties.principalId,
      resource.properties.roleDefinitionId,
    ])).toEqual(expect.arrayContaining([
      [
        "[reference('submissionIntakeContainerApp', '2025-01-01', 'full').identity.principalId]",
        "[subscriptionResourceId('Microsoft.Authorization/roleDefinitions', variables('searchServiceContributorRoleDefinitionId'))]",
      ],
      [
        "[reference('submissionIntakeContainerApp', '2025-01-01', 'full').identity.principalId]",
        "[subscriptionResourceId('Microsoft.Authorization/roleDefinitions', variables('searchIndexDataContributorRoleDefinitionId'))]",
      ],
      [
        "[reference('webApp', '2024-04-01', 'full').identity.principalId]",
        "[subscriptionResourceId('Microsoft.Authorization/roleDefinitions', variables('searchIndexDataContributorRoleDefinitionId'))]",
      ],
    ]));
    for (const assignment of assignments) {
      expect(assignment.condition).toBe(resources.searchService.condition);
      expect(assignment.dependsOn).toContain("searchService");
    }
  });

  it("provisions embeddings for the fresh Foundry account without managing a separately supplied account", () => {
    expect(resources.embeddingAccount.condition).toBe(
      "[and(variables('searchEnabled'), not(equals(parameters('searchIntegration').embeddingAccountName, parameters('foundryAccountName'))))]",
    );
    expect(resources.searchEmbeddingDeployment).toMatchObject({
      condition: "[and(variables('searchEnabled'), equals(parameters('searchIntegration').embeddingAccountName, parameters('foundryAccountName')))]",
      name: "[format('{0}/{1}', parameters('foundryAccountName'), parameters('searchIntegration').embeddingDeploymentName)]",
      sku: { name: "[parameters('searchEmbeddingModelSkuName')]", capacity: "[parameters('searchEmbeddingModelCapacity')]" },
    });
    expect(resources.searchEmbeddingDeployment.existing).not.toBe(true);
    expect(resources.searchEmbeddingDeployment.dependsOn).toContain("foundryAccount");
    expect(resources.webApp.dependsOn).toContain("foundryAccount");
  });
});
