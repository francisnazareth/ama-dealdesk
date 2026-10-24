# Azure Deployment Plan

> **Status:** Validated

Generated: 2026-10-23

---

## 1. Project Overview

**Goal:** Create reproducible, secure Bicep infrastructure and a checked-in parameter file for the Atlas resources in `rg-ama-2027`, including managed identities, private networking, and least-privilege role assignments.

**Path:** Add Components / MODIFY existing Azure application

The template will target the existing resource group. Resources with the current names will be updated idempotently rather than duplicated.

---

## 2. Requirements

| Attribute | Value |
|-----------|-------|
| Classification | Development / internal prototype |
| Scale | Small |
| Budget | Balanced; preserve current SKUs where practical |
| Subscription | FNazaret-1-hybrid-1 (`58de9d50-47ba-4144-be0e-43aefbfd7a78`) — confirmed |
| Location | Sweden Central (`swedencentral`) — confirmed |
| Data residency | Sweden Central |
| Template posture | Secure baseline |
| Secrets | No keys, passwords, connection strings, or credentials in source control |

### Policy Constraints

The subscription has three Defender-managed policy assignments:

- ASC OpenSourceRelationalDatabasesProtection
- Defender for SQL Servers on Machines provisioning
- ASC DataProtection

No discovered assignment restricts these resource types, names, or Sweden Central.

---

## 3. Components Detected

| Component | Type | Technology | Path |
|-----------|------|------------|------|
| Atlas web | SPA / Node static server | React 18, Vite, Node.js 22 | `src/`, `server.mjs` |
| CI/CD | Build and deployment | GitHub Actions with Azure OIDC | `.github/workflows/` |
| Existing IaC | None | N/A | N/A |

### Existing Azure Resources

| Resource | Current name | Current state |
|----------|--------------|---------------|
| App Service plan | `ASP-rgama2027-9apc6` | Linux PremiumV4 `P0v4` |
| App Service | `ama-dealdesk-adafc151` | System identity, public ingress, no VNet integration |
| Document Intelligence | `ama-docintel-fn-swe-01` | `S0`, local auth disabled, public access enabled |
| Cosmos DB for NoSQL | `amadealdeskcosmosfn01` | Session consistency, periodic backup, local auth and public access disabled |
| Storage account | `stamadealdeskfn01` | StorageV2 Standard_LRS, shared keys and public access disabled |
| Foundry account | `ama-foundry-resource` | AIServices `S0`, system identity, public access enabled |
| Foundry project | `ama-foundry` | Default project, system identity |
| Log Analytics workspace | `law-ama-dealdesk-fn-01` | `PerGB2018`, 30-day retention |
| Application Insights | `appi-ama-dealdesk-swe-01` | Web component, 90-day retention; to be linked to Log Analytics |
| Virtual network | `vnet-ama-fn-swe-01` | `10.0.0.0/23` |
| Private endpoint subnet | `snet-pe` | `10.0.0.0/27` |
| App Service integration subnet | `snet-appservice-outbound` | `10.0.0.32/27`, currently not delegated |
| Private endpoint subnet NSG | `vnet-ama-fn-swe-01-snet-pe-nsg-swedencentral` | Empty custom rule set; currently not associated |
| App Service subnet NSG | `vnet-ama-fn-swe-01-snet-appservice-outbound-nsg-swedencentral` | Empty custom rule set; currently not associated |
| Existing user-assigned identity | `ama-dealdesk-ada-id-0bca` | Treated as external deployment identity; not modified |

---

## 4. Recipe Selection

**Selected:** Direct Bicep

**Rationale:**

- The user explicitly requested Bicep and a parameter file.
- The target resource group and resources already exist.
- Direct resource-group-scoped ARM deployment provides idempotent updates without introducing an additional AZD environment.
- The existing GitHub Actions application deployment remains unchanged.

### Planned Artifacts

- `infra/main.bicep`
- `infra/main.bicepparam`

---

## 5. Architecture

**Stack:** Azure App Service with private outbound access to managed data and AI services.

### Service Mapping

