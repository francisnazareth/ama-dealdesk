using './main.bicep'

param location = 'swedencentral'
param tags = {
  application: 'atlas-dealdesk'
  environment: 'development'
  managedBy: 'bicep'
}

param appServicePlanName = 'asp-atlas-ce7a58d1'
param webAppName = 'atlas-workbench-ce7a58d1'
param storageAccountName = 'statlasce7a58d1'
param cosmosAccountName = 'cosmos-atlas-ce7a58d1'
param documentIntelligenceName = 'di-atlas-ce7a58d1'
param foundryAccountName = 'foundry-atlas-ce7a58d1'
param foundryProjectName = 'atlas'
param searchIntegration = {
  serviceName: 'ai-search-ama-vectordb'
  indexName: 'atlas-submissions'
  embeddingAccountName: 'foundry-atlas-ce7a58d1'
  embeddingDeploymentName: 'text-embedding-3-small'
  embeddingDimensions: 1536
}
param searchPrivateEndpointName = 'pe-aisearch-ama-vectordb'
param searchPrivateDnsVnetLinkName = '4xbf42xkdjliq'
param logAnalyticsWorkspaceName = 'law-atlas-ce7a58d1'
param applicationInsightsName = 'appi-atlas-ce7a58d1'
param containerRegistryName = 'acratlasce7a58d1'
param githubDeploymentIdentityName = 'id-atlas-github-ce7a58d1'
param serviceBusNamespaceName = 'sb-atlas-ce7a58d1'
param containerAppsEnvironmentName = 'cae-atlas-ce7a58d1'
param orchestratorContainerAppName = 'aca-atlas-orchestrator-ce7a58d1'
param orchestratorPullIdentityName = 'id-atlas-orchestrator-pull-ce7a58d1'
param submissionIntakeContainerAppName = 'aca-atlas-intake-ce7a58d1'
param submissionIntakePullIdentityName = 'id-atlas-intake-pull-ce7a58d1'
param submissionIntakeImageTag = 'tenant-bootstrap-20261112'
param orchestratorImageTag = 'tenant-bootstrap-20261112'
param foundryModelDeploymentName = 'gpt-6.1-sol'
param foundryModelVersion = '2026-09-29'
param foundryModelSkuName = 'GlobalStandard'
param foundryModelCapacity = 125
param virtualNetworkName = 'vnet-atlas-ce7a58d1'
param privateEndpointNetworkSecurityGroupName = 'nsg-atlas-private-ce7a58d1'
param appServiceNetworkSecurityGroupName = 'nsg-atlas-web-ce7a58d1'
param containerAppsNetworkSecurityGroupName = 'nsg-atlas-workers-ce7a58d1'
param foundryRoleAssignmentName = '8d7130a0-1731-4a56-92b5-1e1dc6427b22'
param demoMode = true
param initializeReferenceDataOnStartup = false

param emailIntake = {
  workflowName: 'la-email-from-broker'
  mailboxAddress: 'treaty-submissions@caldova27253403.onmicrosoft.com'
  senderFilter: 'AndreL@Caldova27253403.OnMicrosoft.com'
  processedFolder: 'Atlas \u{2013} Received'
  office365ConnectionName: 'office365'
  office365ConnectionDisplayName: 'new_conn_be791'
  createOffice365Connection: false
}
param atlasIntakeKey = readEnvironmentVariable('ATLAS_INTAKE_KEY')
