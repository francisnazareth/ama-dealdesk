using './main.bicep'

param location = 'swedencentral'

param tags = {
  application: 'atlas-dealdesk'
  environment: 'development'
  managedBy: 'bicep'
}

param appServicePlanName = 'ASP-rgama2027-9apc6'
param webAppName = 'ama-dealdesk-adafc151'
param storageAccountName = 'stamadealdeskfn01'
param cosmosAccountName = 'amadealdeskcosmosfn01'
param documentIntelligenceName = 'ama-docintel-fn-swe-01'
param foundryAccountName = 'ama-foundry-resource'
param foundryProjectName = 'ama-foundry'
param logAnalyticsWorkspaceName = 'law-ama-dealdesk-fn-01'
param applicationInsightsName = 'appi-ama-dealdesk-swe-01'
param containerRegistryName = 'acrdealdeskswe'
param serviceBusNamespaceName = 'dealdesk-routing-swe-fn-01'
param submissionIntakeQueueName = 'submission-intake'
param agentResultsQueueName = 'agent-results'
param humanReviewQueueName = 'human-review'
param containerAppsEnvironmentName = 'cae-ama-dealdesk-fn-swe-01'
param orchestratorContainerAppName = 'aca-ama-dealdesk-orchestrator-01'
param orchestratorPullIdentityName = 'id-ama-dealdesk-orchestrator-pull-fn-swe-01'
param submissionIntakeContainerAppName = 'aca-ama-dealdesk-intake-01'
param submissionIntakePullIdentityName = 'id-ama-dealdesk-intake-pull-fn-swe-01'
param submissionIntakeImageRepository = 'submission-intake'
param submissionIntakeImageTag = '20261105-1302'
param submissionsContainerName = 'submissions'
param intakeResultsContainerName = 'intake-results'
param orchestratorImageRepository = 'treaty-orchestrator'
param orchestratorImageTag = '20261024-2210'
param foundryModelDeploymentName = 'gpt-6.1-sol'
param foundryModelVersion = '2026-09-29'
param foundryModelSkuName = 'DataZoneStandard'
param foundryModelCapacity = 125
param virtualNetworkName = 'vnet-ama-fn-swe-01'
param foundryRoleAssignmentName = 'c15993b4-c6e2-4e62-8285-51ba792f4e52'

param logAnalyticsRetentionInDays = 30
param applicationInsightsRetentionInDays = 90

param virtualNetworkAddressPrefix = '10.0.0.0/23'
param privateEndpointSubnetName = 'snet-pe'
param privateEndpointSubnetPrefix = '10.0.0.0/27'
param appServiceSubnetName = 'snet-appservice-outbound'
param appServiceSubnetPrefix = '10.0.0.32/27'
param containerAppsSubnetName = 'snet-container-apps'
param containerAppsSubnetPrefix = '10.0.0.64/27'
param privateEndpointNetworkSecurityGroupName = 'vnet-ama-fn-swe-01-snet-pe-nsg-swedencentral'
param appServiceNetworkSecurityGroupName = 'vnet-ama-fn-swe-01-snet-appservice-outbound-nsg-swedencentral'
param containerAppsNetworkSecurityGroupName = 'vnet-ama-fn-swe-01-snet-container-apps-nsg-swedencentral'

param appServicePlanSkuName = 'P0v4'
param appServicePlanSkuTier = 'PremiumV4'
