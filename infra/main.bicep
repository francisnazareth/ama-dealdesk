targetScope = 'resourceGroup'

import { EmailIntakeSettings } from './modules/broker-email-intake.bicep'

@description('Azure region for application, data and network resources.')
param location string = resourceGroup().location

@description('Azure region for the Foundry account, project and model deployments. Private endpoints remain in the application VNet region.')
param foundryLocation string = location

@description('Enable the standalone driving demo; the frontend must also be built with DEMO_MODE=true.')
param demoMode bool = false

@description('Initialize and verify immutable reference inputs before starting a fresh environment. The deployment package must include the importer and all scenario seed folders.')
param initializeReferenceDataOnStartup bool = false

@description('Broker mailbox settings. HTTP delivery uses the Atlas intake API and secure shared key. An empty workflowName disables the module.')
param emailIntake EmailIntakeSettings = {
  workflowName: ''
  mailboxAddress: ''
  senderFilter: ''
  processedFolder: ''
  office365ConnectionName: 'office365'
  office365ConnectionDisplayName: 'Atlas broker mailbox'
  createOffice365Connection: false
}

@description('Shared server-only email intake key. Required when the email workflow is enabled; supply securely, never commit it.')
@secure()
param atlasIntakeKey string = ''

@description('Tags applied to resources managed by this template.')
param tags object = {
  application: 'atlas-dealdesk'
  environment: 'development'
  managedBy: 'bicep'
}

@description('Existing Linux App Service plan name.')
param appServicePlanName string

@description('Existing App Service name.')
param webAppName string

@description('Existing Storage account name.')
param storageAccountName string

@description('Existing Cosmos DB for NoSQL account name.')
param cosmosAccountName string

@description('Database for programme-scoped, immutable treaty reference data.')
param cosmosDatabaseName string = 'atlas-dealdesk'

@description('Reference-data container; source documents are isolated by scenario partitionKey.')
param cosmosReferenceContainerName string = 'treaty-reference-data'

@description('Existing Document Intelligence account name.')
param documentIntelligenceName string

@description('Existing Microsoft Foundry account name.')
param foundryAccountName string

@description('Existing Microsoft Foundry project name.')
param foundryProjectName string

type SearchIntegrationSettings = {
  serviceName: string
  indexName: string
  embeddingAccountName: string
  embeddingDeploymentName: string
  @minValue(1)
  embeddingDimensions: int
}

@description('Search service to create with private-only networking and managed-identity authentication, plus embedding and index settings. Empty serviceName disables Search provisioning. The embedding account may be the Foundry account created here or a separately provisioned account.')
param searchIntegration SearchIntegrationSettings = {
  serviceName: ''
  indexName: 'atlas-submissions'
  embeddingAccountName: foundryAccountName
  embeddingDeploymentName: 'text-embedding-3-small'
  embeddingDimensions: 1536
}

@description('Name of the Search private endpoint to create; its connection and custom NIC names follow this name.')
param searchPrivateEndpointName string = 'pe-${searchIntegration.serviceName}'

@description('Name of the Search private DNS VNet link to create.')
param searchPrivateDnsVnetLinkName string = '${virtualNetworkName}-link'

@description('Embedding model capacity in thousands of tokens per minute. Used when Search uses the Foundry account created by this template.')
@minValue(1)
param searchEmbeddingModelCapacity int = 120

@description('Embedding deployment SKU supported by the Foundry region. Global deployments are not permitted.')
@allowed([
  'Standard'
  'DataZoneStandard'
])
param searchEmbeddingModelSkuName string = 'Standard'

type VoiceIntegrationSettings = {
  deploymentName: string
  modelName: string
  modelVersion: string
  skuName: 'Standard' | 'DataZoneStandard'
  profile: string
  @minValue(1)
  capacity: int
}

@description('Optional non-global Voice Live model and matching BYOM profile. Empty deploymentName disables its deployment and application settings.')
param voiceIntegration VoiceIntegrationSettings = {
  deploymentName: ''
  modelName: 'gpt-realtime-2.1'
  modelVersion: '2026-07-07'
  skuName: 'DataZoneStandard'
  profile: 'byom-azure-openai-realtime'
  capacity: 10
}

@description('Existing Log Analytics workspace name.')
param logAnalyticsWorkspaceName string

@description('Existing Application Insights component name.')
param applicationInsightsName string

@description('Existing Azure Container Registry name.')
param containerRegistryName string

@description('Existing user-assigned identity federated to the GitHub Actions main-branch workflow.')
param githubDeploymentIdentityName string = 'ama-dealdesk-ada-id-0bca'

@description('Existing Azure Service Bus Standard namespace name.')
param serviceBusNamespaceName string

@description('Queue for submission intake commands.')
param submissionIntakeQueueName string = 'submission-intake'

@description('Queue for typed specialist-agent results.')
param agentResultsQueueName string = 'agent-results'

@description('Queue for work requiring human review.')
param humanReviewQueueName string = 'human-review'

@description('Container Apps managed environment name.')
param containerAppsEnvironmentName string

@description('Treaty orchestrator Container App name.')
param orchestratorContainerAppName string

@description('User-assigned identity used only to pull orchestrator images from ACR.')
param orchestratorPullIdentityName string

@description('Submission intake Container App name.')
param submissionIntakeContainerAppName string

@description('User-assigned identity used only to pull submission intake images from ACR.')
param submissionIntakePullIdentityName string

@description('Submission intake image repository in ACR.')
param submissionIntakeImageRepository string = 'submission-intake'

@description('Immutable submission intake image tag in ACR.')
param submissionIntakeImageTag string

@description('Private Blob container for uploaded submission source documents.')
param submissionsContainerName string = 'submissions'

@description('Private Blob container for submission intake extraction and analysis artifacts.')
param intakeResultsContainerName string = 'intake-results'

@description('Orchestrator image repository in ACR.')
param orchestratorImageRepository string = 'treaty-orchestrator'

@description('Immutable orchestrator image tag in ACR.')
param orchestratorImageTag string

@description('Manual reference-data initialization job, executed automatically by GitHub Actions before application deployment.')
param referenceImportJobName string = 'job-atlas-reference-import'

@description('Reference importer image tag. GitHub Actions supplies its commit-SHA image when starting the job, so no additional bootstrap image is required before provisioning.')
param referenceImportImageTag string = orchestratorImageTag

@description('Foundry model deployment name and model name.')
param foundryModelDeploymentName string

@description('Foundry model version.')
param foundryModelVersion string

@description('Analysis deployment SKU: regional Standard where available, otherwise DataZoneStandard. Global deployments are not permitted.')
@allowed([
  'Standard'
  'DataZoneStandard'
])
param foundryModelSkuName string = 'DataZoneStandard'

@description('Foundry model deployment capacity.')
@minValue(1)
param foundryModelCapacity int

@description('Existing virtual network name.')
param virtualNetworkName string

@description('Virtual network address space.')
param virtualNetworkAddressPrefix string = '10.0.0.0/23'

@description('Private endpoint subnet name.')
param privateEndpointSubnetName string = 'snet-pe'

@description('Private endpoint subnet address prefix.')
param privateEndpointSubnetPrefix string = '10.0.0.0/27'

@description('App Service regional VNet integration subnet name.')
param appServiceSubnetName string = 'snet-appservice-outbound'

