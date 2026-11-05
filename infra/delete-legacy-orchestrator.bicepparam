using './delete-legacy-orchestrator.bicep'

param location = 'swedencentral'
param legacyContainerAppName = 'aca-ama-dealdesk-fn-swe-01'
param orchestratorPullIdentityName = 'id-ama-dealdesk-orchestrator-pull-fn-swe-01'
param deletionScriptName = 'delete-legacy-orchestrator-20261025'
