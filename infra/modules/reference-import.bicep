targetScope = 'resourceGroup'

param location string = resourceGroup().location
param jobName string = 'job-atlas-reference-import'
param imageTag string
param containerRegistryName string
param containerAppsEnvironmentName string
param cosmosAccountName string
param cosmosDatabaseName string = 'atlas-dealdesk'
param cosmosReferenceContainerName string = 'treaty-reference-data'
param githubDeploymentIdentityName string
param tags object = {}

var acrPullRoleDefinitionId = '7f951dda-4ed3-4680-a7ca-43fe172d538d'
var cosmosDataContributorRoleDefinitionId = '00000000-0000-0000-0000-000000000002'
var containerAppsJobsContributorRoleDefinitionId = '4e3d2b60-56ae-4dc6-a233-09c8e5a82e68'

resource containerRegistry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = {
  name: containerRegistryName
}

resource containerAppsEnvironment 'Microsoft.App/managedEnvironments@2025-01-01' existing = {
  name: containerAppsEnvironmentName
}

resource cosmosAccount 'Microsoft.DocumentDB/databaseAccounts@2024-05-15' existing = {
  name: cosmosAccountName
}

resource githubDeploymentIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' existing = {
  name: githubDeploymentIdentityName
}

resource referenceImportIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' = {
  name: '${jobName}-id'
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

resource referenceImportCosmosAssignment 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-05-15' = {
  parent: cosmosAccount
  name: guid(cosmosAccount.id, referenceImportIdentity.id, cosmosReferenceContainerName, cosmosDataContributorRoleDefinitionId)
  properties: {
    principalId: referenceImportIdentity.properties.principalId
    roleDefinitionId: '${cosmosAccount.id}/sqlRoleDefinitions/${cosmosDataContributorRoleDefinitionId}'
    scope: '${cosmosAccount.id}/dbs/${cosmosDatabaseName}/colls/${cosmosReferenceContainerName}'
  }
}

resource referenceImportJob 'Microsoft.App/jobs@2025-01-01' = {
  name: jobName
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
          image: '${containerRegistry.properties.loginServer}/reference-data:${imageTag}'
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

output jobId string = referenceImportJob.id
