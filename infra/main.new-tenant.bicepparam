using './main.bicep'

param location = 'swedencentral'
param foundryLocation = 'swedencentral'
param tags = {
  application: 'atlas-dealdesk'
  environment: 'development'
  managedBy: 'bicep'
}

param appServicePlanName = 'asp-atlas-58de9d50'
param webAppName = 'atlas-workbench-58de9d50'
param storageAccountName = 'statlas58de9d50'
param cosmosAccountName = 'cosmos-atlas-58de9d50'
param documentIntelligenceName = 'di-atlas-ch-58de9d50'
param foundryAccountName = 'foundry-atlas-se-58de9d50'
param foundryProjectName = 'atlas'
param searchIntegration = {
  serviceName: 'ai-search-atlas-58de9d50'
  indexName: 'atlas-submissions'
  embeddingAccountName: 'foundry-atlas-se-58de9d50'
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
param logAnalyticsWorkspaceName = 'law-atlas-ch-58de9d50'
param applicationInsightsName = 'appi-atlas-58de9d50'
param containerRegistryName = 'acratlas58de9d50'
param githubDeploymentIdentityName = 'id-atlas-github-58de9d50'
param serviceBusNamespaceName = 'sb-atlas-58de9d50'
param containerAppsEnvironmentName = 'cae-atlas-58de9d50'
param orchestratorContainerAppName = 'aca-atlas-orchestrator-58de9d50'
param orchestratorPullIdentityName = 'id-atlas-orchestrator-pull-58de9d50'
param submissionIntakeContainerAppName = 'aca-atlas-intake-58de9d50'
param submissionIntakePullIdentityName = 'id-atlas-intake-pull-58de9d50'
param submissionIntakeImageTag = readEnvironmentVariable('ATLAS_IMAGE_TAG')
param orchestratorImageTag = readEnvironmentVariable('ATLAS_IMAGE_TAG')
param foundryModelDeploymentName = 'gpt-6.1-sol'
param foundryModelVersion = '2026-09-29'
param foundryModelSkuName = 'DataZoneStandard'
param foundryModelCapacity = 125
param virtualNetworkName = 'vnet-atlas-58de9d50'
param privateEndpointNetworkSecurityGroupName = 'nsg-atlas-private-58de9d50'
param appServiceNetworkSecurityGroupName = 'nsg-atlas-web-58de9d50'
param containerAppsNetworkSecurityGroupName = 'nsg-atlas-workers-58de9d50'
param foundryRoleAssignmentName = guid('58de9d50-47ba-4144-be0e-43aefbfd7a78', 'rg-ama-2027', 'atlas-web-foundry-access')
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
