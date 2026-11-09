targetScope = 'resourceGroup'

param cosmosAccountName string
param cosmosDatabaseName string = 'atlas-dealdesk'
param cosmosReferenceContainerName string = 'treaty-reference-data'

resource cosmosAccount 'Microsoft.DocumentDB/databaseAccounts@2024-05-15' existing = {
  name: cosmosAccountName
}

resource database 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases@2024-05-15' = {
  parent: cosmosAccount
  name: cosmosDatabaseName
  properties: {
    resource: {
      id: cosmosDatabaseName
    }
  }
}

resource container 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-05-15' = {
  parent: database
  name: cosmosReferenceContainerName
  properties: {
    resource: {
      id: cosmosReferenceContainerName
      partitionKey: {
        paths: [
          '/partitionKey'
        ]
        kind: 'Hash'
        version: 2
      }
      indexingPolicy: {
        indexingMode: 'consistent'
        automatic: true
        includedPaths: [
          {
            path: '/docType/?'
          }
          {
            path: '/document/docType/?'
          }
          {
            path: '/document/partitionKey/?'
          }
          {
            path: '/document/treatyId/?'
          }
          {
            path: '/document/treatyLineageId/?'
          }
        ]
        excludedPaths: [
          {
            path: '/*'
          }
        ]
      }
    }
    options: {
      throughput: 400
    }
  }
}

output databaseName string = database.name
output containerName string = container.name