@description('App Service regional VNet integration subnet address prefix.')
param appServiceSubnetPrefix string = '10.0.0.32/27'

@description('Container Apps environment infrastructure subnet name.')
param containerAppsSubnetName string = 'snet-container-apps'

@description('Container Apps environment infrastructure subnet address prefix.')
param containerAppsSubnetPrefix string = '10.0.0.64/27'

@description('Network security group for the private endpoint subnet.')
param privateEndpointNetworkSecurityGroupName string

@description('Network security group for the App Service integration subnet.')
param appServiceNetworkSecurityGroupName string

@description('Network security group for the Container Apps infrastructure subnet.')
param containerAppsNetworkSecurityGroupName string

@description('Existing App Service plan SKU.')
param appServicePlanSkuName string = 'P0v4'

@description('Existing App Service plan SKU tier.')
param appServicePlanSkuTier string = 'PremiumV4'

@description('Existing Foundry role assignment name. This preserves the current assignment and avoids a duplicate-role conflict.')
param foundryRoleAssignmentName string

@description('Log Analytics workspace data retention in days.')
@minValue(30)
@maxValue(730)
param logAnalyticsRetentionInDays int = 30

@description('Application Insights data retention in days.')
@allowed([
  30
  60
  90
  120
  180
  270
  365
  550
  730
])
param applicationInsightsRetentionInDays int = 90

var storageBlobDataContributorRoleDefinitionId = 'ba92f5b4-2d11-453d-a403-e96b0029c9fe'
var storageBlobDataReaderRoleDefinitionId = '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1'
var cognitiveServicesUserRoleDefinitionId = 'a97b65f3-24c7-4388-baec-2e87135dc908'
var foundryUserRoleDefinitionId = '53ca6127-db72-4b80-b1b0-d745d6d5456d'
var cosmosDataContributorRoleDefinitionId = '00000000-0000-0000-0000-000000000002'
var acrPullRoleDefinitionId = '7f951dda-4ed3-4680-a7ca-43fe172d538d'
var acrPushRoleDefinitionId = '8311e382-0749-4cb8-b61a-304f252e45ec'
var containerAppsContributorRoleDefinitionId = '358470bc-b998-42bd-ab17-a7e34c199c0f'
var containerAppsJobsContributorRoleDefinitionId = '4e3d2b60-56ae-4dc6-a233-09c8e5a82e68'
var websiteContributorRoleDefinitionId = 'de139f84-1756-47ae-9be6-808fbbe84772'
var serviceBusDataSenderRoleDefinitionId = '69a216fc-b8fb-44d8-bc22-1f3c2cd27a39'
var serviceBusDataReceiverRoleDefinitionId = '4f6d3b9b-027b-4f4c-9142-0e5a2a2247e0'
var searchServiceContributorRoleDefinitionId = '7ca78c08-252a-4471-8644-bb5ff32d4ba0'
var searchIndexDataContributorRoleDefinitionId = '8ebe5a00-799e-43f5-93ac-243d3dce84a7'
var cognitiveServicesOpenAIUserRoleDefinitionId = '5e0bd9bd-7b93-4f28-af87-19fc36ad61bd'
var searchEnabled = !empty(searchIntegration.serviceName)
var voiceEnabled = !empty(voiceIntegration.deploymentName)
var voiceEnvironment = voiceEnabled ? [
  {
    name: 'VOICELIVE_ENDPOINT'
    value: 'https://${foundryAccount.name}.cognitiveservices.azure.com'
  }
  {
    name: 'VOICELIVE_API_VERSION'
    value: '2026-01-01-preview'
  }
  {
    name: 'VOICELIVE_MODEL'
    value: voiceIntegration.deploymentName
  }
  {
    name: 'VOICELIVE_PROFILE'
    value: voiceIntegration.profile
  }
  {
    name: 'VOICELIVE_VOICE'
    value: 'en-GB-SoniaNeural'
  }
] : []
var searchEnvironment = searchEnabled ? [
  {
    name: 'AZURE_SEARCH_ENDPOINT'
    value: 'https://${searchIntegration.serviceName}.search.windows.net'
  }
  {
    name: 'AZURE_SEARCH_INDEX'
    value: searchIntegration.indexName
  }
  {
    name: 'AZURE_OPENAI_ENDPOINT'
    value: 'https://${searchIntegration.embeddingAccountName}.openai.azure.com'
  }
  {
    name: 'AZURE_OPENAI_EMBEDDING_DEPLOYMENT'
    value: searchIntegration.embeddingDeploymentName
  }
  {
    name: 'EMBEDDING_DIMENSIONS'
    value: string(searchIntegration.embeddingDimensions)
  }
] : []

resource searchService 'Microsoft.Search/searchServices@2023-11-01' = if (searchEnabled) {
  name: searchIntegration.serviceName
  location: location
  tags: tags
  sku: {
    name: 'standard'
  }
  properties: {
    publicNetworkAccess: 'disabled'
    disableLocalAuth: true
    hostingMode: 'default'
    replicaCount: 1
    partitionCount: 1
    semanticSearch: 'free'
    networkRuleSet: {
      ipRules: []
    }
  }
}

resource embeddingAccount 'Microsoft.CognitiveServices/accounts@2024-10-01' existing = if (searchEnabled && searchIntegration.embeddingAccountName != foundryAccountName) {
  name: searchIntegration.embeddingAccountName
}

resource privateEndpointNetworkSecurityGroup 'Microsoft.Network/networkSecurityGroups@2024-05-01' = {
  name: privateEndpointNetworkSecurityGroupName
  location: location
  tags: tags
  properties: {
    securityRules: []
  }
}

resource appServiceNetworkSecurityGroup 'Microsoft.Network/networkSecurityGroups@2024-05-01' = {
  name: appServiceNetworkSecurityGroupName
  location: location
  tags: tags
  properties: {
    securityRules: []
  }
}

resource containerAppsNetworkSecurityGroup 'Microsoft.Network/networkSecurityGroups@2024-05-01' = {
  name: containerAppsNetworkSecurityGroupName
  location: location
  tags: tags
  properties: {
    securityRules: []
  }
}

resource virtualNetwork 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: virtualNetworkName
  location: location
  tags: tags
  properties: {
    addressSpace: {
      addressPrefixes: [
        virtualNetworkAddressPrefix
      ]
    }
    subnets: [
      {
        name: privateEndpointSubnetName
        properties: {
          addressPrefix: privateEndpointSubnetPrefix
          networkSecurityGroup: {
            id: privateEndpointNetworkSecurityGroup.id
          }
          privateEndpointNetworkPolicies: 'Disabled'
          privateLinkServiceNetworkPolicies: 'Enabled'
        }
      }
      {
        name: appServiceSubnetName
        properties: {
          addressPrefix: appServiceSubnetPrefix
          networkSecurityGroup: {
            id: appServiceNetworkSecurityGroup.id
          }
          delegations: [
            {
              name: 'app-service-delegation'
              properties: {
                serviceName: 'Microsoft.Web/serverFarms'
              }
            }
          ]
          privateEndpointNetworkPolicies: 'Enabled'
          privateLinkServiceNetworkPolicies: 'Enabled'
        }
      }
      {
        name: containerAppsSubnetName
        properties: {
          addressPrefix: containerAppsSubnetPrefix
          networkSecurityGroup: {
            id: containerAppsNetworkSecurityGroup.id
          }
          delegations: [
            {
              name: 'container-apps-environment-delegation'
              properties: {
                serviceName: 'Microsoft.App/environments'
              }
            }
          ]
          privateEndpointNetworkPolicies: 'Enabled'
          privateLinkServiceNetworkPolicies: 'Enabled'
        }
      }
    ]
  }
}

