using './container-app-pull-bootstrap.bicep'

param location = 'swedencentral'
param tags = {
  application: 'atlas-dealdesk'
  environment: 'development'
  managedBy: 'bicep'
}
param containerRegistryName = 'acrdealdeskswe'
param orchestratorPullIdentityName = 'id-ama-dealdesk-orchestrator-pull-fn-swe-01'
param submissionIntakePullIdentityName = 'id-ama-dealdesk-intake-pull-fn-swe-01'