| Component | Azure Service | SKU / configuration |
|-----------|---------------|---------------------|
| Web application | App Service | Existing Linux `P0v4`, Node.js 22, HTTPS only, TLS 1.2+, HTTP/2, system identity |
| Document extraction | Azure AI Document Intelligence | Existing `S0`, local auth disabled |
| Operational document data | Azure Cosmos DB for NoSQL | Existing account, Session consistency, periodic backup, local auth disabled |
| Submission artifacts | Azure Blob Storage | Existing StorageV2 `Standard_LRS`, hot tier, shared key disabled |
| AI project | Microsoft Foundry | Existing AIServices `S0` account and `ama-foundry` project, local auth disabled |
| Centralized logs | Log Analytics | Existing `PerGB2018` workspace, 30-day retention |
| Application telemetry | Application Insights | Existing web component linked to Log Analytics |
| Network | Virtual Network | Existing `/23`, delegated App Service integration subnet, private endpoint subnet |

### Secure Network Flow

1. Keep App Service public ingress enabled so users can reach the web application.
2. Integrate App Service outbound traffic with `snet-appservice-outbound`.
3. Delegate that subnet to `Microsoft.Web/serverFarms`.
4. Associate each subnet with its existing network security group.
5. Create private endpoints in `snet-pe` for:
   - Storage Blob
   - Cosmos DB SQL
   - Document Intelligence
   - Foundry account
6. Create and link the required private DNS zones to the VNet.
7. Disable public network access on Storage, Cosmos DB, Document Intelligence, and Foundry after their private endpoints are declared.
8. Send App Service resource logs and metrics to Log Analytics and archive them to the Storage account, with a Storage lifecycle policy deleting diagnostic blobs after 365 days.

### Role Assignments

Assign the App Service system-managed identity:

| Target | Role |
|--------|------|
| Storage account | Storage Blob Data Contributor |
| Cosmos DB account | Cosmos DB Built-in Data Contributor (data-plane assignment) |
| Document Intelligence account | Cognitive Services User |
| Foundry account | Foundry User |

Role assignment names will be deterministic GUIDs derived from principal, target, and role. No subscription- or resource-group-wide application roles will be created.

### Explicit Exclusions

- No deployment execution in this task.
- No application code integration with Cosmos DB, Storage, Document Intelligence, or Foundry.
- No model deployments, Foundry connections, Cosmos databases/containers, or blob containers are invented because none currently exist.
- No modification of the existing GitHub/Azure deployment identity or its federation.
- No service keys or connection strings.

---

## 6. Provisioning Limit Checklist

The template declares the existing resources using their current names. Therefore core services have zero net-new instances. Private networking resources are net-new.

| Resource Type | Declared in Template | Net New | Total After Deployment | Limit/Quota | Notes |
|---------------|----------------------|---------|------------------------|-------------|-------|
| Microsoft.Web/serverFarms | 1 | 0 | 1 in resource group | 11 regional quota units available | Azure Quota CLI, Microsoft.Web |
| Microsoft.Web/sites | 1 | 0 | 1 in resource group | Covered by current App Service quota | Existing successful resource; idempotent update |
| Microsoft.CognitiveServices/accounts | 2 | 0 | 2 in resource group | No provider quota records returned | Existing successful resources; no account-count increase |
| Microsoft.CognitiveServices/accounts/projects | 1 | 0 | 1 | Child resource; no separate quota surfaced | Existing successful project |
| Microsoft.DocumentDB/databaseAccounts | 1 | 0 | 1 in resource group | 50 accounts per subscription by default | Quota API unsupported; official Cosmos DB service limit |
| Microsoft.Storage/storageAccounts | 1 | 0 | 2 in Sweden Central subscription-wide | 250 | Azure Quota CLI: usage 2, available 248 |
| Microsoft.Network/virtualNetworks | 1 | 0 | 1 in Sweden Central | 1,000 | Azure Quota CLI: usage 1, available 999 |
| Microsoft.Network/privateEndpoints | 4 | 4 | 4 in Sweden Central | 65,536 | Azure Quota CLI: usage 0, available 65,536 |
| Microsoft.Network/privateDnsZones | 5 | 5 | 5 subscription-wide | 1,000 | Official Azure Private DNS service limit |
| Microsoft.Authorization/roleAssignments | 3 ARM + 1 Cosmos data-plane | 4 | 4 application assignments | 4,000 Azure role assignments per subscription; Cosmos data-plane limit not approached | Deterministic, narrow scopes |

**Status:** ✅ All planned resources are within available limits.

---

## 7. Validation Proof

**Latest validation:** 2026-10-24T18:24:00+03:00