resource privateEndpointSubnet 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' existing = {
  parent: virtualNetwork
  name: privateEndpointSubnetName
}

resource appServiceSubnet 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' existing = {
  parent: virtualNetwork
  name: appServiceSubnetName
}

resource containerAppsSubnet 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' existing = {
  parent: virtualNetwork
  name: containerAppsSubnetName
}

resource appServicePlan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: appServicePlanName
  location: location
  kind: 'linux'
  tags: tags
  sku: {
    name: appServicePlanSkuName
    tier: appServicePlanSkuTier
    capacity: 1
  }
  properties: {
    reserved: true
  }
}

resource webApp 'Microsoft.Web/sites@2024-04-01' = {
  name: webAppName
  location: location
  kind: 'app,linux'
  tags: tags
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    serverFarmId: appServicePlan.id
    httpsOnly: true
    publicNetworkAccess: 'Enabled'
    virtualNetworkSubnetId: appServiceSubnet.id
    siteConfig: {
      appSettings: concat([
        {
          name: 'DEMO_MODE'
          value: demoMode ? 'true' : 'false'
        }
        {
          name: 'STORAGE_BLOB_ENDPOINT'
          value: storageAccount.properties.primaryEndpoints.blob
        }
        {
          name: 'SUBMISSIONS_CONTAINER_NAME'
          value: submissionsContainerName
        }
        {
          name: 'INTAKE_RESULTS_CONTAINER_NAME'
          value: intakeResultsContainerName
        }
        {
          name: 'SERVICE_BUS_NAMESPACE_FQDN'
          value: '${serviceBusNamespace.name}.servicebus.windows.net'
        }
        {
          name: 'SERVICE_BUS_INPUT_QUEUE_NAME'
          value: submissionIntakeQueue.name
        }
        {
          name: 'SERVICE_BUS_ORCHESTRATION_QUEUE_NAME'
          value: agentResultsQueue.name
        }
        {
          name: 'DATA_PROVIDER'
          value: 'cosmos'
        }
        {
          name: 'COSMOS_ENDPOINT'
          value: cosmosAccount.properties.documentEndpoint
        }
        {
          name: 'COSMOS_DATABASE_NAME'
          value: cosmosDatabaseName
        }
        {
          name: 'COSMOS_REFERENCE_CONTAINER_NAME'
          value: cosmosReferenceContainerName
        }
      ], searchEnvironment, voiceEnvironment, !empty(emailIntake.workflowName) ? [
        {
          name: 'ATLAS_INTAKE_KEY'
          value: atlasIntakeKey
        }
        {
          name: 'LOGICAPP_WORKFLOW_URL'
          value: 'https://management.azure.com${resourceId('Microsoft.Logic/workflows', emailIntake.workflowName)}'
        }
      ] : [])
      alwaysOn: true
      appCommandLine: initializeReferenceDataOnStartup
        ? 'node scripts/import-treaty-reference-data.mjs --verify && npm start'
        : 'npm start'
      ftpsState: 'Disabled'
      http20Enabled: true
      linuxFxVersion: 'NODE|22-lts'
      minTlsVersion: '1.2'
      vnetRouteAllEnabled: true
      webSocketsEnabled: true
    }
  }
  dependsOn: [
    searchPrivateDnsZoneGroup
  ]
}

module brokerEmailIntake './modules/broker-email-intake.bicep' = if (!empty(emailIntake.workflowName)) {
  params: {
    location: location
    tags: tags
    settings: emailIntake
    intakeUri: 'https://${webApp.properties.defaultHostName}/api/intake/submissions'
    atlasIntakeKey: atlasIntakeKey
    webAppPrincipalId: webApp.identity.principalId
  }
}

resource storageAccount 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageAccountName
  location: location
  kind: 'StorageV2'
  tags: tags
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    accessTier: 'Hot'
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
    publicNetworkAccess: 'Disabled'
    supportsHttpsTrafficOnly: true
    networkAcls: {
      bypass: 'AzureServices'
      defaultAction: 'Deny'
      ipRules: []
      virtualNetworkRules: []
    }
  }
}

resource submissionsContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  name: '${storageAccount.name}/default/${submissionsContainerName}'
  properties: {
    publicAccess: 'None'
  }
}

resource intakeResultsContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  name: '${storageAccount.name}/default/${intakeResultsContainerName}'
  properties: {
    publicAccess: 'None'
  }
}

resource cosmosAccount 'Microsoft.DocumentDB/databaseAccounts@2024-05-15' = {
  name: cosmosAccountName
  location: location
  kind: 'GlobalDocumentDB'
  tags: tags
  properties: {
    databaseAccountOfferType: 'Standard'
    locations: [
      {
        locationName: location
        failoverPriority: 0
        isZoneRedundant: false
      }

    ]
    consistencyPolicy: {
      defaultConsistencyLevel: 'Session'
    }
    backupPolicy: {
      type: 'Periodic'
      periodicModeProperties: {
        backupIntervalInMinutes: 240
        backupRetentionIntervalInHours: 8
        backupStorageRedundancy: 'Geo'
      }
    }
    disableLocalAuth: true
    enableAutomaticFailover: true
    enableFreeTier: false
    ipRules: []
    minimalTlsVersion: 'Tls12'
    networkAclBypass: 'None'
    publicNetworkAccess: 'Disabled'
    virtualNetworkRules: []
  }
}

module cosmosReferenceData './modules/treaty-reference-data.bicep' = {
  name: 'treaty-reference-data'
  params: {
    cosmosAccountName: cosmosAccount.name
    cosmosDatabaseName: cosmosDatabaseName
    cosmosReferenceContainerName: cosmosReferenceContainerName
  }
}

resource documentIntelligence 'Microsoft.CognitiveServices/accounts@2024-10-01' = {
  name: documentIntelligenceName
  location: location
  kind: 'FormRecognizer'
  tags: tags
  sku: {
    name: 'S0'
  }
  properties: {
    customSubDomainName: documentIntelligenceName
    disableLocalAuth: true
    publicNetworkAccess: 'Disabled'
    networkAcls: {
      defaultAction: 'Deny'
      ipRules: []
      virtualNetworkRules: []
    }
  }
}

resource foundryAccount 'Microsoft.CognitiveServices/accounts@2025-06-01' = {
  name: foundryAccountName
  location: foundryLocation
  kind: 'AIServices'
  tags: tags
  sku: {
    name: 'S0'
  }
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    allowProjectManagement: true
    customSubDomainName: foundryAccountName
    disableLocalAuth: true
    publicNetworkAccess: 'Disabled'
    networkAcls: {
      defaultAction: 'Deny'
      ipRules: []
      virtualNetworkRules: []
    }
  }
}

resource foundryProject 'Microsoft.CognitiveServices/accounts/projects@2025-06-01' = {
  parent: foundryAccount
  name: foundryProjectName
  location: foundryLocation
  tags: tags
  identity: {
    type: 'SystemAssigned'
  }
  properties: {}
}

