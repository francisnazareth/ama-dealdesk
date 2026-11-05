targetScope = 'resourceGroup'

@description('Region used by the one-time Azure CLI deployment script.')
param location string = resourceGroup().location

@description('Legacy Container App to delete after its replacement is healthy.')
param legacyContainerAppName string

@description('Existing orchestrator ACR pull identity reused for the one-time migration.')
param orchestratorPullIdentityName string

@description('One-time deployment script resource name.')
param deletionScriptName string = 'delete-legacy-orchestrator'

var containerAppsContributorRoleDefinitionId = '358470bc-b998-42bd-ab17-a7e34c199c0f'

resource legacyContainerApp 'Microsoft.App/containerApps@2025-01-01' existing = {
  name: legacyContainerAppName
}

resource orchestratorPullIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' existing = {
  name: orchestratorPullIdentityName
}

resource legacyContainerAppDeleteAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(legacyContainerApp.id, orchestratorPullIdentity.id, containerAppsContributorRoleDefinitionId)
  scope: legacyContainerApp
  properties: {
    principalId: orchestratorPullIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      containerAppsContributorRoleDefinitionId
    )
  }
}

resource deleteLegacyContainerApp 'Microsoft.Resources/deploymentScripts@2023-08-01' = {
  name: deletionScriptName
  location: location
  kind: 'AzureCLI'
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${orchestratorPullIdentity.id}': {}
    }
  }
  properties: {
    azCliVersion: '2.76.0'
    cleanupPreference: 'OnSuccess'
    retentionInterval: 'P1D'
    timeout: 'PT10M'
    environmentVariables: [
      {
        name: 'LEGACY_CONTAINER_APP_ID'
        value: legacyContainerApp.id
      }
    ]
    scriptContent: '''
      set -u

      for attempt in $(seq 1 10); do
        if az resource delete --ids "$LEGACY_CONTAINER_APP_ID"; then
          az resource wait --deleted --ids "$LEGACY_CONTAINER_APP_ID" --interval 10 --timeout 300
          echo "Legacy Container App deleted."
          exit 0
        fi

        echo "Delete permission not ready (attempt ${attempt}/10); waiting 30 seconds."
        sleep 30
      done

      echo "Failed to delete the legacy Container App after waiting for RBAC propagation."
      exit 1
    '''
  }
  dependsOn: [
    legacyContainerAppDeleteAssignment
  ]
}

output deletedContainerAppId string = legacyContainerApp.id
output deploymentScriptName string = deleteLegacyContainerApp.name