| Check | Command | Result |
|-------|---------|--------|
| Bicep format | `az bicep format --file .\infra\main.bicep` and parameter equivalent | Pass |
| Bicep lint | `az bicep lint --file .\infra\main.bicep` | Pass with no diagnostics |
| Bicep compile | `az bicep build` and `az bicep build-params` | Pass |
| ARM validation | Azure validation workflow `validate-deployment.ps1` against `rg-ama-2027` | Pass |
| What-if | Azure validation workflow `validate-deployment.ps1` | Pass |
| Resource deletion check | Structured what-if query for `changeType == 'Delete'` | Pass; returned `[]` |
| Application build | `npm run build` | Pass |
| Orchestrator tests | `uv run --frozen python -m unittest discover -s tests -v` | Pass; 6 tests |
| Static RBAC review | Review of all ARM and Cosmos data-plane assignments | Pass |
| Policy assignment review | `az policy assignment list` at subscription scope | Pass; 3 Defender-managed assignments and no blocking policy |

The current Container Apps and Foundry update passed the core validation script with
`OVERALL: PASS`. The script's text summary counted property-level deletion markers, so a
structured resource-level what-if was also run. It reported `Create: 4`, `Deploy: 40`,
`Ignore: 8`, and no resource-level deletions.

Validation confirms that the template can create the Container Apps subnet, pull identity,
registry role assignment, and orchestrator Container App while managing the existing Foundry
account, project, model deployment, registry, and supporting services. Azure validation cannot
apply the approved destructive prerequisite: the current empty
`cae-ama-dealdesk-fn-swe-01` environment must be deleted immediately before deployment so it
can be recreated with VNet injection.

Validation was rerun after adding Application Insights instrumentation. The existing
Application Insights connection string is injected as a Container Apps secret, the
telemetry-enabled image exists in ACR, ARM validation passed, and structured what-if again
reported no resource-level deletions.

Validation was rerun after adding the existing Log Analytics workspace and Application
Insights component. ARM validation accepted the workspace linkage and dual App Service
diagnostic destinations, and the structured what-if again returned no resource deletions.

The initial deployment attempt created or updated 38 resources but Azure rejected the new
diagnostic setting because retention policies are no longer supported directly on new
diagnostic settings. Retention was moved to a Storage lifecycle management policy, which is
the supported mechanism for the diagnostic archive. The corrected template passed Bicep
linting, ARM validation, application build, and a structured what-if with no resource
deletions before deployment resumed.

The Azure Policy MCP endpoint was unavailable. Azure CLI policy queries were used instead.
The management-group Azure Security Baseline currently reports existing findings for missing
private endpoints, network restrictions, subnet NSG associations, and App Service resource
logs. This template addresses those findings with four private endpoints, disabled public
network access, both existing NSGs associated to their intended subnets, and 365-day App
Service diagnostics stored in the secured Storage account. ARM validation and what-if accepted
the planned configuration; policy compliance state is expected to refresh only after a future
deployment.

---

## 8. Execution Checklist

### Phase 1: Planning

- [x] Analyze workspace
- [x] Gather requirements
- [x] Confirm subscription and location with user
- [x] Inventory current Azure resources
- [x] Inspect current network and identity posture
- [x] Check subscription policies
- [x] Prepare resource inventory
- [x] Fetch quotas and validate capacity
- [x] Scan codebase
- [x] Select direct Bicep recipe
- [x] Plan architecture
- [x] User approved this plan

### Phase 2: Execution

- [x] Load Bicep and service-specific references
- [x] Verify current resource API versions and private DNS requirements
- [x] Generate `infra/main.bicep`
- [x] Generate `infra/main.bicepparam`
- [x] Apply Bicep lint and security best practices
- [x] Compile Bicep
- [x] Run read-only ARM deployment validation if permissions permit
- [x] Update status to `Ready for Validation`
- [x] Hand off to `azure-validate`
- [x] All validation checks pass
  - [x] Core validation (Azure CLI, authentication, Bicep build, ARM validation, and what-if)
  - [x] Bicep linting
  - [x] Azure Policy validation

### Role Assignment Verification

- **Status:** Verified
- **Identities checked:** App Service system-assigned managed identity, orchestrator
  system-assigned managed identity, and orchestrator registry-pull user-assigned identity
- **Roles confirmed:**
  - Storage Blob Data Contributor on the Storage account
  - Cosmos DB Built-in Data Contributor at the Cosmos DB account data-plane scope
  - Cognitive Services User on the Document Intelligence account
  - Foundry User on the Foundry account
  - Foundry User for the orchestrator system identity on the Foundry account
  - AcrPull for the orchestrator pull identity on `acrdealdeskswe`
- **Scope:** Every assignment targets its individual service resource; no application role is assigned at resource-group or subscription scope.
- **Other identities:** Foundry account and project identities have no declared cross-service operations or connections, so no additional role is required.
- **Local development:** No local Azure data-service integration is included in this task, so no developer identity assignment is created.

