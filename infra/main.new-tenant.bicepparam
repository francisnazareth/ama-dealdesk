using './main.bicep'

param location = 'swedencentral'
param foundryLocation = 'swedencentral'
param tags = {
  application: 'atlas-dealdesk'
  environment: 'development'
  managedBy: 'bicep'
}

param appServicePlanName = 'asp-atlas-ce7a58d1'
param webAppName = 'atlas-workbench-ce7a58d1'
param storageAccountName = 'statlasce7a58d1'
param cosmosAccountName = 'cosmos-atlas-ce7a58d1'
param documentIntelligenceName = 'di-atlas-ch-ce7a58d1'
param foundryAccountName = 'foundry-atlas-se-ce7a58d1'
param foundryProjectName = 'atlas'
param searchIntegration = {
  serviceName: 'ai-search-atlas-ce7a58d1'
  indexName: 'atlas-submissions'
  embeddingAccountName: 'foundry-atlas-se-ce7a58d1'
  embeddingDeploymentName: 'text-embedding-3-small'
  embeddingDimensions: 1536
}
param searchEmbeddingModelSkuName = 'DataZoneStandard'
param voiceIntegration = {
  deploymentName: 'gpt-realtime-2.1'
  modelName: 'gpt-realtime-2.1'
  modelVersion: '2026-07-07'
  skuName: 'DataZoneStandard'
  profile: 'byom-azure-openai-realtime'
  capacity: 10
}
param logAnalyticsWorkspaceName = 'law-atlas-ch-ce7a58d1'
param applicationInsightsName = 'appi-atlas-ce7a58d1'
param containerRegistryName = 'acratlasce7a58d1'
param githubDeploymentIdentityName = 'id-atlas-github-ce7a58d1'
param serviceBusNamespaceName = 'sb-atlas-ce7a58d1'
param containerAppsEnvironmentName = 'cae-atlas-ce7a58d1'
param orchestratorContainerAppName = 'aca-atlas-orchestrator-ce7a58d1'
param orchestratorPullIdentityName = 'id-atlas-orchestrator-pull-ce7a58d1'
param submissionIntakeContainerAppName = 'aca-atlas-intake-ce7a58d1'
param submissionIntakePullIdentityName = 'id-atlas-intake-pull-ce7a58d1'
param submissionIntakeImageTag = readEnvironmentVariable('ATLAS_IMAGE_TAG')
param orchestratorImageTag = readEnvironmentVariable('ATLAS_IMAGE_TAG')
param foundryModelDeploymentName = 'gpt-6.1-sol'
param foundryModelVersion = '2026-09-29'
param foundryModelSkuName = 'DataZoneStandard'
param foundryModelCapacity = 125
param virtualNetworkName = 'vnet-atlas-ce7a58d1'
param privateEndpointNetworkSecurityGroupName = 'nsg-atlas-private-ce7a58d1'
param appServiceNetworkSecurityGroupName = 'nsg-atlas-web-ce7a58d1'
param containerAppsNetworkSecurityGroupName = 'nsg-atlas-workers-ce7a58d1'
param foundryRoleAssignmentName = guid('ce7a58d1-520e-4caa-9d50-a91a2b6d9066', 'rg-ama-2027', 'atlas-web-foundry-access')
param demoMode = true
param initializeReferenceDataOnStartup = false

param emailIntake = {
  workflowName: 'la-email-from-broker'
  mailboxAddress: 'treaty-submissions@caldova27253403.onmicrosoft.com'
  senderFilter: 'AndreL@Caldova27253403.OnMicrosoft.com'
  processedFolder: 'Atlas \u{2013} Received'
  office365ConnectionName: 'office365'
  office365ConnectionDisplayName: 'Atlas broker mailbox'
  createOffice365Connection: true
}
param atlasIntakeKey = readEnvironmentVariable('ATLAS_INTAKE_KEY')
