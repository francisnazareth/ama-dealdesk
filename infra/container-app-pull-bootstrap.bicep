targetScope = 'resourceGroup'

@description('Azure region for the Container App pull identities.')
param location string = resourceGroup().location

@description('Tags applied to the pull identities.')
param tags object

@description('Existing Azure Container Registry name.')
param containerRegistryName string

@description('Orchestrator ACR pull identity name.')
param orchestratorPullIdentityName string

@description('Submission intake ACR pull identity name.')
param submissionIntakePullIdentityName string

var acrPullRoleDefinitionId = '7f951dda-4ed3-4680-a7ca-43fe172d538d'

resource containerRegistry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = {
  name: containerRegistryName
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

output orchestratorPullPrincipalId string = orchestratorPullIdentity.properties.principalId
output submissionIntakePullPrincipalId string = submissionIntakePullIdentity.properties.principalId