---

## 9. Deployment Command (Future Validation/Deployment Phase)

The generated template will be suitable for:

```powershell
az deployment group create `
  --resource-group rg-ama-2027 `
  --parameters infra\main.bicepparam
```

This command will not be run during preparation.

---

## 10. Approval

Approved by user.

---

## 11. Deployment Verification

**Deployment:** `ama-dealdesk-infra-20261024`  
**Result:** Succeeded  
**Completed:** 2026-10-24T11:06:13.987079+00:00

### Runtime and Network

- App Service endpoint returned HTTP 200.
- App Service public ingress remains enabled with HTTPS-only access.
- App Service outbound integration targets `snet-appservice-outbound`.
- Storage, Cosmos DB, Document Intelligence, and Foundry public network access is disabled.
- All four private endpoints are provisioned and approved.
- Application Insights is linked to `law-ama-dealdesk-fn-01`.
- App Service diagnostics target both Log Analytics and the Storage account.
- Storage lifecycle policy `retain-diagnostic-data-365-days` is enabled.

### Live Role Verification

- App Service identity `8fcd42a6-9f7b-47a6-a793-366f460789c2`
  - Storage Blob Data Contributor on `stamadealdeskfn01` — verified
  - Cosmos DB Built-in Data Contributor on `amadealdeskcosmosfn01` — verified
  - Cognitive Services User on `ama-docintel-fn-swe-01` — verified
  - Foundry User on `ama-foundry-resource` — verified

### Deployment Recovery

The first deployment attempt succeeded for 38 operations and failed only while creating the
App Service diagnostic setting because Azure no longer supports inline retention on new
diagnostic settings. Retention was moved to a Storage lifecycle policy, the template was fully
revalidated, and the same deployment was resumed successfully.

---

## 12. Container Registry Update

**Goal:** Add the existing Azure Container Registry to the same Bicep template without
renaming or duplicating it.

**Planned posture:**

- Preserve the registry's exact existing name, location, and SKU.
- Keep public network access enabled for GitHub-hosted Actions runners.
- Keep the registry admin account disabled.
- Do not create a private endpoint for the registry.
- Do not deploy or modify a Container App in this update.

**Status:** Generated and ready for validation.

**Inventory result:**

- Name: `acrdealdeskswe`
- Location: Sweden Central
- SKU: Standard
- Public network access: Enabled
- Admin account: Disabled
- Anonymous pull: Disabled
- Private endpoint: Not planned

**Implementation:**

- Use Azure Verified Module `avm/res/container-registry/registry:0.13.1`.
- Disable AVM usage telemetry to avoid introducing an unrelated telemetry deployment.
- Preserve legacy registry permissions mode and the current Microsoft Entra ARM-token policy.
- Output only the registry resource ID and login server; no credentials are emitted.

**Approval:** Approved by user on 2026-10-24.

**Validation proof:**

- AVM module restored successfully.
- Bicep formatting and linting passed.
- Bicep template and parameter compilation passed.
- ARM resource-group validation passed.
- What-if completed successfully.
- Structured resource-level what-if returned no resource deletions.
- Existing application production build passed.
- No ACR role assignment was added because the GitHub Actions deployment identity
  has not yet been identified in this update.
- Infrastructure was not deployed.

---

## 13. Container Apps Orchestrator Update

**Goal:** Add the existing Container Apps managed environment and the treaty orchestrator
Container App to the same Bicep deployment, then grant the Container App's system-assigned
managed identity least-privilege pull access to the existing registry.

**Inventory result (2026-10-24):**

- Managed environment: `cae-ama-dealdesk-fn-swe-01`
- Location: Sweden Central
- Workload profile: Consumption
- Zone redundancy: Disabled
- Log destination: Existing Log Analytics workspace
- VNet configuration: None
- Environment public static IP: Present
- Container App in `rg-ama-2027`: Not found
- Container App elsewhere in the subscription for this workload: Not found
- ACR role assignments on `acrdealdeskswe`: None
- Published image: `acrdealdeskswe.azurecr.io/treaty-orchestrator:20261024-1820`
- Published image digest:
  `sha256:ebf4d777257d4a0f88037409c16367109e1ac22b059d59447a9e705dc4b79a49`

**Planned implementation:**

