@description('Container Apps environment default domain.')
param privateDnsZoneName string

@description('Static IP address of the internal Container Apps environment.')
param environmentStaticIp string

@description('Resource ID of the virtual network linked to the private DNS zone.')
param virtualNetworkId string

resource privateDnsZone 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: privateDnsZoneName
  location: 'global'
}

resource virtualNetworkLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  parent: privateDnsZone
  name: 'container-apps-vnet-link'
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: virtualNetworkId
    }
  }
}

resource wildcardRecord 'Microsoft.Network/privateDnsZones/A@2024-06-01' = {
  parent: privateDnsZone
  name: '*'
  properties: {
    ttl: 60
    aRecords: [
      {
        ipv4Address: environmentStaticIp
      }
    ]
  }
}

output privateDnsZoneId string = privateDnsZone.id
