targetScope = 'resourceGroup'

@export()
type EmailIntakeSettings = {
  workflowName: string
  mailboxAddress: string
  senderFilter: string
  processedFolder: string
  office365ConnectionName: string
  office365ConnectionDisplayName: string
  @description('Create an unauthorised connector for a fresh environment. Reuse an existing authorised connection otherwise.')
  createOffice365Connection: bool
}

param location string
param tags object
param settings EmailIntakeSettings

@description('Atlas POST /api/intake/submissions endpoint. Do not pass the web-app root; it does not accept intake payloads.')
@minLength(1)
param intakeUri string

@description('The same server-only key configured on the Atlas web app.')
@secure()
@minLength(1)
param atlasIntakeKey string

@description('App Service system-assigned principal allowed to discover and run this workflow trigger.')
@minLength(1)
param webAppPrincipalId string

var office365ApiId = subscriptionResourceId('Microsoft.Web/locations/managedApis', location, 'office365')
var office365Binding = {
  id: office365ApiId
  connectionId: resourceId('Microsoft.Web/connections', settings.office365ConnectionName)
  connectionName: settings.office365ConnectionName
  connectionProperties: {}
}

resource office365Connection 'Microsoft.Web/connections@2016-06-01' = if (settings.createOffice365Connection) {
  name: settings.office365ConnectionName
  location: location
  tags: tags
  properties: {
    displayName: settings.office365ConnectionDisplayName
    api: {
      id: office365ApiId
    }
    // Office 365 exposes this OAuth set in ARM, but the Bicep schema omits it.
    #disable-next-line BCP089
    parameterValueSet: {
      name: 'oauthDelegated'
      values: {}
    }
  }
}

resource workflow 'Microsoft.Logic/workflows@2019-05-01' = {
  name: settings.workflowName
  location: location
  tags: tags
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    state: 'Enabled'
    definition: loadJsonContent('./broker-email-intake.workflow.json')
    parameters: {
      '$connections': {
        value: {
          office365: office365Binding
          'office365-1': office365Binding
        }
      }
      mailboxAddress: {
        value: settings.mailboxAddress
      }
      senderFilter: {
        value: settings.senderFilter
      }
      processedFolder: {
        value: settings.processedFolder
      }
      atlasIntakeUri: {
        value: intakeUri
      }
      atlasIntakeKey: {
        value: atlasIntakeKey
      }
    }
  }
  dependsOn: [
    office365Connection
  ]
}

resource triggerPollerRole 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(resourceGroup().id, 'atlas-intake-trigger-poller')
  properties: {
    roleName: 'Atlas Intake Trigger Poller (${resourceGroup().name})'
    description: 'Discover and run the broker-mailbox trigger, without changing the workflow or accessing connector credentials.'
    type: 'CustomRole'
    assignableScopes: [
      resourceGroup().id
    ]
    permissions: [
      {
        actions: [
          'Microsoft.Logic/workflows/triggers/read'
          'Microsoft.Logic/workflows/triggers/run/action'
        ]
        notActions: []
        dataActions: []
        notDataActions: []
      }
    ]
  }
}

// Custom role references are subscription-qualified even when defined at resource-group scope.
var triggerPollerRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', triggerPollerRole.name)

resource webAppTriggerPoller 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(workflow.id, webAppPrincipalId, triggerPollerRoleId)
  scope: workflow
  properties: {
    roleDefinitionId: triggerPollerRoleId
    principalId: webAppPrincipalId
    principalType: 'ServicePrincipal'
  }
}

output workflowId string = workflow.id