- Preserve the exact existing managed-environment name and Consumption configuration.
- Link the environment to `law-ama-dealdesk-fn-01`.
- Create one Container App with a system-assigned managed identity.
- Configure the existing ACR as the image registry using that managed identity.
- Assign `AcrPull` to the Container App identity at registry scope.
- Deploy immutable orchestrator image tag `20261024-1820` rather than relying on `latest`.
- Set target port `8088`, HTTPS-only ingress, single revision mode, and conservative
  development CPU, memory, and scaling values.
- Pass the non-secret Foundry project endpoint and model deployment name as environment
  variables.
- Emit the Container App FQDN and principal ID as deployment outputs.
- Do not create registry credentials, enable the registry admin account, or widen ACR scope.

**Open decisions:**

- Container Apps environment replacement strategy. The existing environment cannot reach the
  VNet-private Foundry endpoint, and VNet injection cannot be added after environment creation.

**Approved application settings:**

- Container App name: `aca-ama-dealdesk-fn-swe-01`
- Initial ingress selection: External HTTPS
- Foundry model deployment: `gpt-6.1-sol` (verified provisioned successfully)

**Blocking network finding:**

- `ama-foundry-resource` has public network access disabled and is reachable through its
  private endpoint in `vnet-ama-fn-swe-01`.
- `cae-ama-dealdesk-fn-swe-01` has no VNet configuration.
- Azure does not support adding VNet injection to an existing Container Apps environment.
- Deploying the orchestrator into the current environment would therefore produce a running
  container that cannot invoke its configured Foundry model.
- A VNet-integrated replacement environment requires a dedicated Container Apps subnet. The
  next available planned range is `10.0.0.64/27`.
- Once the environment is VNet-integrated, the Container App can use internal ingress and
  remain reachable from the VNet-integrated App Service without exposing the agent endpoint
  publicly.

**Approved replacement strategy:**

- Delete and recreate `cae-ama-dealdesk-fn-swe-01` with VNet injection.
- Add dedicated subnet `snet-container-apps` using `10.0.0.64/27`.
- Use internal Container App ingress on port `8088`.
- The existing environment is empty, so its deletion does not remove a Container App.
- Environment deletion remains a separate destructive deployment prerequisite and must not
  occur during infrastructure preparation or validation.

**Foundry resources included in Bicep:**

- Foundry account: `ama-foundry-resource`
- Foundry project: `ama-foundry`
- Model deployment name/model: `gpt-6.1-sol`
- Model version: `2026-09-29`
- SKU: `GlobalStandard`
- Capacity: `125`
- RAI policy: `Microsoft.DefaultV2`
- Version upgrade: `OnceNewDefaultVersionAvailable`

**Identity design:**

- Keep a system-assigned identity on the Container App for runtime Foundry access.
- Assign that identity `Foundry User` at the Foundry account scope.
- Create a dedicated user-assigned identity for registry pulls, assign it `AcrPull` at the
  registry scope before Container App creation, and reference it in the registry
  configuration. This removes the first-deployment circular dependency that occurs when a
  new Container App must pull a private image before its system identity can receive
  `AcrPull`.

**Approval:** Revised topology approved by user on 2026-10-24.

**Generation result:**

- Added the existing Foundry account and project as managed Bicep resources.
- Added the existing `gpt-6.1-sol` model deployment with its live version, SKU, capacity,
  RAI policy, and upgrade behavior.
- Added the Container Apps infrastructure subnet and NSG.
- Added the VNet-integrated Container Apps environment with Log Analytics integration.
- Added the internal-ingress orchestrator Container App using immutable image tag
  `20261024-1820`.
- Added a dedicated registry-pull identity and registry-scoped `AcrPull`.
- Added system-assigned runtime identity and Foundry-scoped `Foundry User`.
- Bicep and parameter compilation completed successfully.

**Deployment prerequisite:** Delete the current empty
`cae-ama-dealdesk-fn-swe-01` environment immediately before deployment because Azure cannot
apply VNet injection to an existing managed environment. This is an explicitly approved
destructive replacement, but no deletion is performed during preparation or validation.

**Application Insights update:**

- The Container Apps environment sends platform and console logs to the existing
  `law-ama-dealdesk-fn-01` workspace.
- The Container App receives the existing
  `appi-ama-dealdesk-swe-01` connection string through a Container Apps secret.
- The Python service initializes Azure Monitor OpenTelemetry only when that connection string
  is present.
- Telemetry-enabled image `acrdealdeskswe.azurecr.io/treaty-orchestrator:20261024-1820`
  was built and pushed successfully.
- Six orchestrator unit tests pass.

**Status:** Validated.