resource foundryModelDeployment 'Microsoft.CognitiveServices/accounts/deployments@2024-10-01' = {
  parent: foundryAccount
  name: foundryModelDeploymentName
  sku: {
    name: foundryModelSkuName
    capacity: foundryModelCapacity
  }
  properties: {
    model: {
      format: 'OpenAI'
      name: foundryModelDeploymentName
      version: foundryModelVersion
    }
    raiPolicyName: 'Microsoft.DefaultV2'
    versionUpgradeOption: 'OnceNewDefaultVersionAvailable'
  }
  dependsOn: [
    foundryProject
  ]
}

resource searchEmbeddingDeployment 'Microsoft.CognitiveServices/accounts/deployments@2024-10-01' = if (searchEnabled && searchIntegration.embeddingAccountName == foundryAccountName) {
  parent: foundryAccount
  name: searchIntegration.embeddingDeploymentName
  sku: {
    name: searchEmbeddingModelSkuName
    capacity: searchEmbeddingModelCapacity
  }
  properties: {
    model: {
      format: 'OpenAI'
      name: 'text-embedding-3-small'
      version: '1'
    }
    versionUpgradeOption: 'NoAutoUpgrade'
  }
  dependsOn: [
    foundryModelDeployment
  ]
}

resource voiceModelDeployment 'Microsoft.CognitiveServices/accounts/deployments@2024-10-01' = if (voiceEnabled) {
  parent: foundryAccount
  name: voiceIntegration.deploymentName
  sku: {
    name: voiceIntegration.skuName
    capacity: voiceIntegration.capacity
  }
  properties: {
    model: {
      format: 'OpenAI'
      name: voiceIntegration.modelName
      version: voiceIntegration.modelVersion
    }
    raiPolicyName: 'Microsoft.DefaultV2'
    versionUpgradeOption: 'NoAutoUpgrade'
  }
  dependsOn: [
    foundryModelDeployment
    searchEmbeddingDeployment
  ]
}

resource logAnalyticsWorkspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: logAnalyticsWorkspaceName
  location: location
  tags: tags
  properties: {
    features: {
      enableLogAccessUsingOnlyResourcePermissions: true
    }
    publicNetworkAccessForIngestion: 'Enabled'
    publicNetworkAccessForQuery: 'Enabled'
    retentionInDays: logAnalyticsRetentionInDays
    sku: {
      name: 'PerGB2018'
    }
  }
}

resource applicationInsights 'Microsoft.Insights/components@2020-02-02' = {
  name: applicationInsightsName
  location: location
  kind: 'web'
  tags: tags
  properties: {
    Application_Type: 'web'
    DisableIpMasking: false
    IngestionMode: 'LogAnalytics'
    publicNetworkAccessForIngestion: 'Enabled'
    publicNetworkAccessForQuery: 'Enabled'
    RetentionInDays: applicationInsightsRetentionInDays
    WorkspaceResourceId: logAnalyticsWorkspace.id
  }
}

resource containerRegistry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: containerRegistryName
  location: location
  tags: tags
  sku: {
    name: 'Standard'
  }
  properties: {
    adminUserEnabled: false
    dataEndpointEnabled: false
    publicNetworkAccess: 'Enabled'
  }
}

resource serviceBusNamespace 'Microsoft.ServiceBus/namespaces@2024-01-01' = {
  name: serviceBusNamespaceName
  location: location
  tags: tags
  sku: {
    name: 'Standard'
    tier: 'Standard'
  }
  properties: {
    disableLocalAuth: true
    minimumTlsVersion: '1.2'
    publicNetworkAccess: 'Enabled'
    zoneRedundant: true
  }
}

resource submissionIntakeQueue 'Microsoft.ServiceBus/namespaces/queues@2024-01-01' = {
  parent: serviceBusNamespace
  name: submissionIntakeQueueName
  properties: {
    deadLetteringOnMessageExpiration: true
    defaultMessageTimeToLive: 'P7D'
    duplicateDetectionHistoryTimeWindow: 'PT10M'
    enableBatchedOperations: true
    lockDuration: 'PT5M'
    maxDeliveryCount: 5
    maxSizeInMegabytes: 1024
    requiresDuplicateDetection: true
    requiresSession: true
    status: 'Active'
  }
}

resource agentResultsQueue 'Microsoft.ServiceBus/namespaces/queues@2024-01-01' = {
  parent: serviceBusNamespace
  name: agentResultsQueueName
  properties: {
    deadLetteringOnMessageExpiration: true
    defaultMessageTimeToLive: 'P7D'
    duplicateDetectionHistoryTimeWindow: 'PT10M'
    enableBatchedOperations: true
    lockDuration: 'PT5M'
    maxDeliveryCount: 5
    maxSizeInMegabytes: 1024
    requiresDuplicateDetection: true
    requiresSession: true
    status: 'Active'
  }
}

resource humanReviewQueue 'Microsoft.ServiceBus/namespaces/queues@2024-01-01' = {
  parent: serviceBusNamespace
  name: humanReviewQueueName
  properties: {
    deadLetteringOnMessageExpiration: true
    defaultMessageTimeToLive: 'P14D'
    duplicateDetectionHistoryTimeWindow: 'PT10M'
    enableBatchedOperations: true
    lockDuration: 'PT5M'
    maxDeliveryCount: 10
    maxSizeInMegabytes: 1024
    requiresDuplicateDetection: true
    requiresSession: true
    status: 'Active'
  }
}

resource orchestratorPullIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' = {
  name: orchestratorPullIdentityName
  location: location
  tags: tags
}

resource submissionIntakePullIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' = {
  name: submissionIntakePullIdentityName
  location: location
  tags: tags
}

resource githubDeploymentIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' existing = {
  name: githubDeploymentIdentityName
}

resource referenceImportIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' = {
  name: '${referenceImportJobName}-id'
  location: location
  tags: tags
}

resource referenceImportAcrPullAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(containerRegistry.id, referenceImportIdentity.id, acrPullRoleDefinitionId)
  scope: containerRegistry
  properties: {
    principalId: referenceImportIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', acrPullRoleDefinitionId)
  }
}

resource orchestratorAcrPullAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(containerRegistry.id, orchestratorPullIdentity.id, acrPullRoleDefinitionId)
  scope: containerRegistry
  properties: {
    principalId: orchestratorPullIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', acrPullRoleDefinitionId)
  }
}

resource submissionIntakeAcrPullAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(containerRegistry.id, submissionIntakePullIdentity.id, acrPullRoleDefinitionId)
  scope: containerRegistry
  properties: {
    principalId: submissionIntakePullIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', acrPullRoleDefinitionId)
  }
}

resource githubDeploymentAcrPushAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(containerRegistry.id, githubDeploymentIdentity.id, acrPushRoleDefinitionId)
  scope: containerRegistry
  properties: {
    principalId: githubDeploymentIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', acrPushRoleDefinitionId)
  }
}

resource containerAppsEnvironment 'Microsoft.App/managedEnvironments@2025-01-01' = {
  name: containerAppsEnvironmentName
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logAnalyticsWorkspace.properties.customerId
        sharedKey: logAnalyticsWorkspace.listKeys().primarySharedKey
      }
    }
    vnetConfiguration: {
      infrastructureSubnetId: containerAppsSubnet.id
      internal: true
    }
    workloadProfiles: [
      {
        name: 'Consumption'
        workloadProfileType: 'Consumption'
      }
    ]
    zoneRedundant: false
  }
}

