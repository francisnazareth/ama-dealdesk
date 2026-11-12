targetScope = 'resourceGroup'

param location string
param containerRegistryName string
param githubDeploymentIdentityName string
param orchestratorPullIdentityName string
param submissionIntakePullIdentityName string
param githubRepository string = 'francisnazareth/ama-dealdesk'
param tags object = {
  application: 'atlas-dealdesk'
  environment: 'development'
  managedBy: 'bicep'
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

resource githubDeploymentIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' = {
  name: githubDeploymentIdentityName
  location: location
  tags: tags
}

resource githubMainFederation 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2024-11-30' = {
  parent: githubDeploymentIdentity
  name: 'github-main'
  properties: {
    issuer: 'https://token.actions.githubusercontent.com'
    subject: 'repo:${githubRepository}:ref:refs/heads/main'
    audiences: [
      'api://AzureADTokenExchange'
    ]
  }
}

module pullIdentities './container-app-pull-bootstrap.bicep' = {
  name: 'container-app-pull-identities'
  params: {
    location: location
    tags: tags
    containerRegistryName: containerRegistry.name
    orchestratorPullIdentityName: orchestratorPullIdentityName
    submissionIntakePullIdentityName: submissionIntakePullIdentityName
  }
}

output registryLoginServer string = containerRegistry.properties.loginServer
output deploymentClientId string = githubDeploymentIdentity.properties.clientId
output orchestratorPullPrincipalId string = pullIdentities.outputs.orchestratorPullPrincipalId
output submissionIntakePullPrincipalId string = pullIdentities.outputs.submissionIntakePullPrincipalId