module containerAppsPrivateDns './modules/container-apps-private-dns.bicep' = {
  name: 'containerAppsPrivateDns'
  params: {
    environmentStaticIp: containerAppsEnvironment.properties.staticIp
    privateDnsZoneName: containerAppsEnvironment.properties.defaultDomain
    virtualNetworkId: virtualNetwork.id
  }
}

resource orchestratorContainerApp 'Microsoft.App/containerApps@2025-01-01' = {
  name: orchestratorContainerAppName
  location: location
  tags: tags
  identity: {
    type: 'SystemAssigned, UserAssigned'
    userAssignedIdentities: {
      '${orchestratorPullIdentity.id}': {}
    }
  }
  properties: {
    environmentId: containerAppsEnvironment.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        allowInsecure: false
        external: false
        targetPort: 8088
        transport: 'auto'
      }
      registries: [
        {
          identity: orchestratorPullIdentity.id
          server: containerRegistry.properties.loginServer
        }
      ]
      secrets: [
        {
          name: 'application-insights-connection-string'
          value: applicationInsights.properties.ConnectionString
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'treaty-orchestrator'
          image: '${containerRegistry.properties.loginServer}/${orchestratorImageRepository}:${orchestratorImageTag}'
          env: [
            {
              name: 'FOUNDRY_PROJECT_ENDPOINT'
              value: 'https://${foundryAccountName}.services.ai.azure.com/api/projects/${foundryProjectName}'
            }
            {
              name: 'FOUNDRY_MODEL_DEPLOYMENT_NAME'
              value: foundryModelDeployment.name
            }
            {
              name: 'APPLICATIONINSIGHTS_CONNECTION_STRING'
              secretRef: 'application-insights-connection-string'
            }
            {
              name: 'SERVICE_BUS_NAMESPACE_FQDN'
              value: '${serviceBusNamespace.name}.servicebus.windows.net'
            }
            {
              name: 'SERVICE_BUS_INPUT_QUEUE_NAME'
              value: agentResultsQueue.name
            }
            {
              name: 'STORAGE_BLOB_ENDPOINT'
              value: storageAccount.properties.primaryEndpoints.blob
            }
            {
              name: 'INTAKE_RESULTS_CONTAINER_NAME'
              value: intakeResultsContainerName
            }
            {
              name: 'DATA_PROVIDER'
              value: 'cosmos'
            }
            {
              name: 'COSMOS_ENDPOINT'
              value: cosmosAccount.properties.documentEndpoint
            }
            {
              name: 'COSMOS_DATABASE_NAME'
              value: cosmosDatabaseName
            }
            {
              name: 'COSMOS_REFERENCE_CONTAINER_NAME'
              value: cosmosReferenceContainerName
            }
          ]
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
          probes: [
            {
              type: 'Liveness'
              httpGet: {
                path: '/live'
                port: 8088
                scheme: 'HTTP'
              }
              initialDelaySeconds: 15
              periodSeconds: 30
              timeoutSeconds: 5
              failureThreshold: 3
            }
            {
              type: 'Readiness'
              httpGet: {
                path: '/live'
                port: 8088
                scheme: 'HTTP'
              }
              initialDelaySeconds: 5
              periodSeconds: 10
              timeoutSeconds: 5
              failureThreshold: 3
              successThreshold: 1
            }
          ]
        }
      ]
      scale: {
        minReplicas: 0
        maxReplicas: 1
        pollingInterval: 15
        cooldownPeriod: 300
        rules: [
          {
            name: 'orchestration-service-bus'
            custom: {
              type: 'azure-servicebus'
              identity: 'system'
              metadata: {
                namespace: serviceBusNamespace.name
                queueName: agentResultsQueue.name
                messageCount: '1'
              }
            }
          }
        ]
      }
    }
    workloadProfileName: 'Consumption'
  }
  dependsOn: [
    orchestratorAcrPullAssignment
  ]
}

resource submissionIntakeContainerApp 'Microsoft.App/containerApps@2025-01-01' = {
  name: submissionIntakeContainerAppName
  location: location
  tags: tags
  identity: {
    type: 'SystemAssigned, UserAssigned'
    userAssignedIdentities: {
      '${submissionIntakePullIdentity.id}': {}
    }
  }
  properties: {
    environmentId: containerAppsEnvironment.id
    configuration: {
      activeRevisionsMode: 'Single'
      registries: [
        {
          identity: submissionIntakePullIdentity.id
          server: containerRegistry.properties.loginServer
        }
      ]
      secrets: [
        {
          name: 'application-insights-connection-string'
          value: applicationInsights.properties.ConnectionString
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'submission-intake'
          image: '${containerRegistry.properties.loginServer}/${submissionIntakeImageRepository}:${submissionIntakeImageTag}'
          env: concat([
            {
              name: 'FOUNDRY_PROJECT_ENDPOINT'
              value: 'https://${foundryAccountName}.services.ai.azure.com/api/projects/${foundryProjectName}'
            }
            {
              name: 'FOUNDRY_MODEL_DEPLOYMENT_NAME'
              value: foundryModelDeployment.name
            }
            {
              name: 'SERVICE_BUS_NAMESPACE_FQDN'
              value: '${serviceBusNamespace.name}.servicebus.windows.net'
            }
            {
              name: 'SERVICE_BUS_INPUT_QUEUE_NAME'
              value: submissionIntakeQueue.name
            }
            {
              name: 'SERVICE_BUS_OUTPUT_QUEUE_NAME'
              value: agentResultsQueue.name
            }
            {
              name: 'STORAGE_BLOB_ENDPOINT'
              value: storageAccount.properties.primaryEndpoints.blob
            }
            {
              name: 'INTAKE_OUTPUT_CONTAINER_NAME'
              value: intakeResultsContainerName
            }
            {
              name: 'DOCUMENT_INTELLIGENCE_ENDPOINT'
              value: documentIntelligence.properties.endpoint
            }
            {
              name: 'INTAKE_MAX_COMPRESSED_MB'
              value: '100'
            }
            {
              name: 'INTAKE_MAX_EXPANDED_MB'
              value: '200'
            }
            {
              name: 'INTAKE_MAX_FILES'
              value: '10'
            }
            {
              name: 'INTAKE_MODEL_MAX_CHARACTERS'
              value: '150000'
            }
            {
              name: 'PORT'
              value: '8089'
            }
            {
              name: 'APPLICATIONINSIGHTS_CONNECTION_STRING'
              secretRef: 'application-insights-connection-string'
            }
          ], searchEnvironment)
          resources: {
            cpu: json('1.0')
            memory: '2Gi'
          }
          probes: [
            {
              type: 'Liveness'
              httpGet: {
                path: '/live'
                port: 8089
                scheme: 'HTTP'
              }
              initialDelaySeconds: 15
              periodSeconds: 30
              timeoutSeconds: 5
              failureThreshold: 3
            }
          ]
        }
      ]
      scale: {
        minReplicas: 0
        maxReplicas: 3
        pollingInterval: 15
        cooldownPeriod: 300
        rules: [
          {
            name: 'submission-intake-service-bus'
            custom: {
              type: 'azure-servicebus'
              identity: 'system'
              metadata: {
                namespace: serviceBusNamespace.name
                queueName: submissionIntakeQueue.name
                messageCount: '1'
              }
            }
          }
        ]
      }
    }
    workloadProfileName: 'Consumption'
  }
  dependsOn: [
    submissionIntakeAcrPullAssignment
    searchPrivateDnsZoneGroup
  ]
}

resource githubDeploymentIntakeContributorAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(
    submissionIntakeContainerApp.id,
    githubDeploymentIdentity.id,
    containerAppsContributorRoleDefinitionId
  )
  scope: submissionIntakeContainerApp
  properties: {
    principalId: githubDeploymentIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      containerAppsContributorRoleDefinitionId
    )
  }
}

resource referenceImportJob 'Microsoft.App/jobs@2025-01-01' = {
  name: referenceImportJobName
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${referenceImportIdentity.id}': {}
    }
  }
  properties: {
    environmentId: containerAppsEnvironment.id
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 300
      replicaRetryLimit: 1
      manualTriggerConfig: {
        parallelism: 1
        replicaCompletionCount: 1
      }
      registries: [
        {
          identity: referenceImportIdentity.id
          server: containerRegistry.properties.loginServer
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'reference-import'
          image: '${containerRegistry.properties.loginServer}/reference-data:${referenceImportImageTag}'
          env: [
            {
              name: 'AZURE_CLIENT_ID'
              value: referenceImportIdentity.properties.clientId
            }
            {
              name: 'COSMOS_ENDPOINT'
              value: cosmosAccount.properties.documentEndpoint
            }
            {
              name: 'COSMOS_DATABASE_NAME'
              value: cosmosDatabaseName
            }
            {
              name: 'COSMOS_REFERENCE_CONTAINER_NAME'
              value: cosmosReferenceContainerName
            }
          ]
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
        }
      ]
    }
  }
  dependsOn: [
    referenceImportAcrPullAssignment
    referenceImportCosmosAssignment
    cosmosPrivateDnsZoneGroup
    cosmosPrivateDnsVnetLink
  ]
}

resource githubDeploymentReferenceImportAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(referenceImportJob.id, githubDeploymentIdentity.id, containerAppsJobsContributorRoleDefinitionId)
  scope: referenceImportJob
  properties: {
    principalId: githubDeploymentIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', containerAppsJobsContributorRoleDefinitionId)
  }
}

resource githubDeploymentWebContributorAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(webApp.id, githubDeploymentIdentity.id, websiteContributorRoleDefinitionId)
  scope: webApp
  properties: {
    principalId: githubDeploymentIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', websiteContributorRoleDefinitionId)
  }
}

resource githubDeploymentOrchestratorContributorAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(
    orchestratorContainerApp.id,
    githubDeploymentIdentity.id,
    containerAppsContributorRoleDefinitionId
  )
  scope: orchestratorContainerApp
  properties: {
    principalId: githubDeploymentIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      containerAppsContributorRoleDefinitionId
    )
  }
}

resource webAppDiagnosticSettings 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'app-service-resource-logs'
  scope: webApp
  properties: {
    workspaceId: logAnalyticsWorkspace.id
    storageAccountId: storageAccount.id
    logs: [
      {
        categoryGroup: 'allLogs'
        enabled: true
      }
    ]
    metrics: [
      {
        category: 'AllMetrics'
        enabled: true
      }
    ]
  }
}

resource serviceBusDiagnosticSettings 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'service-bus-resource-logs'
  scope: serviceBusNamespace
  properties: {
    workspaceId: logAnalyticsWorkspace.id
    logs: [
      {
        categoryGroup: 'allLogs'
        enabled: true
      }
    ]
    metrics: [
      {
        category: 'AllMetrics'
        enabled: true
      }
    ]
  }
}

resource storageManagementPolicy 'Microsoft.Storage/storageAccounts/managementPolicies@2023-05-01' = {
  parent: storageAccount
  name: 'default'
  properties: {
    policy: {
      rules: [
        {
          name: 'retain-diagnostic-data-365-days'
          type: 'Lifecycle'
          enabled: true
          definition: {
            actions: {
              baseBlob: {
                delete: {
                  daysAfterModificationGreaterThan: 365
                }
              }
            }
            filters: {
              blobTypes: [
                'blockBlob'
              ]
              prefixMatch: [
                'insights-logs-'
                'insights-metrics-'
              ]
            }
          }
        }
      ]
    }
  }
}

resource blobPrivateDnsZone 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: 'privatelink.blob.${environment().suffixes.storage}'
  location: 'global'
  tags: tags
}

resource cosmosPrivateDnsZone 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: 'privatelink.documents.azure.com'
  location: 'global'
  tags: tags
}

resource cognitiveServicesPrivateDnsZone 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: 'privatelink.cognitiveservices.azure.com'
  location: 'global'
  tags: tags
}

resource openAiPrivateDnsZone 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: 'privatelink.openai.azure.com'
  location: 'global'
  tags: tags
}

resource foundryServicesPrivateDnsZone 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: 'privatelink.services.ai.azure.com'
  location: 'global'
  tags: tags
}

resource searchPrivateDnsZone 'Microsoft.Network/privateDnsZones@2020-06-01' = if (searchEnabled) {
  name: 'privatelink.search.windows.net'
  location: 'global'
  tags: tags
}

resource blobPrivateDnsVnetLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
  parent: blobPrivateDnsZone
  name: '${virtualNetworkName}-link'
  location: 'global'
  tags: tags
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: virtualNetwork.id
    }
  }
}

resource cosmosPrivateDnsVnetLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
  parent: cosmosPrivateDnsZone
  name: '${virtualNetworkName}-link'
  location: 'global'
  tags: tags
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: virtualNetwork.id
    }
  }
}

resource cognitiveServicesPrivateDnsVnetLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
  parent: cognitiveServicesPrivateDnsZone
  name: '${virtualNetworkName}-link'
  location: 'global'
  tags: tags
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: virtualNetwork.id
    }
  }
}

resource openAiPrivateDnsVnetLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
  parent: openAiPrivateDnsZone
  name: '${virtualNetworkName}-link'
  location: 'global'
  tags: tags
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: virtualNetwork.id
    }
  }
}

resource foundryServicesPrivateDnsVnetLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
  parent: foundryServicesPrivateDnsZone
  name: '${virtualNetworkName}-link'
  location: 'global'
  tags: tags
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: virtualNetwork.id
    }
  }
}

resource searchPrivateDnsVnetLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = if (searchEnabled) {
  parent: searchPrivateDnsZone
  name: searchPrivateDnsVnetLinkName
  location: 'global'
  tags: tags
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: virtualNetwork.id
    }
  }
}

resource searchPrivateEndpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = if (searchEnabled) {
  name: searchPrivateEndpointName
  location: location
  tags: tags
  properties: {
    customNetworkInterfaceName: '${searchPrivateEndpointName}-nic'
    subnet: {
      id: privateEndpointSubnet.id
    }
    privateLinkServiceConnections: [
      {
        name: searchPrivateEndpointName
        properties: {
          privateLinkServiceId: searchService.id
          groupIds: [
            'searchService'
          ]
        }
      }
    ]
  }
}

resource searchPrivateDnsZoneGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = if (searchEnabled) {
  parent: searchPrivateEndpoint
  name: 'default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'privatelink-search-windows-net'
        properties: {
          privateDnsZoneId: searchPrivateDnsZone.id
        }
      }
    ]
  }
  dependsOn: [
    searchPrivateDnsVnetLink
  ]
}

resource storagePrivateEndpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: 'pe-${storageAccountName}-blob'
  location: location
  tags: tags
  properties: {
    subnet: {
      id: privateEndpointSubnet.id
    }
    privateLinkServiceConnections: [
      {
        name: 'blob'
        properties: {
          privateLinkServiceId: storageAccount.id
          groupIds: [
            'blob'
          ]
        }
      }
    ]
  }
}

resource storagePrivateDnsZoneGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = {
  parent: storagePrivateEndpoint
  name: 'default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'blob'
        properties: {
          privateDnsZoneId: blobPrivateDnsZone.id
        }
      }
    ]
  }
}

resource cosmosPrivateEndpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: 'pe-${cosmosAccountName}-sql'
  location: location
  tags: tags
  properties: {
    subnet: {
      id: privateEndpointSubnet.id
    }
    privateLinkServiceConnections: [
      {
        name: 'sql'
        properties: {
          privateLinkServiceId: cosmosAccount.id
          groupIds: [
            'Sql'
          ]
        }
      }
    ]
  }
}

resource cosmosPrivateDnsZoneGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = {
  parent: cosmosPrivateEndpoint
  name: 'default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'sql'
        properties: {
          privateDnsZoneId: cosmosPrivateDnsZone.id
        }
      }
    ]
  }
}

resource documentIntelligencePrivateEndpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: 'pe-${documentIntelligenceName}'
  location: location
  tags: tags
  properties: {
    subnet: {
      id: privateEndpointSubnet.id
    }
    privateLinkServiceConnections: [
      {
        name: 'account'
        properties: {
          privateLinkServiceId: documentIntelligence.id
          groupIds: [
            'account'
          ]
        }
      }
    ]
  }
}

resource documentIntelligencePrivateDnsZoneGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = {
  parent: documentIntelligencePrivateEndpoint
  name: 'default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'cognitive-services'
        properties: {
          privateDnsZoneId: cognitiveServicesPrivateDnsZone.id
        }
      }
    ]
  }
}

resource foundryPrivateEndpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: 'pe-${foundryAccountName}'
  location: location
  tags: tags
  properties: {
    subnet: {
      id: privateEndpointSubnet.id
    }
    privateLinkServiceConnections: [
      {
        name: 'account'
        properties: {
          privateLinkServiceId: foundryAccount.id
          groupIds: [
            'account'
          ]
        }
      }
    ]
  }
}

resource foundryPrivateDnsZoneGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = {
  parent: foundryPrivateEndpoint
  name: 'default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'cognitive-services'
        properties: {
          privateDnsZoneId: cognitiveServicesPrivateDnsZone.id
        }
      }
      {
        name: 'openai'
        properties: {
          privateDnsZoneId: openAiPrivateDnsZone.id
        }
      }
      {
        name: 'foundry-services'
        properties: {
          privateDnsZoneId: foundryServicesPrivateDnsZone.id
        }
      }
    ]
  }
}

resource storageBlobDataContributorAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storageAccount.id, webApp.id, storageBlobDataContributorRoleDefinitionId)
  scope: storageAccount
  properties: {
    principalId: webApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      storageBlobDataContributorRoleDefinitionId
    )
  }
}

resource webAppSubmissionIntakeSenderAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(submissionIntakeQueue.id, webApp.id, serviceBusDataSenderRoleDefinitionId)
  scope: submissionIntakeQueue
  properties: {
    principalId: webApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      serviceBusDataSenderRoleDefinitionId
    )
  }
}

resource webAppOrchestrationSenderAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(agentResultsQueue.id, webApp.id, serviceBusDataSenderRoleDefinitionId)
  scope: agentResultsQueue
  properties: {
    principalId: webApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      serviceBusDataSenderRoleDefinitionId
    )
  }
}

resource documentIntelligenceUserAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(documentIntelligence.id, webApp.id, cognitiveServicesUserRoleDefinitionId)
  scope: documentIntelligence
  properties: {
    principalId: webApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      cognitiveServicesUserRoleDefinitionId
    )
  }
}

resource foundryUserAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: foundryRoleAssignmentName
  scope: foundryAccount
  properties: {
    principalId: webApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', foundryUserRoleDefinitionId)
  }
}

resource orchestratorFoundryUserAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(foundryAccount.id, orchestratorContainerApp.id, foundryUserRoleDefinitionId)
  scope: foundryAccount
  properties: {
    principalId: orchestratorContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', foundryUserRoleDefinitionId)
  }
}

resource orchestratorSubmissionIntakeSenderAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(submissionIntakeQueue.id, orchestratorContainerApp.id, serviceBusDataSenderRoleDefinitionId)
  scope: submissionIntakeQueue
  properties: {
    principalId: orchestratorContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      serviceBusDataSenderRoleDefinitionId
    )
  }
}

resource orchestratorAgentResultsReceiverAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(agentResultsQueue.id, orchestratorContainerApp.id, serviceBusDataReceiverRoleDefinitionId)
  scope: agentResultsQueue
  properties: {
    principalId: orchestratorContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      serviceBusDataReceiverRoleDefinitionId
    )
  }
}

resource orchestratorIntakeResultsContributorAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(intakeResultsContainer.id, orchestratorContainerApp.id, storageBlobDataContributorRoleDefinitionId)
  scope: intakeResultsContainer
  properties: {
    principalId: orchestratorContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      storageBlobDataContributorRoleDefinitionId
    )
  }
}

resource orchestratorHumanReviewSenderAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(humanReviewQueue.id, orchestratorContainerApp.id, serviceBusDataSenderRoleDefinitionId)
  scope: humanReviewQueue
  properties: {
    principalId: orchestratorContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      serviceBusDataSenderRoleDefinitionId
    )
  }
}

resource submissionIntakeQueueReceiverAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(submissionIntakeQueue.id, submissionIntakeContainerApp.id, serviceBusDataReceiverRoleDefinitionId)
  scope: submissionIntakeQueue
  properties: {
    principalId: submissionIntakeContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      serviceBusDataReceiverRoleDefinitionId
    )
  }
}

resource submissionIntakeResultsSenderAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(agentResultsQueue.id, submissionIntakeContainerApp.id, serviceBusDataSenderRoleDefinitionId)
  scope: agentResultsQueue
  properties: {
    principalId: submissionIntakeContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      serviceBusDataSenderRoleDefinitionId
    )
  }
}

resource submissionIntakeSourceReaderAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(submissionsContainer.id, submissionIntakeContainerApp.id, storageBlobDataReaderRoleDefinitionId)
  scope: submissionsContainer
  properties: {
    principalId: submissionIntakeContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      storageBlobDataReaderRoleDefinitionId
    )
  }
}

resource submissionIntakeResultsContributorAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(intakeResultsContainer.id, submissionIntakeContainerApp.id, storageBlobDataContributorRoleDefinitionId)
  scope: intakeResultsContainer
  properties: {
    principalId: submissionIntakeContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      storageBlobDataContributorRoleDefinitionId
    )
  }
}

resource submissionIntakeDocumentIntelligenceUserAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(documentIntelligence.id, submissionIntakeContainerApp.id, cognitiveServicesUserRoleDefinitionId)
  scope: documentIntelligence
  properties: {
    principalId: submissionIntakeContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      cognitiveServicesUserRoleDefinitionId
    )
  }
}

resource submissionIntakeFoundryUserAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(foundryAccount.id, submissionIntakeContainerApp.id, foundryUserRoleDefinitionId)
  scope: foundryAccount
  properties: {
    principalId: submissionIntakeContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', foundryUserRoleDefinitionId)
  }
}

resource intakeSearchServiceContributor 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (searchEnabled) {
  name: guid(searchService.id, submissionIntakeContainerApp.id, searchServiceContributorRoleDefinitionId)
  scope: searchService
  properties: {
    principalId: submissionIntakeContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', searchServiceContributorRoleDefinitionId)
  }
}

resource intakeSearchIndexDataContributor 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (searchEnabled) {
  name: guid(searchService.id, submissionIntakeContainerApp.id, searchIndexDataContributorRoleDefinitionId)
  scope: searchService
  properties: {
    principalId: submissionIntakeContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', searchIndexDataContributorRoleDefinitionId)
  }
}

resource webAppSearchIndexDataContributor 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (searchEnabled) {
  name: guid(searchService.id, webApp.id, searchIndexDataContributorRoleDefinitionId)
  scope: searchService
  properties: {
    description: 'Atlas Workbench email ingestion and hybrid submission search.'
    principalId: webApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', searchIndexDataContributorRoleDefinitionId)
  }
}

resource intakeEmbeddingUser 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (searchEnabled) {
  name: guid(embeddingAccount.id, submissionIntakeContainerApp.id, cognitiveServicesOpenAIUserRoleDefinitionId)
  scope: embeddingAccount
  properties: {
    principalId: submissionIntakeContainerApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', cognitiveServicesOpenAIUserRoleDefinitionId)
  }
}

resource webAppEmbeddingUser 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (searchEnabled) {
  name: guid(embeddingAccount.id, webApp.id, cognitiveServicesOpenAIUserRoleDefinitionId)
  scope: embeddingAccount
  properties: {
    principalId: webApp.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', cognitiveServicesOpenAIUserRoleDefinitionId)
  }
}

resource cosmosDataContributorAssignment 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-05-15' = {
  parent: cosmosAccount
  name: guid(cosmosAccount.id, webApp.id, cosmosDataContributorRoleDefinitionId)
  properties: {
    principalId: webApp.identity.principalId
    roleDefinitionId: '${cosmosAccount.id}/sqlRoleDefinitions/${cosmosDataContributorRoleDefinitionId}'
    scope: cosmosAccount.id
  }

}

resource orchestratorCosmosDataContributorAssignment 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-05-15' = {
  parent: cosmosAccount
  name: guid(cosmosAccount.id, orchestratorContainerApp.id, cosmosReferenceContainerName, cosmosDataContributorRoleDefinitionId)
  properties: {
    principalId: orchestratorContainerApp.identity.principalId
    roleDefinitionId: '${cosmosAccount.id}/sqlRoleDefinitions/${cosmosDataContributorRoleDefinitionId}'
    scope: '${cosmosAccount.id}/dbs/${cosmosDatabaseName}/colls/${cosmosReferenceContainerName}'
  }
  dependsOn: [
    cosmosReferenceData
  ]
}

resource referenceImportCosmosAssignment 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-05-15' = {
  parent: cosmosAccount
  name: guid(cosmosAccount.id, referenceImportIdentity.id, cosmosReferenceContainerName, cosmosDataContributorRoleDefinitionId)
  properties: {
    principalId: referenceImportIdentity.properties.principalId
    roleDefinitionId: '${cosmosAccount.id}/sqlRoleDefinitions/${cosmosDataContributorRoleDefinitionId}'
    scope: '${cosmosAccount.id}/dbs/${cosmosDatabaseName}/colls/${cosmosReferenceContainerName}'
  }
  dependsOn: [
    cosmosReferenceData
  ]
}

output webAppUrl string = 'https://${webApp.properties.defaultHostName}'
output emailIntakeLogicAppId string = !empty(emailIntake.workflowName) ? (brokerEmailIntake.?outputs.workflowId ?? '') : ''
output webAppPrincipalId string = webApp.identity.principalId
output storageBlobEndpoint string = storageAccount.properties.primaryEndpoints.blob
output cosmosEndpoint string = cosmosAccount.properties.documentEndpoint
output cosmosDatabaseName string = cosmosReferenceData.outputs.databaseName
output cosmosReferenceContainerName string = cosmosReferenceData.outputs.containerName
output documentIntelligenceEndpoint string = documentIntelligence.properties.endpoint
output foundryProjectEndpoint string = 'https://${foundryAccountName}.services.ai.azure.com/api/projects/${foundryProjectName}'
output azureSearchEndpoint string = searchEnabled ? 'https://${searchIntegration.serviceName}.search.windows.net' : ''
output azureSearchIndex string = searchEnabled ? searchIntegration.indexName : ''
output azureOpenAIEndpoint string = searchEnabled ? 'https://${searchIntegration.embeddingAccountName}.openai.azure.com' : ''
output logAnalyticsWorkspaceId string = logAnalyticsWorkspace.id
output applicationInsightsId string = applicationInsights.id
output containerRegistryId string = containerRegistry.id
output containerRegistryLoginServer string = containerRegistry.properties.loginServer
output serviceBusNamespaceId string = serviceBusNamespace.id
output serviceBusNamespaceEndpoint string = serviceBusNamespace.properties.serviceBusEndpoint
output serviceBusNamespaceFqdn string = '${serviceBusNamespace.name}.servicebus.windows.net'
output submissionIntakeQueueId string = submissionIntakeQueue.id
output agentResultsQueueId string = agentResultsQueue.id
output humanReviewQueueId string = humanReviewQueue.id
output submissionsContainerId string = submissionsContainer.id
output intakeResultsContainerId string = intakeResultsContainer.id
output containerAppsEnvironmentId string = containerAppsEnvironment.id
output referenceImportJobId string = referenceImportJob.id
output containerAppsPrivateDnsZoneId string = containerAppsPrivateDns.outputs.privateDnsZoneId
output orchestratorContainerAppId string = orchestratorContainerApp.id
output orchestratorContainerAppFqdn string = orchestratorContainerApp.properties.configuration.ingress.fqdn
output orchestratorContainerAppPrincipalId string = orchestratorContainerApp.identity.principalId
output orchestratorImage string = '${containerRegistry.properties.loginServer}/${orchestratorImageRepository}:${orchestratorImageTag}'
output submissionIntakeContainerAppId string = submissionIntakeContainerApp.id
output submissionIntakeContainerAppPrincipalId string = submissionIntakeContainerApp.identity.principalId
output submissionIntakeImage string = '${containerRegistry.properties.loginServer}/${submissionIntakeImageRepository}:${submissionIntakeImageTag}'
output foundryModelDeploymentId string = foundryModelDeployment.id
output virtualNetworkId string = virtualNetwork.id
