# Azure Deployment Plan

> **Status:** Validated

## Investigating empty broker grounding - 2026-12-03

- Charlotte has 27 broker emails for the same renewal, but the prior release
  did not distinguish an empty Work IQ search from locally rejected sources.
- Fix a confirmed loss of sparse combined-search hits when narrower searches
  return nothing. Add count-only retrieval/exclusion metadata on the existing
  endpoint, never raw content or another diagnostic endpoint.
- Treat all-rejected sources as unavailable; do not cache a false empty success.
  Version the grounding basis to invalidate those prior summaries without
  changing the submission/tenant/user cache key or deleting data.
- Clarify empty UI text when email metadata exists. Preserve content protection,
  source attribution, 8-second tool limits and all existing Azure configuration.
- Validation: focused backend/UI/privacy regressions, clean typecheck, lint,
  production build, then existing exact-SHA GitHub CI/deployment and Charlotte
  read-only verification. Infrastructure and RBAC are unchanged.
- Validation proof: 66 focused tests passed; `npx tsc -b --force`,
  `npm run lint`, `npm run build` and `git diff --check` passed.
  Existing static role verification and the approved Caldova target remain
  unchanged; deploy only through the existing GitHub Actions pipeline.
- Live evidence after `9e79037`: Work IQ returned 19 allowed email results and
  Atlas rejected all 19 solely at the broker-participant metadata check.
- User clarified this is a demo and requested less-strict filtering. Trust the
  broker/cedent/treaty-scoped email retrieval instead of requiring duplicate
  participant metadata or adding per-message fetches. Keep content protection,
  internal source labels, read-only tools and no raw-content logging unchanged.
- Demo correction validation: 67 focused backend/UI/Graph tests passed.
  Clean forced TypeScript build, repository lint, production build and
  whitespace validation passed. No infrastructure, permissions or app settings
  changed; the same approved GitHub Actions target is reused.

## Broker relationship panel - 2026-12-03

- The first-stage live gate succeeded as Charlotte at
  2026-12-03T10:27:25.365Z: delegated redemption and tools/list returned 200,
  including fetch and retrieve. Requested scopes were
  `api://workiq.svc.cloud.microsoft/WorkIQAgent.Ask` and `offline_access`;
  MSAL additionally transmitted the approved `openid` and `profile`.
- Deploy the final read-only broker-context API and independently loading panel
  through the existing GitHub Actions pipeline to the same approved Caldova
  App Service. Remove the temporary administrator diagnostic in this release.
- Preserve existing Graph sign-in/draft behavior, tenant, consent, billing,
  secret setting and Logic App flow. No infrastructure or RBAC changes.
- Cache only summary bullets/source metadata per submission, tenant and user,
  with source-basis invalidation and cached fallback on failure.

### All validation checks pass (Broker relationship)

- [x] Focused Work IQ/auth/protocol/summary/cache/UI tests and existing Graph,
  submission and workflow regressions.
- [x] Repository lint, clean TypeScript compilation, production build and
  whitespace validation.
- [x] Static role verification for existing managed-identity model/storage
  access and existing GitHub OIDC deployment roles; no role grants required.
- [ ] GitHub CI/release at exact SHA, then signed-in Charlotte API/UI checks,
  diagnostic removal and read-only Graph capability verification.
- Infrastructure provisioning, Docker builds and policy what-if are not part
  of this application-code-only release; existing Actions selects components.

### 7. Validation Proof (Broker relationship)

- 2026-12-03: Initial focused suite: 68 passed, 1 live test skipped.
- Clean forced TypeScript build and repository lint passed. Initial whitespace
  validation found one trailing blank line in the adjusted protocol test;
  corrected before the final checks.
- Final selected suites: 115 passed, 1 live test skipped. The new successful
  pipeline privacy test initially had an invalid mock for the initialized
  notification; corrected the mock and reran all 18 broker-context tests.
- `npx tsc -b --force`, `npm run lint`, `npm run build` and
  `git diff --check`: passed. The focused changed-test lint also passed.
- Static RBAC verified in `infra/main.bicep`: existing App Service Foundry User,
  Cosmos data contributor and Blob data contributor grants are reused. Existing
  site-scoped Website Contributor authorizes GitHub deployment/settings updates.
  No new Azure permissions or resources are required.
- Local live role-list verification remains unavailable because the CLI session
  expired. GitHub OIDC release and signed-in endpoint checks verify actual access
  without altering the local Azure account or broadening permissions.
- Live Easy Auth inspection confirmed the trusted tenant claim and delegated
  refresh-token presence without exposing token values.
- Existing secret remains in its App Service setting by explicit request.
- Release `047a4c5` passed CI (1,193 tests, one opt-in live test skipped) and
  deployment. The temporary diagnostic returns 404.
- Live verification identified an active Charlotte Easy Auth session with an
  expired metadata ID token. Removed the inappropriate metadata-expiry gate:
  the trusted active session identifies the user and Entra still validates the
  refresh-token grant. Identity/tenant/client matching and Graph headers remain
  unchanged. Added a focused regression.
- After normal Easy Auth session refresh, Work IQ redemption succeeded but an
  MCP request exceeded the required 8-second limit. Preserve that limit and
  expose only the safe failure stage/code to distinguish tool timeouts.
- Correction validation: 73 focused auth/protocol/summary/cache/UI/Graph tests,
  clean forced TypeScript build, repository lint, production build and
  whitespace checks passed. Static roles/approved deployment target are
  unchanged. Existing broker-query preparation returned 200 with
  `graph.available=true`; no Outlook draft, email or Teams message was created.

## Work IQ diagnostic gate - 2026-12-03

- User approved only a first-stage, administrator-only token-redemption and
  MCP tool-discovery diagnostic before implementing the broker-context panel.
- Existing target: Caldova subscription
  `ce7a58d1-520e-4caa-9d50-a91a2b6d9066`, resource group `rg-ama-2027`,
  App Service `atlas-workbench-ce7a58d1`. Application deployment uses the
  existing GitHub Actions pipeline, not direct code deployment.
- Preserve tenant, registration, consent, Easy Auth login parameters, existing
  secret setting and Graph behavior. Add only WORKIQ_ENDPOINT and WORKIQ_SCOPE.
- Authorization uses the trusted human identity plus the existing explicit
  demo-administrator allowlist, not the general Underwriter role.
- Explicit delegated scopes are WorkIQAgent.Ask and offline_access; the user
  approved MSAL's additional standard openid and profile wire scopes.
- No infrastructure provisioning, new Azure resources, role grants, Logic App
  edits, correspondence retrieval, messages, model requests or content cache.
- Remove the temporary endpoint before a final feature deployment. If the
  deployed Charlotte check fails, stop and report the safe exact error.

### All validation checks pass (Work IQ diagnostic)

- [x] Focused token/protocol/authorization tests and existing Graph regressions.
- [x] Repository lint, clean TypeScript compilation, production build and
  workflow syntax validation.
- [x] Static role verification: no infrastructure or RBAC changes; Work IQ
  uses existing delegated user consent, not application-only permissions.

Post-deployment gate: existing Actions CI/release checks must succeed at the
exact source SHA, followed by the signed-in Charlotte diagnostic.

### 7. Validation Proof (Work IQ diagnostic)

- 2026-12-03: `npx vitest run server/workiq.test.mjs server/broker-query.test.mjs
  server/broker-query.integration.test.mjs server/bind-api.test.ts
  src/submission/brokerQueryService.test.ts`: 47 passed.
- Added a real-MSAL, fake-network assertion of the actual refresh grant and wire
  scopes. Corrected its test expectation for MSAL's correlation query parameter.
  Final `npx vitest run server/workiq.test.mjs
  scripts/deployment-auth.test.mjs`: 22 passed (12 diagnostic, 10 deployment auth).
- `npx tsc -b --force`, `npm run build`, `npm run lint`, JS syntax checks,
  workflow YAML parsing and `git diff --check`: passed.
- Static RBAC: existing website-scoped Website Contributor assignment in
  `infra/main.bicep` covers the deployment identity. No IaC, Azure resources,
  roles or policy changes; infrastructure provisioning/preflight is out of scope.
- Local live role-list verification was unavailable after the local CLI session
  expired. The existing GitHub OIDC identity and release smoke gates will verify
  actual app-setting/deployment access; no user permissions were broadened.
- Known gap: existing secret setting is intentionally unchanged and not migrated
  to Key Vault. No secret values were read or committed.

## Change-aware workflow split - 2026-11-16

- User requested splitting validation/build from deployment to shorten routine
  Workbench changes. No infrastructure or authentication changes are included.
- CI validates affected components in parallel and publishes a tested web archive
  and immutable images. Frontend-only edits skip Python and container builds.
- Deployment consumes artifacts from a successful, same-repository main CI run
  at its exact commit, without reinstalling application dependencies or rebuilding.
- Compare against the last successful release state, not just the preceding
  commit, so failed releases and cancelled CI runs cannot hide undeployed changes.
  Missing baseline state causes an explicit full validation/build.
- Retain private reference initialization and authenticated smoke checks for
  releases; reuse unchanged image tags. Skip stale commits and serialize releases.
- Validate change classification, failed-release catch-up, workflow syntax,
  artifact provenance and deployment gates before publishing through Actions.
- Validation: 40 focused tests passed; changed-file lint, YAML parsing,
  actionlint expression/schema checks and `git diff --check` passed.
- Fast-path simulation for a Drive component edit: web=true, frontend-only=true,
  no Python jobs, zero image builds, existing reference image reused.
- The previous release exposed an execution-override defect: image-only
  `az containerapp job start` discarded the job's environment, causing
  `COSMOS_ENDPOINT must be a non-empty string`. The runner now preserves the
  complete configured execution template and overrides only its image. A focused
  regression checks identity/Cosmos variables, resources and temporary-file cleanup.
- The first split CI run hit the repository's existing GitHub artifact-storage
  quota. Tested archives and CI plans now use small scratch-image wrappers in the
  existing private ACR, with commit-SHA tags; successful release state is promoted
  to `release-state:main`. No old artifacts were deleted, public releases created,
  Azure resources provisioned or registry permissions broadened. Docker's optional
  build-record artifact uploads are disabled. The corrected full-template import
  execution `job-atlas-reference-import-pjl809x` succeeded.
- The first full split run confirmed all three service builds pass. Its web test
  job exposed the existing React/voice fixture generator's dependency on the
  intake Python environment. Restore those frozen dependencies with uv caching
  in the web job; do not skip integration tests or run Python service suites there.
- Full split CI run `43845475428`: all jobs passed (about 4m 11s).
  Release `43846137471` imported/verified reference data and deployed the web app
  and both workers successfully, but its final check exposed that the runner's
  core `webapp auth show` uses AuthV1 while the local extension uses AuthV2.
  The helper now reads/writes AuthV2 directly through ARM, preserving the full
  policy and avoiding an extension-install dependency. Regression tests cover the
  actual ARM response, caller preservation and temporary-configuration cleanup.
- Final source commit `b265148`:
  CI `43847413317` passed in about 3m 35s; deployment `43847964016` passed in
  about 3m 31s. All Node and Python validation, cached images, private web-package
  publication and artifact-only deployment succeeded. The job logged reference
  import/read-back success and authenticated checks passed for `/api/health`,
  `/api/contracts/versions`, `/api/health/data` and `/drive`.
- The successful release promoted its private baseline. This documentation-only
  proof update also exercises baseline restoration and the no-application-change
  path, without rebuilding or redeploying the app or workers.

## Pipeline repair - 2026-11-16

- User approved provisioning the missing reference importer and authenticating
  smoke checks for the existing Caldova, Sweden Central environment.
- Recipe: direct Bicep for the isolated reference-import module; application
  code/workflow publication and releases remain through GitHub Actions.
- Provision only the import job, its dedicated identity, ACR pull, container-scoped
  Cosmos grant and job-scoped GitHub grant. Do not redeploy models, workers,
  application sizing, networking or the manually authorized mailbox workflow.
- Preserve Easy Auth, browser and Logic App callers. Add only the GitHub
  deployment client ID to the existing allowed-applications list and acquire a
  short-lived audience token for health/contracts/data/Drive checks.

### All validation checks pass (pipeline repair)

- [x] Bicep compilation and scoped ARM preflight.
- [x] Focused importer, authentication, smoke and infrastructure regressions.
- [x] Build verification, YAML parsing and changed-file lint.
- [x] Static scoped-role verification and live target confirmation.

### 7. Validation Proof (pipeline repair)

- Target CLI context confirmed: Caldova tenant, subscription
  `ce7a58d1-520e-4caa-9d50-a91a2b6d9066`, existing `rg-ama-2027`.
- Initial compile and 17 focused authentication/import/smoke tests passed.
- Live AuthV2 CLI wraps settings in `properties`; normalize both CLI response
  formats and fail explicitly on incomplete settings.
- Final `az bicep build --file infra/main.bicep`: passed; only the pre-existing
  hardcoded ARM endpoint warning remains.
- `az deployment group validate` for the isolated import module: Succeeded,
  error null. Only five writable job/identity/role resources are declared.
- Focused infrastructure, job, authentication and smoke tests: 27 passed.
- `DEMO_MODE=true npm run build`, changed-file ESLint and workflow YAML parsing:
  passed. The smoke gate invokes the authenticated helper.
- Static RBAC: dedicated identity has AcrPull only at the registry and Cosmos
  Data Contributor only at the reference container. GitHub has job-scoped
  Container Apps Jobs Contributor; no broader application role was introduced.
- Live Easy Auth read-back: enabled and required remain true; browser and Logic
  App client IDs preserved, GitHub client ID added. No secrets were printed.

### Scoped provisioning proof (pipeline repair)

- Deployment `atlas-reference-import-20261116`: Succeeded, error null.
- Job `job-atlas-reference-import`: Succeeded, using the existing commit-SHA
  importer image and a dedicated user-assigned identity.
- Live RBAC read-back confirmed registry-scoped AcrPull, reference-container
  Cosmos Data Contributor and job-scoped Container Apps Jobs Contributor for
  GitHub. Application code and the mailbox workflow were not redeployed.
- The corrected GitHub Actions release will verify the actual importer execution
  and authenticated endpoint checks before this repair is considered complete.

## Automatic reference initialization - 2026-11-16

- Scope: automate fresh-environment Cosmos reference import through the existing
  main Bicep and GitHub Actions release path; no live deployment in this change.
- Provision a manual, bounded Container Apps job in the existing private
  environment, with a dedicated identity restricted to ACR pulls and the Cosmos
  reference container. GitHub receives job-scoped execution permissions.
- Build a commit-SHA importer image, execute the existing create-only importer
  with read-back verification, and wait for successful completion before
  deploying application code or updating workers. Failures stop the release.
- Preserve `npm start`, private networking, original models and application sizing.
  Initialization does not run on normal web restarts or overwrite changed sources.
- Validation: Bicep compilation, workflow YAML parsing, focused lint, and 34
  infrastructure/job/importer tests passed. Offline validation found all 63
  reference inputs compatible. Docker Desktop's Linux engine is unavailable
  locally, so the actual image build remains enforced by GitHub Actions.
- No live infrastructure or application deployment was performed. Apply the
  updated main Bicep once before the next release to create the job and roles.

## All-Sweden Caldova rebuild - 2026-11-16

This section supersedes every earlier tenant and deployment target below.

- User-directed scope: switch back to Caldova, delete only its `rg-ama-2027`,
  recreate that group in `swedencentral` and deploy all regional resources there.
- Target tenant `33b4c8cd-cf87-4722-91c2-a7c23b67b41d`, subscription
  `ce7a58d1-520e-4caa-9d50-a91a2b6d9066`. Confirm both before deletion.
- Leave MCAPS and unrelated resource groups untouched.
- Reuse existing bootstrap and main Bicep, original models/versions/capacities,
  DataZoneStandard SKUs and the single-instance P0v4 plan.
- Build the two required bootstrap worker images and provision infrastructure.
  Update GitHub repository Azure variables and workflow targets to Caldova.
- Application package deployment remains through GitHub Actions. No reference
  import, model substitution, resizing or unrelated application changes.
- CLI confirmed Caldova tenant/subscription. The exact group was already absent
  when deletion ran (`ResourceGroupNotFound`); recreation in Sweden Central
  succeeded. No MCAPS resource was modified.
- Bootstrap `atlas-caldova-sweden-bootstrap-20261116`: Succeeded.
  New GitHub deployment client ID: `41b0591d-ef55-48aa-b9cb-ab0076839fcd`.
- Required worker image builds `dt1` (intake) and `dt2` (orchestrator):
  Succeeded, both tagged `caldova-sweden-d6dbd0e882c3` from tracked source.
  One orchestrator build request was retried after the newly created registry
  briefly returned `ParentResourceNotFound`. Temporary build files were removed.
- Main `atlas-caldova-sweden-main-20261116`: Succeeded, error null.
  No separate quota, validation or what-if loops ran.
- Final live inventory: 34 Sweden Central resources and 15 globally scoped
  resources such as private DNS; no regional resources elsewhere.
- GitHub repository Azure tenant/subscription/client variables were restored to
  Caldova and read back successfully. Workflow target changes are local and
  still need publishing before the next GitHub Actions release.
- No application package release or reference-data import was performed.
  The recreated Office 365 connection needs the user's manual authorization.

## All-Sweden MCAPS rebuild - 2026-11-16

This section supersedes every earlier regional split and deployment target below.

- Exact user instruction: delete the current group, create `rg-ama-2027` in
  Sweden Central, and provision every resource there without repeated validation
  loops. The user explicitly authorizes this destructive rebuild.
- Confirmed active MCAPS tenant `ea466781-99de-4580-8740-4a1ee1893743`,
  subscription `58de9d50-47ba-4144-be0e-43aefbfd7a78`.
- The exact current group `rg-atlas-dealdesk-ama-2027` is being deleted.
  The target `rg-ama-2027` did not appear in the fresh group listing.
  No other group is in the deletion scope. The additional confirmation prompt
  returned user unavailable; proceed under the explicit destructive instruction.
- Create `rg-ama-2027` with Sweden Central metadata. Bootstrap and main profiles
  now both use `swedencentral`, including App Service, its integration subnet,
  all data/workers/private endpoints and Foundry.
- Preserve original model names, versions, DataZone Standard SKUs and capacities,
  and preserve the original single-instance P0v4 application sizing.
- Execute the existing bootstrap and main Bicep deployments directly, relying
  on their actual ARM preflight rather than repeating separate what-if loops.
- Publish the two required bootstrap worker images from tracked source.
  Application code releases remain through GitHub Actions; no unrelated work,
  alternative model, quota request or scale change is included.
- Office 365 authorization remains a manual Caldova-account step after deployment.
- Old group deletion completed and new `rg-ama-2027` creation succeeded with
  Sweden Central metadata.
- Actual bootstrap `atlas-sweden-bootstrap-20261116`: Succeeded. New deployment
  client ID: `00f705af-f192-406f-9f5a-f18cdd6c974e`.
- Required ACR builds succeeded: `dt1` orchestrator and `dt2` intake, both tagged
  `sweden-bootstrap-be343e20f093` from unchanged tracked commit
  `be343e20f0932e6b6cf49004186329152eb4ee8a`.
- Focused infrastructure regression: seven tests passed.
- Actual main deployment `atlas-main-sweden-20261116`: Succeeded, error null.
  No separate what-if/quota loops ran.
- Final live inventory: 34 Sweden Central resources and 15 global resources
  such as private DNS; no regional resources outside Sweden Central.
- All three original model deployments succeeded with DataZoneStandard:
  `gpt-6.1-sol`/`2026-09-29` capacity 125,
  `text-embedding-3-small`/`1` capacity 120 and
  `gpt-realtime-2.1`/`2026-07-07` capacity 10.
- App Service plan is Sweden Central P0v4 with one instance. The web app is
  Running and uses the new group's Swedish outbound integration subnet.
- Both Container Apps are Succeeded/Running on the exact immutable bootstrap
  image tag. Search has public networking Disabled and local auth disabled;
  its three expected client role grants were checked live.
- All five private endpoints are Approved and Succeeded.
- Office 365 connector exists in Sweden Central and reports Unauthenticated,
  as expected before the user's manual OAuth consent. Live email intake is
  not verified. Application package release and reference-data import were
  not performed; those remain GitHub Actions/explicit maintenance steps.
- At the user's request, GitHub repository variables `AZURE_TENANT_ID`,
  `AZURE_SUBSCRIPTION_ID` and `AZURE_CLIENT_ID` were updated to MCAPS and the new
  Swedish deployment identity, then read back and verified.
- Workflow target changes remain local. Push the updated workflow and empty-test
  removal before deployment; the published workflow still has the old target.
  No commit, push or application deployment was triggered.

## MCAPS deployment - 2026-11-16

This section supersedes the earlier subscription/resource-group target below.

- Latest regional change: App Service plan in Sweden Central; Foundry and the
  original models remain in Sweden Central; other workloads/data in Switzerland
  North. Verify required App Service app/VNet co-location before implementing
  this change; do not silently enable public access to private data services.
- User-approved target tenant: `ea466781-99de-4580-8740-4a1ee1893743`.
- Resource group: `rg-atlas-dealdesk-ama-2027`; group metadata, application,
  data and networking in `switzerlandnorth`.
- Foundry account, project and the same analysis, embedding and realtime voice
  model versions in `swedencentral`, using regional or DataZone Standard only.
- Preserve existing application sizing; no model substitutions or global SKUs.
- Verify the active subscription belongs to MCAPS before provisioning.
- Use fresh resource names where global uniqueness requires them. Deploy the
  registry/identity bootstrap, publish worker images, then deploy main Bicep.
- Leave the former `rg-ama-2027` group untouched. Authorize the new Office 365
  connection manually using the Caldova mailbox account after provisioning.
- Application releases remain through GitHub Actions.
- Verified CLI and Azure extension context both select MCAPS subscription
  `58de9d50-47ba-4144-be0e-43aefbfd7a78` (`FNazaret-1-hybrid-1`).
  Read-only management calls succeeded and effective permissions include `*`.
- Fresh names use suffix `58de9d50`, avoiding the other tenant's live registry.
- Sweden Central DataZone quotas: analysis 0/333, embeddings 0/2000 and
  realtime voice 0/10 used; requested capacities remain 125, 120 and 10.
- Current stage: bootstrap deployed; main infrastructure blocked by
  Switzerland North App Service quota enforcement in MCAPS.

### All validation checks pass (MCAPS bootstrap)

- [x] Shared Bicep compiler, actual provider validation and what-if pass.
- [x] Build verification: compile parameter profiles and run infrastructure tests.
- [x] Static roles: bootstrap recreates the existing narrowly scoped AcrPull
  grants and main-branch-only GitHub OIDC trust; no role expansion.
- [x] Azure access: MCAPS tenant/subscription and full management permissions
  verified; existing groups will not be modified.

### 7. Validation Proof (MCAPS)

- `az account show`, Azure extension auth context and subscription-scoped
  management calls: correct MCAPS tenant/subscription; successful reads.
- `az cognitiveservices usage list --location swedencentral`: sufficient
  quota for all three unchanged model identities and configured capacities.
- `az group create`: requested MCAPS group created in Switzerland North.
- Bootstrap shared validation: OVERALL PASS; actual provider validation passed,
  what-if reports 8 Create, 0 Modify, 0 Delete.
- Both parameter profiles compile; `npx vitest run infra/main.test.mjs
  --maxWorkers=2`: seven passed.
- Bootstrap deployment `atlas-mcaps-bootstrap-20261116`: Succeeded. Registry
  and all three identities are in Switzerland North; the two AcrPull grants
  and immutable main-branch GitHub federation were verified live.
- Main shared validation: compiler passes, but both provider validation and
  what-if reject the original one-instance P0v4 App Service plan with
  `InternalSubscriptionIsOverQuotaForSku`, reported limit 0, required 1.
  Validation tracking ID: `154e70eb-8a96-4a1c-bbb8-d673288edab5`.
- Direct `az appservice plan create` for the same name, Swiss region, P0v4
  SKU and one Linux worker also failed with the same quota error. No alternate
  sizing or region was deployed.
- MCAPS quota API reports P0v4 limit 60/usage 0 and total-regional limit 10/usage 0.
  A one-unit increment request (60 to 61; no application scaling) failed with
  `QuotaNotAvailableForResource`; no increase was granted.
- Full main infrastructure, Foundry/model deployments and Office 365 connector
  remain unprovisioned. Worker builds were not started after this blocker.
  Azure must resolve App Service quota/access for this subscription/region
  before the full template can deploy.
- GitHub Actions target and fresh Bicep profiles are updated locally for MCAPS.
  Repository variables were not switched while the remote workflow still
  targets the old tenant; no commit, push or application release was performed.

### All validation checks pass (MCAPS main infrastructure)

- [ ] Shared Bicep compiler, actual provider validation and what-if pass for
  the new MCAPS resource names, Swiss resources and Swedish model account.
- [x] Build verification: both parameter profiles compile and seven focused
  infrastructure regressions pass.
- [x] Static roles and original model versions/SKUs preserved.
- [ ] Bootstrap deployed and both tagged worker images available before main apply.

## Clean Switzerland North rebuild - 2026-11-16

This section supersedes all historical deployment scopes below.

- Recipe: direct resource-group Bicep, staged bootstrap and main deployment;
  application releases remain through GitHub Actions, not direct ZIP deployment.
- Target: subscription `ce7a58d1-520e-4caa-9d50-a91a2b6d9066`,
  tenant `33b4c8cd-cf87-4722-91c2-a7c23b67b41d`, resource group
  `rg-ama-2027`, application/data/network region `switzerlandnorth`.
  Per the user's correction, Foundry, its project and the unchanged model
  identities are in `swedencentral`; Swiss private endpoints connect to it.
- User requests deletion of all existing resources, including the VNet, followed
  by a clean rebuild. Before deletion, confirm irreversible data loss and the
  exact target through the approval prompt; no current data preservation is
  assumed. The user will authorize the new Office 365 connection manually.
- Recreate the same resource-group name in Switzerland North so its metadata
  location also matches the new regional resources, subject to permissions.
- Recreate identities, ACR, image-pull grants and GitHub federation first.
  Publish both worker images before creating Container Apps. Refresh GitHub's
  deployment client ID after the identity is recreated.
- Provision the full main template, including private-only Search, new private
  endpoints/DNS, scoped identity roles, and the newly created Office 365
  connection. Do not retain or adopt the old VNet or private endpoints.
- Analysis: `gpt-6.1-sol` version `2026-09-29`, `DataZoneStandard`, capacity 125.
  Embeddings: `text-embedding-3-small` version `1`, `DataZoneStandard`,
  capacity 120. No global SKU fallback. DataZone processing is not Swiss-only.
- Drive voice: retain `gpt-realtime-2.1` version `2026-07-07`, capacity 10,
  `DataZoneStandard`, original BYOM realtime profile and existing Azure voice.
  Remove the proposed GPT-4.1 substitution. Speech has a separate scope.
- Before deletion, verify regional service availability, quotas, permissions,
  soft-delete/name reuse constraints, Bicep validation/what-if and an actionable
  application deployment path. Resolve any blocking CI failure first.
- After provisioning, verify regional locations, private networking, actual
  model SKUs, scoped RBAC, application health and reference inputs. Connector
  OAuth consent is an explicit manual handoff, not a successful live email test.

### Current rebuild approval and validation proof

- Read-only inventory confirms the exact target group exists, has East US
  metadata and Sweden Central regional resources, including the old VNet.
- No resource locks were reported by the group-scoped lock query.
- Destructive approval: confirmed. Deletion and deployment: pending.
- The user explicitly confirmed: "i am not bothered about data loss. Lets
  delete everything including resource group". Delete and recreate the exact
  group name; no data backup is requested.
- Local lint passes. Full suite passes with bounded concurrency: 827 tests
  across 65 files; production build passes. Default-concurrency run exposed
  one five-second contract-generation timeout, not a generated-schema mismatch.
- The latest GitHub failure is the already-removed empty presentation-test
  stub; publish this required CI deletion without unrelated deck changes.
- Subscription permissions include unrestricted management actions. P0v4 Linux
  App Service and Container Apps managed environments list Switzerland North.
  The effective-scope policy query reports no assignments blocking this move.
- Use fresh `-se-` Foundry and `-ch-` Document Intelligence/Log Analytics names
  to avoid restoring old-region soft-deleted resources or purging their retention.
- Provider-level validation is staged: regional resources cannot be relocated
  in place. Validate bootstrap after the approved group recreation, then
  validate main after bootstrap identities and images exist. Do not equate
  local compilation with provider validation or mark the main deployment
  `Validated` before that actual preflight.

### Main infrastructure validation (blocked)

- [ ] Core validation: shared Bicep validation script for main with real tagged
  images, existing bootstrap identities, Swiss application/network and Swedish
  Foundry locations; actual provider validation and what-if before main apply.
- [x] Local build verification: ESLint, full application suite and Vite build.
  Final infrastructure suite: six tests passed after regional voice wiring.
- [x] Static roles: bootstrap gives pull identities only AcrPull; main scopes
  app/worker roles to their target resources. Realtime voice keeps the existing
  app Foundry User grant; the proposed chat-model self-grant was removed.
- [x] Azure policy/permissions: no effective policy assignments returned by the
  scoped query; current subscription permissions include full management.
### Next stage

- Deploy main only after its current-stage validation passes, then release the
  application through GitHub Actions and run one-off reference initialization.

### 7. Validation Proof (current rebuild)

- `az account show`, exact group-ID verification, group/resource inventory and
  lock listing: confirmed approved subscription/group, 50 resources, no locks.
- Regional checks: Switzerland North Linux P0v4 and Container Apps supported.
  Final Sweden Central catalogue lists the original analysis, embedding and
  realtime voice versions with DataZone Standard. Analysis quota 333,
  embeddings 2000, voice 10; requested 125, 120 and 10 respectively.
- `npm run lint`: passed. `npx vitest run --maxWorkers=2`: 827 passed across
  65 files. `npm run build`: passed.
- `az bicep build --file infra/main.bicep`: passed (one existing URL warning).
  Final targeted infrastructure/voice regression run: 24 tests passed.
- Fresh worker context: tracked-only allowlist archive, 876097 bytes; no local
  settings, user documents or session files included.
- Azure confirms the old group was removed; recreation of the same name in
  Switzerland North succeeded. The exact old soft-deleted Foundry account was
  purged under the full-reset authorization; voice quota is now 0/10 used.
- Bootstrap shared validation script: OVERALL PASS, including actual ARM
  provider validation and what-if (8 Create, 0 Modify, 0 Delete), at
  2026-11-16 before bootstrap deployment. No resources provisioned by preview.
- Bootstrap deployment `atlas-swiss-bootstrap-20261116`: Succeeded. Registry and
  all three user identities are in Switzerland North. Both pull grants and the
  exact GitHub main-branch federated subject were checked live.
- GitHub `AZURE_CLIENT_ID` updated to the recreated identity's client ID.
- ACR tasks `dh1` (orchestrator) and `dh2` (intake): Succeeded. Both images have
  immutable tag `swiss-bootstrap-be343e20f093` and their digests were read back.
  The intake CLI initially saw a transient ParentResourceNotFound while waiting;
  its original task completed successfully, so no duplicate build was started.
- Intake Python suite: 98 passed. Orchestrator Python suite: 129 passed.
- The duplicate managed/existing Foundry declaration is fixed by making the
  external embedding reference mutually exclusive.
- At the user's explicit request, executed `az deployment group create` as
  `atlas-split-region-20261116` using the original P0v4/PremiumV4 single instance,
  unchanged models, Swiss application region and Swedish Foundry region.
  Azure rejected the actual deployment with `InternalSubscriptionIsOverQuotaForSku`:
  reported P0v4 limit 0, usage 0, required 1. Tracking ID:
  `ab819d87-1f1f-44f7-90d9-d7b11db5cf62`.
- The quota API separately reports a P0v4 limit of 60; provider validation and
  the actual deployment nevertheless reject the one instance. Isolated
  P0v3/S1 preflights also failed; no alternate sizing was deployed and no
  quota increase was requested. Original sizing is restored in the fresh profile.
- Main infrastructure and application deployment remain blocked. Bootstrap is
  deployed; Office 365 authorization remains a future manual handoff.

## Search bootstrap and reproducible deployment wiring - 2026-11-14

Scope: existing `ai-search-ama-vectordb` Search service and
`foundry-atlas-ce7a58d1` embedding account in `rg-ama-2027`, subscription
`ce7a58d1-520e-4caa-9d50-a91a2b6d9066`, tenant
`33b4c8cd-cf87-4722-91c2-a7c23b67b41d`, Sweden Central. The user deploys
application code through GitHub Actions and manages the current live roles.
Do not deploy application code, apply Bicep, change live RBAC or change Search
networking. This preparation updates the existing Bicep/Actions recipe;
only the explicitly requested data-plane index initializer runs against Azure.

- Live Search retains public networking, Standard SKU, one replica/partition,
  Entra-or-key service authentication, and free semantic ranking.
- The existing `text-embedding-3-small` deployment is provisioned successfully.
  App Service has all five requested settings. Normalize its OpenAI `/openai/v1`
  URL to the resource root for the Azure SDK and CI worker settings.
- Bicep `searchIntegration` references the existing Search/embedding resources,
  supplies the five settings to web and worker, and creates five deterministic,
  resource-scoped grants for new environments. No keys, network changes,
  new compute, quotas or SKUs.
- Worker grants: Search Service Contributor, Search Index Data Contributor,
  Cognitive Services OpenAI User. Web grants: Search Index Data Contributor
  and Cognitive Services OpenAI User. Leave manually assigned current roles
  untouched; the Actions workflow does not deploy RBAC.
- Actions validates only the whitelisted non-secret settings before application
  deployment and supplies them with the worker image update. Include the shared
  underwriter JSON in the backend deployment package.
- Preserve the existing ZIP/email contracts and current agent pipeline. Do not
  implement embeddings/push, briefs, readiness events, search endpoints or voice
  in this infrastructure/bootstrap step.

### Validation evidence

- Live Entra-authenticated bootstrap returned `created`, then `unchanged`.
- Live index read-back matches all 12 fields, 1536 vector dimensions, HNSW
  cosine, semantic `default`, and zero index vectorizers.
- Bicep main and both parameter files compile successfully. New-tenant
  parameter compilation uses only a dummy intake key.
- Focused configuration/index/CI-export tests: 19 passed, 12 subtests passed.
- Read-only live RBAC check currently sees Search Service Contributor on
  App Service but no Search grants on the intake worker. Report this runtime
  prerequisite without modifying roles or declaring deployment readiness.
- Exact compiled role/env wiring verified: five scoped grants, both sets of
  environment variables, and an `existing:true` Search resource with no
  writable properties. Search networking cannot be modified by this change.
- Workflow YAML, shell syntax for every run step, safe settings propagation,
  and shared-directory packaging verified.
- Final focused suite: 46 tests and 19 subtests passed. Python compilation,
  dependency lock consistency and whitespace checks passed.
- Application and infrastructure deployment: not executed.

### All validation checks pass

- [ ] Core Validation (CLI, auth, build, validate, what-if)
  - [x] CLI/auth, live data-plane index bootstrap/read-back, Bicep compilation
    and parameter compilation verified.
  - [ ] ARM validation/what-if against a selected future environment. No new
    environment has been selected; do not run a full-template preview against
    the current app with stale bootstrap images or dummy intake settings.
- [x] Optional linting/syntax: Bicep compiler, Python compilation, workflow
  YAML/Bash syntax, and source whitespace checks passed.
- [ ] Azure Policy Validation against the future deployment target.

### Role assignment verification

Static verification: **Verified**. The Bicep grants exactly the service/index
and embedding operations needed by web/worker at resource scope, with
deterministic names and ServicePrincipal principals. Current manually assigned
roles are a separate runtime preflight; they are not modified by this task.
Preparation is locally verified, not marked fully `Validated` for deployment
to an unspecified new Azure environment.

## Downstream intake repair - 2026-11-13

The user requested recovery of the saved email after its model-analysis JSON
failed validation. Keep the existing tenant, subscription
`ce7a58d1-520e-4caa-9d50-a91a2b6d9066`, resource group `rg-ama-2027`,
Sweden Central resources, managed identities and private networking.

Recipe: AZCLI, code-only updates to existing resources. No provisioning,
permission changes, new services, model changes, quotas or SKUs.

- Require `IntakeAgentAnalysis` structured output through the installed
  Agent Framework API and read its parsed final response. Preserve strict
  validation; convert invalid model output to a sanitized processing error,
  so Service Bus retries it rather than rejecting it as malformed input.
- Build an immutable intake-worker image in the existing ACR from a scoped
  source context. Update only the existing intake Container App image.
- Deploy the two changed backend modules to the existing App Service using
  its current deployment mode. Preserve all other application files/settings.
- Recover only `SUB-20261113-1DD5B8A0` through the new intake-key-authenticated
  retry endpoint. A Blob lease prevents concurrent recovery; a new batch ID
  avoids Service Bus duplicate suppression and preserves previous artifacts.
  Keep the original submission ID, message claim, document blobs and timeline.
- Verify the completed durable job, all five analyzed files, published
  normalized artifacts and legitimate human-review findings. Do not equate
  HTTP acceptance or worker health with successful analysis.

### Downstream validation proof

- [x] All validation checks pass
  - [x] Core validation: CLI/authentication, existing target configuration,
    Python/backend tests and lint. ARM validation/what-if are not applicable:
    this repair deploys no infrastructure template or resource configuration
    changes beyond the intake image reference.
  - [x] Docker build: scoped ACR remote build using the existing locked
    dependencies and Dockerfile; no local environment or secret files.
  - [x] Azure Policy validation: review current assignments; retain resource
    types, locations, identities, network settings, tags and SKUs.
  - [x] Role verification: retain existing data-plane assignments and
    confirm the existing registry pull identity still has AcrPull.

- Installed SDK signatures and response implementation checked locally.
- Four focused regressions reproduced the previous response-handling failures.
- Intake Python suite: 37 tests passed after the repair.
- Email intake and submission API suites: 41 tests passed, including recovery,
  unchanged originals, new batch identity, authentication and lease conflicts.
- Changed-backend ESLint: passed.
- Preflight at `2026-11-13T19:01:24Z`: confirmed the existing subscription/
  tenant, healthy Single-revision intake app and registry, filesystem-based
  App Service deployment, configured intake key (not exported), and AcrPull
  on the existing image-pull identity.
- Image tag: `submission-intake:repair-json-c599f0680342` in the existing ACR.
- ACR run `dt3`: Succeeded; scoped 282 KiB upload, locked-dependency Docker
  build and Python compilation passed. Image digest:
  `sha256:b9f0815096bdf63a1a3fb0ef9587e6d0a470124dde90f4c3e930c32e763be438`.
- Current policy assignments remain the three Defender-managed policies;
  no location/resource/SKU/network policy conflicts for these code-only updates.
- Static role verification: intake identity retains queue receiver/result
  sender, source Blob reader, result Blob contributor, Document Intelligence
  user and Foundry user. Web identity already has Blob contributor and intake
  queue sender, sufficient for leased recovery. No roles are added or changed.
- Live image, backend deployment and original-submission recovery: pending.

## Email attachment size repair - 2026-11-13

The user approved fixing the existing Logic App and Bicep after the fresh email
run failed with HTTP 400. Office 365 attachment size metadata differed from the
decoded content length; the original documents and base64 were intact.

Scope: existing `la-email-from-broker` in `rg-ama-2027`, subscription
`ce7a58d1-520e-4caa-9d50-a91a2b6d9066`, Sweden Central. No new resources,
permissions, quotas, SKUs, mailbox filters, keys or application deployments.
The previously confirmed Azure context remains unchanged.

Recipe: compile the existing Bicep template; validate the updated workflow;
apply only `Files.inputs.select.size` to the live workflow using ARM.
Calculate decoded byte length from base64 length minus padding, preserving
strict backend validation. Retry the failed email after the change and
correlate its receipt, five documents and normalized processing results.

- [x] All validation checks pass
  - [x] Core validation: authenticated Azure CLI, Bicep build and Azure workflow validation
  - [x] Focused email intake tests, including all base64 padding lengths; changed-file lint
  - [x] Azure workflow preflight accepted the existing resource's one-field definition change
  - [x] Static verification that identity, permissions and other workflow settings are unchanged
- [x] Live size mapping updated and verified
- [x] Failed email retried; five stored files and correct roles verified
- [x] Downstream processing result checked: separate agent failure identified

### Repair validation proof

The canonical workflow now derives byte length from base64 content and padding.
A focused regression evaluates the actual workflow expression for all padding
lengths and submits its mapped files to the existing intake HTTP handler.
The existing invalid-size rejection tests remain unchanged. Live deployment
will modify only the size expression and preserve all other workflow fields.
The resource-specific workflow validation replaces a full-stack resource-group
deployment/what-if: no unrelated infrastructure is being deployed.

- `npm test -- server\email-intake.test.mjs`: 20 tests passed.
- `npx eslint server\email-intake.test.mjs`: passed.
- `az bicep build --file infra\main.bicep`: passed; generated ARM refreshed.
- Azure `POST .../workflows/la-email-from-broker/validate`: HTTP 200.
- Deep comparison of the proposed live definition confirmed that only
  `Files.inputs.select.size` changes. Existing identity and permissions are
  not part of the update.
- Live workflow saved with the supported PUT API after the properties PATCH
  was rejected without changes. Version `08584070228119385591`, provisioned
  successfully at `2026-11-13T15:34:33.553172Z`. Deep comparisons verified that
  definition, parameters, identity, tags and endpoint configuration are
  unchanged apart from the size calculation.
- Retried run `08584070227791235847400345922CU19` succeeded using the new
  definition. Atlas accepted five documents in 264.67 ms and the move action
  succeeded. Submission: `SUB-20261113-1DD5B8A0`; receipt Message-ID matched.
- Downstream processing failed independently of the size repair. AppTraces
  records `IntakeAgentAnalysis` JSON validation failure at
  `2026-11-13T15:36:31Z`; the submission timed out at `15:38:09Z` with
  correlation `b436eed4-a7b1-4ee8-b83c-1a0029fe3209`. The intake queue has one
  dead-letter message. No completed analysis or normalized output references
  were published; deterministic normalization precedes AI analysis. The Logic App
  correction and successful storage receipt must not be reported as completed
  agent processing; no unrelated agent implementation was changed.

## New-tenant deployment — 2026-11-12

This deployment supersedes the historical target below. The user confirmed
subscription `ce7a58d1-520e-4caa-9d50-a91a2b6d9066`, tenant
`33b4c8cd-cf87-4722-91c2-a7c23b67b41d`, existing empty `rg-ama-2027`
(metadata location East US), resource region Sweden Central, and the full
application stack with new unique names. No old resources or data are deleted.

Recipe: direct resource-group Bicep, incremental mode. Bootstrap ACR,
GitHub main-branch federated identity and scoped ACR pull identities using
`infra/fresh-environment-bootstrap.bicepparam`; remotely build both images;
then deploy `infra/main.new-tenant.bicepparam`. Local Docker is unavailable.
The deployment uses managed identities and private data/AI endpoints.
The old GitHub workflow/credentials must not be assumed to target the new tenant.

New regional model availability verified: `gpt-6.1-sol` version `2026-09-29`,
GlobalStandard; quota 0/1000 used, requested capacity 125. Linux P0v4 is
available in Sweden Central. ACR and storage names are available.
Microsoft.ServiceBus registration is required. Existing policy assignments
are the three Defender-managed policies; no allowed-location policy appeared.

- [x] All infrastructure validation checks pass
  - [x] Core validation: CLI, authentication, Bicep build, ARM validation, what-if
  - [x] Azure Policy validation
  - [x] Production build and contract generation check
  - [x] Static scoped-role verification
- [ ] Bootstrap deployed and ACR pull role propagation verified
- [ ] Main infrastructure deployed
- [ ] Application and worker deployments verified
- [ ] Required reference and governance configuration initialized and verified

Historical validation proof below applies to the old subscription only.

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
| Microsoft.Authorization/roleAssignments | 8 ARM + 1 Cosmos data-plane | 9 | 9 application assignments | 4,000 Azure role assignments per subscription; Cosmos data-plane limit not approached | Deterministic, narrow scopes |

**Status:** ✅ All planned resources are within available limits.

---

## 7. Validation Proof

### Downstream intake repair (2026-11-13, UTC)

Current code-only release; detailed scope and checks are recorded at the top
of this plan. No infrastructure deployment/what-if is performed.

| Command/check | Result |
| --- | --- |
| `uv run --no-sync pytest tests -q` from the intake root with `PYTHONPATH=.` | 37 passed; four new response regressions reproduced before the fix |
| `npm test -- server\email-intake.test.mjs server\submission-api.test.ts` | 41 passed |
| `npx eslint server\email-intake.mjs server\email-intake.test.mjs server\submission-api.mjs` | Passed |
| `node --check` on both changed backend modules | Passed |
| `az account show --subscription ce7a58d1-520e-4caa-9d50-a91a2b6d9066` | Correct subscription/tenant; preflight at 19:01:24 UTC |
| `az containerapp show`, `az acr show`, safe app-setting checks | Existing healthy targets, Single revision mode, no package mount |
| `az acr build --registry acratlasce7a58d1 --image submission-intake:repair-json-c599f0680342 ...` | Run `dt3` Succeeded; Python compilation passed |
| `az policy assignment list` | Three existing Defender assignments; no conflicts |
| Static role review and `az role assignment list` on registry pull identity | Existing source/read, result/write, queue, AI and AcrPull access sufficient; unchanged |

### Email attachment size repair - 2026-11-13

Twenty focused intake tests and changed-file ESLint passed. Bicep compilation
passed; structural comparison against the committed ARM confirmed that only
the embedded size expression and compiler hashes changed. Azure workflow
validation returned HTTP 200; a deep comparison confirmed that the proposed
live definition changes only the size expression. No identity, RBAC, network,
mailbox filter or key changes are included.

### New tenant infrastructure preflight — 2026-11-12

- Shared `validate-deployment.ps1` passed CLI/authentication, compilation, ARM
  validation and what-if for both `fresh-environment-bootstrap.bicepparam`
  and `main.new-tenant.bicepparam`, explicitly targeting subscription
  `ce7a58d1-520e-4caa-9d50-a91a2b6d9066` and `rg-ama-2027`.
- Bootstrap preview: 8 creates, 0 modifies, 0 deletes. Main preview:
  73 creates, 0 modifies, 0 deletes.
- `DEMO_MODE=true npm run build` and `npm run contracts:check` passed.
- Active tenant verified against the requested tenant. Target resource group
  is empty. Model version/SKU/capacity and Linux P0v4 region availability
  checked live. Three inherited Defender policy assignments were listed;
  ARM preflight returned no policy denial.
- Static identity review: bootstrap grants ACR pull only to the two pull
  identities; main grants resource-scoped push to GitHub and scoped worker
  deployment roles. Application data access uses Blob, Service Bus, Foundry
  and Cosmos data-plane roles rather than generic management roles.
- The user explicitly approved paid provisioning and scoped identity roles
  after reviewing the resource preview, SKUs and model capacity.
- Worker images must be remotely built after the ACR bootstrap and before
  main deployment. No old-tenant image references may be used.

### New-tenant deployment and CI/CD handoff — 2026-11-12

- Bootstrap and main deployment `atlas-main-20261112` succeeded. Both
  workers have ready revisions using images built in `acratlasce7a58d1`.
- App Service is running at `https://atlas-workbench-ce7a58d1.azurewebsites.net`;
  `/api/health/data` returned ready with Cosmos and schema validation enabled.
  Startup imports and verifies all 63 canonical reference inputs through the
  app's own managed identity and private network; existing records are immutable.
- GitHub Actions now uses repository variables `AZURE_CLIENT_ID`,
  `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID` for new-tenant OIDC.
  The variables were configured with the deployed federated identity.
- Verified live grants: AcrPush on the new registry, Container Apps Contributor
  on each new worker, and Website Contributor on the new web app.
  The web-app grant was applied with a focused Bicep deployment and is also
  declared in the main template for reproducibility.
- Pipeline validation: YAML parses; old tenant resource/secret references are
  absent; target guard checks tenant/subscription before writes; artifact
  includes reference initializer and all scenario seeds; smoke checks cover
  contracts, application/data health and `/drive`.
- ARM serializes a boolean through `string()` as `True`; replaced that with
  explicit lowercase strings for the runtime's strict demo-mode gate.
- Workflow changes are local until committed and pushed to `main`. An actual
  GitHub OIDC deployment run has not yet verified the modified workflow.

### AGRAVIS Four-File Intake and Evidence — 2026-11-09

- Scope: update the existing API, intake and orchestrator images and preload
  demonstration supporting evidence. No new infrastructure or throughput.
  Keep the confirmed subscription, resource group, identities and private access.
- The user's first step remains uploading only the broker slip, exposure
  schedule, loss triangles and catastrophe model outputs in one ZIP.
  Supporting evidence is not an upload or preliminary-review prerequisite.
- [x] All validation checks pass
  - [x] Core validation (CLI, authentication, Bicep build, ARM validation, what-if)
  - [x] Container builds (remote ACR builds; local Docker is unavailable)
  - [x] Azure Policy validation
  - [x] Intake, canonical mapping, contract, API, worker, lint and build checks
- Supporting-evidence importer tests: **6 passed**; normalized artifact-version
  tests: **2 passed**. Node import and Python live-adapter records match exactly.
- Parsed evidence: four unique source files, 40 geocodes, 48 hail records,
  four confirmed 2020 events, six development points and one survey.
- `pending_review` preserves ordinary underwriting review, not a pre-upload
  gate. Future survey dates, survey recommendations, unknown hail classes and
  the AGX-001 ZUERS conflict must not be silently approved.
- Complete worker regression: **99 passed, 6 subtests passed**. Intake:
  **30 passed**. Actual four-file ZIP reaches `INTAKE_COMPLETE` and, after
  ordinary treaty confirmation, reconstruction reaches
  `AWAITING_UNDERWRITER_REVIEW`, with or without preloaded evidence.
- Generated-contract check, TypeScript production build and lint: passed.
  Core ARM validation: `OVERALL: PASS`; no infrastructure deployment is planned.
  Policy assignments and existing worker Cosmos, Blob, Service Bus and ACR
  pull grants were checked live and are unchanged.
- `npm test -- --maxWorkers=2`: **415 passed** after updating the registry
  expectation to v1.6. Contract suite: **293 passed**.
- Remote ACR builds for both updated containers succeeded using tag
  `agravis-zip-v16-20261109-1733`.
- Commands: `npm test -- --maxWorkers=2` (then the catalog/evidence
  selectors), `npm run contracts:check`, `npm run lint`, `npm run build`,
  worker `uv run python -m pytest -q`, the shared `validate-deployment.ps1`
  helper with existing Bicep parameters, and `az acr build` for each service.
- ACR orchestrator build `dt8`: immutable image
  `sha256:a7f7431f8d730d8927a0db605d60eb0c79afa9c814eeb3a9a1e2e5cf08c3c2b2`.
  Intake build `dt9`:
  `sha256:e5e926d55ec4a971bfbbdc726d06047d6dbc40dfec8d2e33cb50b7196855a45e`.
- Private Cosmos import created/read-back verified one `SupportingEvidence`
  record, ID
  `supporting-evidence-e262bd72954cedd27374bc063c12ab4e44eadfde9c3263c56abbfdaa4399f565`,
  in `RMV-AGRI-CAT-XOL`. All **42 original source envelopes are unchanged**.
  The duplicate confirmation was excluded; all four unique supporting sources
  retain their byte hashes and demonstration/pending-review status.
- Temporary import roles and remote token/payload/script files were removed.
  Operator Cosmos grants were queried after cleanup: **none remain**.
- Deployment handoff: the user requested committing/pushing to `main` and
  using the existing GitHub Actions pipeline for application deployment.
  No further manual Azure deployment is to be performed.

### AGRAVIS Canonical Upgrade — 2026-11-09

- User approved upgrading the AGRAVIS canonical schemas and loading the data
  into the existing Cosmos container. No new infrastructure or throughput is
  required; use the same confirmed subscription and resource group.
- New strict v1.5 contracts accept all **42 unchanged reference inputs**:
  21 AGRAVIS and 21 property; zero incompatible/unregistered records.
- `npm test -- --maxWorkers=2`: **396 passed**.
- `npm run contracts:check`: generated models synchronized.
- `npm run test:contracts -- --maxWorkers=2`: **282 passed**.
- `npm run lint`, `npm run build`, and Node/Python syntax checks: passed.
- `uv run python -m pytest -q`: **88 passed, 6 subtests passed**.
- Includes positive/negative AGRAVIS schema tests, registry-selected live
  readers, no source-current/oracle fallback, immutable validation reports,
  BI approval/matching-input checks and the 1.5% minimum technical ROL.
- Existing ARM validation, policy and scoped-RBAC verification from the live
  cutover remain applicable; no infrastructure template changes in this update.
- Plan: deploy schema-aware API/worker; create immutable canonical validation
  records alongside the original reference envelopes; verify every report and
  confirm every original source remains byte/hash-equivalent.
- Exact schema-set SHA-256:
  `2ad1a574e4427c84f409f2de2900354e3a5f4fcf0d06d144ee288a726b77e04c`.

**Deployment and Cosmos verification:**

- ACR build `dt7` succeeded; worker image is pinned to
  `sha256:3ac9ed42c0bbfd8f9242f4a71ef3f5612fc6ad304f551b040467d0b671054c99`.
  Revision `aca-ama-dealdesk-orchestrator-01--0000036` is healthy.
- Web deployment `356c670b-d75a-4864-89b7-0670627d66c6` succeeded without
  broad file cleanup. API readiness reports Cosmos/ready/schemaValidation=true.
- Private-network migration confirmed the deployed schema-set hash above,
  created **21 AGRAVIS and 21 property validation records**, and read back
  every record. All **42 original source envelopes remain exactly unchanged**.
- The temporary operator Cosmos grant and all remote migration/token files
  were removed in finally cleanup. Runtime managed identities are unchanged.
- No current financial input or underwriter decision was fabricated or copied
  from source fixtures. The supplied Office files are rights-protected;
  remaining intake-mapping gaps and genuine broker follow-ups are documented
  in the main README.

### Live Cosmos Cutover — 2026-11-09

- Shared `validate-deployment.ps1` with `infra/main.bicep`,
  `infra/main.bicepparam` and the confirmed resource group: **OVERALL PASS**
  (Azure CLI/authentication, compile, ARM validation and what-if).
- Structured what-if change types: 4 Create, 48 Modify, 20 NoChange, 9 Ignore,
  3 Unsupported, **zero resource deletions**. No full-infrastructure deployment
  will be run for this application cutover.
- Three unchanged Defender-managed policy assignments reviewed; none blocks
  this code/configuration update.
- `npm test -- --maxWorkers=2`: **154 tests passed**. An initial unrestricted
  run exhausted worker startup resources; the bounded complete run passed.
- Additional data-readiness HTTP tests: **2 passed**, including no local
  fallback when Cosmos is unavailable.
- `npm run contracts:check`: generated models synchronized.
- `npm run test:contracts -- --maxWorkers=2`: **44 tests passed**.
- `npm run lint` and `npm run build`: passed.
- Worker validation: **82 tests plus 3 subtests passed**, including real Cosmos
  repository, artifact verification, stage execution and blocked prerequisites.
- Final worker dependency-readiness tests: **25 tests plus 3 subtests passed**.
- Bicep worker RBAC grants data contributor only on the existing reference
  container; existing Blob and Service Bus grants cover the same queues and
  artifact container. Runtime identities and networking are retained.

**Latest validation:** 2026-11-05T12:46:00+03:00

### Submission API Runtime Remediation

| Check | Command | Result |
|-------|---------|--------|
| Core validation | `validate-deployment.ps1` against `rg-ama-2027` | `OVERALL: PASS` |
| Bicep compile | `az bicep build --file .\infra\main.bicep` | Pass |
| ARM validation | `az deployment group validate` with `infra/main.bicepparam` | Pass |
| Structured what-if | `az deployment group what-if --result-format FullResourcePayloads` | Pass; zero resource deletions |
| Application build | `npm run build` | Pass |
| Static RBAC review | Review of `webAppSubmissionIntakeSenderAssignment` | Pass; Data Sender is scoped to `submission-intake` |
| Policy assignment review | `az policy assignment list` at subscription scope | Pass; three unrelated Defender-managed assignments |

The generic validation helper counted 72 property-level removal markers as deletions in its
text summary. The structured resource-level result confirmed zero `Delete` changes. Because
the full template would still modify 44 existing resources, runtime remediation is narrowed
to the missing App Service settings, WebSocket configuration, and queue-scoped sender role.

### Submission API Runtime Deployment Verification

- **Deployed:** 2026-11-05
- **Scope:** Existing App Service configuration and the `submission-intake` queue only
- **App settings:** All five submission API settings are present
- **WebSockets:** Enabled and production `submission.connected` handshake passed
- **Draft API:** `POST /api/submissions` succeeded with `SUB-20261105-A8F57C6A`
- **Live RBAC:** App Service identity has `Azure Service Bus Data Sender` on the
  `submission-intake` queue through deterministic assignment
  `bb423c8f-b9f1-5cf5-8f9c-6d5e1570757a`
- **Endpoint:** `https://ama-dealdesk-adafc151-cyethmcvhhh9g9f6.swedencentral-01.azurewebsites.net`
- **Status:** Pass

### Submission ZIP End-to-End Verification

- **Verified:** 2026-11-05
- **Draft:** `SUB-20261105-F25B8923`
- **Bundle:** `Rheinland Mutual 2027 - Exposure Schedule.zip`
- **App Service deployment:** `6f12f7ee-3eac-455a-bba1-f9cc42aef013`
- **Intake worker image:** `acrdealdeskswe.azurecr.io/submission-intake:20261105-1302`
- **Root cause corrected:** Service Bus request bodies are sent as raw UTF-8 JSON bytes;
  the Python worker also accepts legacy double-encoded JSON bodies.
- **Classification:** Four responses returned HTTP 200 at 99% confidence: broker slip,
  exposure schedule, loss triangles, and cat model outputs.
- **UI:** The upload target was replaced by the hierarchical processing tree; all four file
  branches completed without failed or unassigned documents.
- **Treaty details:** Cedent, broker, UMR, inception date, and quote deadline auto-filled.
- **Submission readiness:** All four required cards reached `needs_review` and
  `Submit to agents` was enabled.
- **Manual classification safeguard:** Deployment
  `ef7187cc-cc39-4db4-ba45-ac01c957e114` hides pending documents from the
  unassigned tray, persists low-confidence manual assignments, and returned HTTP 409 when a
  manual override was attempted against a 99%-confidence classification.
- **Status:** Pass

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

### Service Bus Update Validation Proof

**Validated:** 2026-10-24

| Check | Command | Result |
|-------|---------|--------|
| Bicep compile | Bicep MCP build for `infra/main.bicep` and `infra/main.bicepparam` | Pass |
| Official core validation | `validate-deployment.ps1` against `rg-ama-2027` | `OVERALL: PASS` |
| Bicep lint | `az bicep lint --file .\infra\main.bicep` | Pass with no diagnostics |
| ARM validation | `az deployment group validate` | `Succeeded` |
| Structured what-if | `az deployment group what-if --result-format ResourceIdOnly` | Seven Service Bus child resources to create; no Service Bus resource deletion |
| Application build | `npm run build` | Pass |
| Static RBAC review | Review against Azure Service Bus data-plane roles | Pass; Sender/Receiver roles are scoped to individual queues |
| Policy assignment review | Subscription and resource-group `az policy assignment list` | Pass; only three unrelated Defender-managed assignments apply |

The existing namespace is updated only with the standard application tags. The planned
creates are the three queues, three queue-scoped role assignments, and one diagnostic setting.
The template preserves Standard SKU, public network access, disabled local authentication,
TLS 1.2, and zone redundancy.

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
  - Azure Service Bus Data Sender for the orchestrator on `submission-intake`
  - Azure Service Bus Data Receiver for the orchestrator on `agent-results`
  - Azure Service Bus Data Sender for the orchestrator on `human-review`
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

### GitHub Actions Release Readiness

**Prepared:** 2026-11-05

- The user selected GitHub Actions rather than a direct deployment from this session.
- The main-branch workflow now validates both the Node application and the Python intake worker.
- The workflow builds `submission-intake:${GITHUB_SHA}` in `acrdealdeskswe` so each release uses
  an immutable worker image.
- It deploys the self-contained App Service package, updates
  `aca-ama-dealdesk-intake-01` to the matching worker image, and reports the active revision.
- Workflow YAML parsing, 34 Vitest tests, 16 intake-worker tests, ESLint, TypeScript/Vite
  production build, Node syntax checks, Python compilation, and lockfile validation pass locally.
- No Azure deployment was executed from this session. Live E2E verification remains pending
  until the GitHub Actions run completes.

#### GitHub Actions RBAC Update Validation

- [x] Core Bicep validation
- [x] Bicep lint
- [x] Azure Policy review
- [x] Static least-privilege RBAC review
- [x] Application and intake-worker builds and tests

**Validation proof (2026-11-05):**

- Official Bicep validation helper: `OVERALL: PASS`.
- Bicep compilation and ARM resource-group validation: Pass.
- Structured `FullResourcePayloads` what-if: 2 Create, 45 Modify, 19 NoChange,
  9 Ignore, 3 Unsupported, and zero resource deletions.
- The only resource creates are the approved deployment-identity assignments:
  registry-scoped `AcrPush` and intake-app-scoped `Container Apps Contributor`.
- Bicep lint: Pass with no diagnostics.
- Azure Policy review: the same three Defender-managed assignments remain; none applies to
  these two RBAC assignments.
- Static RBAC review: no subscription- or resource-group-scoped role was introduced.
- Application validation: 34 Vitest tests, 16 intake-worker tests, ESLint, TypeScript/Vite
  production build, Node syntax checks, Python compilation, workflow YAML parsing, and
  lockfile validation pass.
- The approved deterministic assignments were applied and verified live:
  `AcrPush` at registry scope and `Container Apps Contributor` at the intake-app scope.

**Status:** Validated.

---

## 14. Container Apps Deployment Verification

**Deployment:** `ama-dealdesk-containerapps-20261024`

**Final result:** Succeeded  
**Completed:** 2026-10-24T18:58:14.230626+00:00

### Provisioned Runtime

- Container Apps environment `cae-ama-dealdesk-fn-swe-01` is provisioned successfully.
- Environment is internal and VNet-injected into `snet-container-apps`.
- Internal environment static IP is `10.0.0.69`.
- Container App `aca-ama-dealdesk-fn-swe-01` is provisioned successfully.
- Active revision `aca-ama-dealdesk-fn-swe-01--s80kkjk` is healthy and provisioned.
- Internal HTTPS endpoint:
  `https://aca-ama-dealdesk-fn-swe-01.internal.thankfulwave-6c87d6e1.swedencentral.azurecontainerapps.io`
- Target port: `8088`.
- Image:
  `acrdealdeskswe.azurecr.io/treaty-orchestrator:20261024-1820`.

### Networking and DNS

- Private DNS zone:
  `thankfulwave-6c87d6e1.swedencentral.azurecontainerapps.io`.
- Wildcard A record resolves to the environment static IP `10.0.0.69`.
- DNS zone is linked to `vnet-ama-fn-swe-01`.
- App Service and Container Apps use separate delegated subnets in the same VNet.

### Monitoring

- Container Apps platform and console logs target `law-ama-dealdesk-fn-01`.
- The environment Log Analytics customer ID matches the workspace customer ID.
- `APPLICATIONINSIGHTS_CONNECTION_STRING` is configured through a Container Apps secret.
- Application telemetry targets `appi-ama-dealdesk-swe-01`.
- Unused workspace `workspacergama202780f1` was deleted after confirming it had no resource
  references.

### Live Role Verification

- Pull identity `9a132467-5570-43b5-b1cf-2fd93ae2bac7` has `AcrPull` on
  `acrdealdeskswe`.
- Container App system identity `506483d6-a0df-4fda-aaed-f10c91f4a902` has `Foundry User`
  on `ama-foundry-resource`.

### Deployment Recovery

The first attempt exposed provider-specific constraints:

- A public VNet-injected Container Apps environment required the unregistered
  `Microsoft.Network/AllowBringYourOwnPublicIpAddress` feature.
- The ACR AVM emitted Premium-only network rules against the existing Standard registry.
- The model deployment raced the Foundry account's transient `Accepted` state.

The environment was changed to fully private, the ACR declaration was replaced with an exact
direct Standard resource, and the model deployment was made dependent on Foundry project
readiness. The failed empty environment was removed and the same deployment resumed
successfully. A later idempotent run confirmed the corrected deployment completes cleanly.

---

## 15. Model-backed Health Endpoint

**Deployment:** `ama-dealdesk-health-20261024`  
**Result:** Succeeded  
**Completed:** 2026-10-24T20:17:20.040157+00:00

### Endpoint Behavior

- `GET /live` returns `{"status":"live"}` without invoking Foundry.
- `GET /health` invokes `gpt-6.1-sol` through the Foundry project using the Container App's
  system-assigned identity.
- Successful model calls return HTTP `200`, `status: healthy`, the deployment name, and the
  model's treaty orchestration response.
- Timeouts, Foundry invocation failures, and empty responses return HTTP `503` with a stable
  error code.
- Model invocation is bounded to 30 seconds.
- Container Apps liveness and readiness probes use `/live`, avoiding continuous model token
  consumption.

### Published Runtime

- Image: `acrdealdeskswe.azurecr.io/treaty-orchestrator:20261024-2210`.
- Final active revision: `aca-ama-dealdesk-fn-swe-01--0000003`.
- Scaling restored after verification: minimum `0`, maximum `1`.
- Ten focused tests passed during route registration validation; the final focused suite
  contains nine tests after removing a host-construction test that triggered unrelated local
  Azure metadata detection.

### End-to-end Proof

A temporary manual Container Apps Job in the same private environment invoked `/health`.
The execution `orchestrator-health-verification-6ix5fen` succeeded. Log Analytics captured:

- `status`: `healthy`
- `model`: `gpt-6.1-sol`
- `treaty_id`: `HEALTH-CHECK`
- `current_stage`: `governance_review`
- `next_action`: `invoke_governance_review`
- `specialist_agent`: `model-governance`
- `confidence`: `1.0`
- `evidence_refs`: `["health-check"]`

The temporary verification job was deleted after the response was confirmed.

---

## 16. Service Bus Standard Update

**Goal:** Add the existing public Service Bus Standard namespace to Bicep and create the
minimum durable messaging entities needed for the submission-intake vertical slice.

**Inventory result (2026-10-24):**

- Namespace: `dealdesk-routing-swe-fn-01`
- Location: Sweden Central
- SKU: Standard
- Provisioning state: Succeeded
- Public network access: Enabled
- Local/SAS authentication: Disabled
- Minimum TLS: 1.2
- Existing queues: None
- Existing topics: None
- Private endpoint: Not supported by the selected Standard tier

**Proposed initial queues:**

- `submission-intake` — orchestrator/API commands for document intake.
- `agent-results` — typed specialist-agent handoff results returned to the orchestrator.
- `human-review` — exceptions and approvals requiring underwriter attention.

Each queue will enable treaty sessions, duplicate detection, expiration dead-lettering, a
five-minute message lock, bounded delivery attempts, and finite message retention. Messages
will contain Blob references and identifiers rather than document bodies.

**Security and observability:**

- Preserve public network access temporarily.
- Preserve disabled local authentication; managed identities and Entra RBAC only.
- Assign the orchestrator identity queue-scoped sender/receiver permissions required for
  routing.
- Send namespace logs and metrics to `law-ama-dealdesk-fn-01`.
- Do not create authorization rules, SAS keys, connection strings, or a private endpoint.

**Submission Intake Agent recommendation:**

- Create a separate `services/submission-intake` Python service and Container App.
- Use a deterministic queue consumer to retrieve Blob references, call Document Intelligence,
  validate the canonical schema, persist state, and control retries.
- Use a Foundry-backed specialist agent only for cognitive classification, normalization,
  missing-data analysis, confidence scoring, and escalation recommendations.
- Do not send binary documents to the model or through Service Bus.

**Approved scope:**

- Minimal three-queue topology.
- `SessionId = treaty_id` ordering.
- Queue-scoped orchestrator RBAC.
- A separate Container App plus Foundry specialist for future Document Intake implementation.

**Status:** Approved; Bicep generated and awaiting validation.

### Service Bus Update Validation

- [x] All validation checks pass
  - [x] Core validation (Azure CLI, authentication, Bicep build, ARM validation, and what-if)
  - [x] Bicep linting
  - [x] Azure Policy validation

---

## 17. Service Bus Deployment Verification

**Deployment:** `ama-dealdesk-servicebus-20261025`  
**Completed:** 2026-10-25T00:10:17+03:00  
**Result:** Succeeded in 1 minute 45 seconds

### Provisioned Messaging

- Namespace `dealdesk-routing-swe-fn-01` remains Standard, zone-redundant, TLS 1.2,
  public-network enabled, and local-auth disabled.
- Queue `submission-intake` is active with treaty sessions, duplicate detection,
  expiration dead-lettering, seven-day TTL, five-minute lock, and five deliveries.
- Queue `agent-results` is active with treaty sessions, duplicate detection,
  expiration dead-lettering, seven-day TTL, five-minute lock, and five deliveries.
- Queue `human-review` is active with treaty sessions, duplicate detection,
  expiration dead-lettering, fourteen-day TTL, five-minute lock, and ten deliveries.
- Diagnostic setting `service-bus-resource-logs` sends all logs and metrics to
  `law-ama-dealdesk-fn-01`.

### Live Role Verification

- Orchestrator principal `506483d6-a0df-4fda-aaed-f10c91f4a902` has Azure Service Bus
  Data Sender on `submission-intake`.
- The same principal has Azure Service Bus Data Receiver on `agent-results`.
- The same principal has Azure Service Bus Data Sender on `human-review`.
- All three assignments are scoped to their individual queues.

### Runtime Verification

- Container App provisioning state: Succeeded.
- Active and ready revision: `aca-ama-dealdesk-fn-swe-01--0000004`.
- Running status: Running.
- Image: `acrdealdeskswe.azurecr.io/treaty-orchestrator:20261024-2210`.
- `SERVICE_BUS_NAMESPACE_FQDN` is
  `dealdesk-routing-swe-fn-01.servicebus.windows.net`.
- Deployment operation failure query returned no failures.
- Public Atlas application endpoint returned HTTP 200.

---

## 18. Submission Intake Agent Update

**Approved architecture:**

- Deploy a separate private Container App in `cae-ama-dealdesk-fn-swe-01`.
- Reuse the private `ama-foundry` project and `gpt-6.1-sol` deployment.
- Trigger from the session-enabled `submission-intake` queue using managed-identity KEDA
  scaling.
- Accept either one to ten individual Blob references or one ZIP Blob reference.
- Limit ZIPs to 100 MB compressed, 200 MB expanded, and ten files.
- Reject encrypted archives, nested archives, path traversal, symbolic links, duplicate
  names, unsupported types, and suspicious compression ratios.
- Use Document Intelligence for deterministic extraction, then Foundry for classification,
  missing-data analysis, contradiction detection, confidence scoring, and review decisions.
- Store extraction and analysis artifacts in Blob Storage and publish compact references to
  `agent-results`.

**Infrastructure scope:**

- Container App `aca-ama-dealdesk-intake-fn-swe-01` with no ingress.
- Dedicated ACR pull identity and registry-scoped `AcrPull`.
- Runtime identity with queue-scoped Receiver/Sender, container-scoped Blob Reader/Contributor,
  Document Intelligence User, and Foundry User roles.
- Private `submissions` and `intake-results` Blob containers.
- Scale range zero to three replicas, one queued message per replica target.

**Preparation evidence:**

- Twelve focused Python tests pass.
- Python compilation and workspace diagnostics report no errors.
- Bicep and Bicep parameter compilation pass.
- ACR Tasks build `dt4` completed successfully.
- Immutable image
  `acrdealdeskswe.azurecr.io/submission-intake:20261025-0025` is available.
- VS Code includes a dedicated submission-intake worker debug configuration.

**Status:** Ready for Validation.

### Container App Replacement Validation

- [x] All validation checks pass
  - [x] Core validation for the main template
  - [x] Core validation for the one-time deletion template
  - [x] Bicep linting
  - [x] Static RBAC and Azure Policy validation

### Container App Replacement Validation Proof

**Validated:** 2026-10-25

| Check | Result |
|-------|--------|
| Main template official validation workflow | `OVERALL: PASS` |
| One-time migration official validation workflow | `OVERALL: PASS` |
| Main template structured what-if | Creates both requested apps; no resource deletion operations |
| Migration structured what-if | Creates one legacy-app-scoped role and one deployment script |
| Bicep lint | Both templates pass with no diagnostics |
| Atlas application build | Pass |
| Submission intake tests | 12 passed |
| Static ACR RBAC review | Both apps use distinct pull identities with registry-scoped `AcrPull` |
| Static migration RBAC review | Temporary Container Apps Contributor is scoped only to the legacy app |

The legacy deletion is intentionally opaque to ARM what-if because it occurs inside the
approved deployment script. The script runs only after the replacement deployment is
verified, retries during RBAC propagation, deletes exactly the legacy app resource ID, and
waits for deletion completion.

### ACR Pull Bootstrap

The deployment checklist requires the new submission intake pull identity and `AcrPull`
assignment to propagate before its Container App attempts the first private image pull. A
phase-one Bicep template will create both pull identities and both registry-scoped assignments.
After live RBAC verification, the validated main template will create the applications.

**Preparation evidence:**

- Bootstrap Bicep and parameters compile.
- Bicep lint passes with no diagnostics.
- ARM resource-group validation succeeds.
- Both role assignments use the ACR resource scope and the built-in `AcrPull` role.

**Status:** Ready for Validation.

#### ACR Pull Bootstrap Validation

- [x] All validation checks pass
  - [x] Core validation
  - [x] Bicep linting
  - [x] Static RBAC and policy validation

**Validation proof:**

- Official validation workflow: `OVERALL: PASS`.
- Bicep and parameter compilation: Pass.
- ARM resource-group validation: Pass.
- Bicep lint: Pass with no diagnostics.
- Static review: Both assignments use built-in `AcrPull` at the ACR resource scope.

### Replacement Deployment Attempt

**Deployment:** `ama-dealdesk-containerapps-rename-20261025`  
**Result:** Failed before the deletion migration.

Azure rejected `aca-ama-dealdesk-submission-intake-01` because Container App names cannot
exceed 32 characters. The requested orchestrator name is valid at exactly 32 characters.
The legacy deletion template was not executed, so `aca-ama-dealdesk-fn-swe-01` has not been
deleted.

**Approved replacement intake name:** `aca-ama-dealdesk-intake-01`

The corrected parameters compile and pass ARM validation. The first deployment attempt
successfully created `aca-ama-dealdesk-orchestrator-01`, which is currently Running. The
legacy app remains Running, and the corrected intake app does not yet exist.

#### Corrected Name Validation

- [x] All validation checks pass
  - [x] Core validation
  - [x] Bicep linting
  - [x] Static RBAC and policy validation

**Validation proof:**

- Official validation workflow: `OVERALL: PASS`.
- Corrected Bicep parameters compile.
- ARM resource-group validation: Pass.
- Bicep lint and static RBAC review remain valid because only the app-name parameter changed.

### Submission Intake Update Validation

- [x] All validation checks pass
  - [x] Core validation (Azure CLI, authentication, Bicep build, ARM validation, and what-if)
  - [x] Bicep linting
  - [x] Azure Policy validation

### Submission Intake Validation Proof

**Validated:** 2026-10-25

| Check | Result |
|-------|--------|
| Official core validation workflow | `OVERALL: PASS` |
| Bicep and parameter compilation | Pass |
| Bicep lint | Pass with no diagnostics |
| ARM resource-group validation | Pass |
| Structured resource-level what-if | 11 creates, no resource deletions |
| Submission intake tests | 12 passed |
| Python workspace diagnostics | No errors |
| Atlas application build | Pass |
| ACR image build | Run `dt4` succeeded |
| Static RBAC review | Pass; all data-plane roles use service or entity scope |
| Policy review | No applicable blocking policy |

The 11 planned creates are the Container App, pull identity, two Blob containers, one ACR
role, two Service Bus roles, two Blob roles, one Document Intelligence role, and one Foundry
role. Existing resources are updated incrementally. The validation helper's textual
property-diff counts are not resource deletion counts; the structured resource-level preview
contains no delete operations.

---

## 19. Container App Naming Replacement

**Requested outcome:**

- Replace the existing orchestrator Container App with
  `aca-ama-dealdesk-orchestrator-01`.
- Provision the submission intake Container App as
  `aca-ama-dealdesk-intake-01`.
- Manage both applications and their ACR pull permissions through Bicep.

**Destructive impact:** The existing orchestrator Container App must be deleted after the
replacement app is healthy because Azure resources cannot be renamed in place. The old
system-assigned identity and its role assignments will also be replaced.

**Live inventory:**

- Existing app: `aca-ama-dealdesk-fn-swe-01`
- State: Succeeded and Running
- Image: `acrdealdeskswe.azurecr.io/treaty-orchestrator:20261024-2210`
- System principal: `506483d6-a0df-4fda-aaed-f10c91f4a902`
- ACR pull identity: `id-ama-dealdesk-orchestrator-pull-fn-swe-01`
- Existing runtime roles: Foundry User and the three queue-scoped Service Bus roles.
- No submission intake Container App exists yet.

**Safe Bicep migration plan:**

1. Update the main Bicep parameters to create
   `aca-ama-dealdesk-orchestrator-01` and
   `aca-ama-dealdesk-intake-01`.
2. Preserve separate user-assigned ACR pull identities and registry-scoped `AcrPull` for both.
3. Deploy the main Bicep template incrementally, creating both new apps before removing the
   current orchestrator.
4. Verify the new orchestrator is ready and running.
5. Run a one-time Bicep migration containing an Azure CLI deployment script. The script uses
   a dedicated user-assigned identity with Container Apps Contributor scoped only to the
   legacy app, then deletes `aca-ama-dealdesk-fn-swe-01`.
6. Verify the old app and its old system-identity role assignments are gone.

This two-deployment approach avoids complete-mode resource-group deletion and avoids giving
the migration identity resource-group-wide permissions.

**Approval:**

- Delete legacy app: Approved.
- Migration method: Scoped one-time Bicep deployment script.
- Subscription: `FNazaret-1-hybrid-1`
  (`58de9d50-47ba-4144-be0e-43aefbfd7a78`).
- Region: Sweden Central.

**Preparation evidence:**

- Main Bicep creates both requested Container App names.
- Existing orchestrator pull identity retains registry-scoped `AcrPull`.
- Submission intake gets its own pull identity and registry-scoped `AcrPull`.
- Main Bicep and parameters compile and pass ARM validation.
- One-time deletion Bicep and parameters compile and pass ARM validation.
- Main structured what-if contains 16 creates and no resource deletions.
- Migration what-if contains only the legacy-app-scoped role assignment and deployment script;
  the script performs the approved deletion at runtime.

### Deployment result

**Deployed:** 2026-10-25

- Main deployment `ama-dealdesk-containerapps-corrected-20261025` succeeded.
- Replacement orchestrator `aca-ama-dealdesk-orchestrator-01` is Running with ready revision
  `aca-ama-dealdesk-orchestrator-01--a3ek7sx` and immutable image
  `acrdealdeskswe.azurecr.io/treaty-orchestrator:20261024-2210`.
- Submission intake `aca-ama-dealdesk-intake-01` is Running with ready revision
  `aca-ama-dealdesk-intake-01--ecd7l77` and immutable image
  `acrdealdeskswe.azurecr.io/submission-intake:20261025-0025`.
- Intake `/live` returned `{"status":"live"}` from its running private replica.
- Orchestrator internal `/health` returned `status=healthy` after successfully invoking
  Foundry model `gpt-6.1-sol`.
- Both pull identities retain only registry-scoped `AcrPull`.
- Both runtime identities have the expected least-privilege Foundry, Service Bus, Blob, and
  Document Intelligence roles.
- Azure Policy forced shared-key access and public network access off on Deployment Scripts
  staging storage. Both deployment-script attempts failed before executing the delete command.
- The user approved direct Azure CLI deletion as the narrowly scoped fallback.
- Legacy app `aca-ama-dealdesk-fn-swe-01` was deleted and confirmed absent.
- The temporary legacy-app-scoped Container Apps Contributor assignment disappeared with the
  legacy app.
- Failed deployment-script and isolated staging-storage resources were deleted and confirmed
  absent.
- Atlas App Service returned HTTP 200 at
  `https://ama-dealdesk-adafc151-cyethmcvhhh9g9f6.swedencentral-01.azurewebsites.net`.

**Status:** Deployed.

### Demo Feedback Update Validation

- [x] All validation checks pass
  - [x] Core validation (Azure CLI, authentication, Bicep build, ARM validation, and what-if)
  - [x] Bicep linting
  - [x] Azure Policy validation

**Validation proof (2026-11-05):**

- Shared Bicep validation helper: Pass.
- Structured `FullResourcePayloads` what-if: zero resource deletions; 45 Modify,
  19 NoChange, 9 Ignore, and 3 Unsupported.
- The helper's human-readable `Delete: 72` count is the known property-line parsing artifact,
  not a resource deletion count.
- Bicep lint: Pass.
- Azure Policy review: three existing Defender-managed assignments; no policy blocker applies
  to this application-only deployment.
- Application validation: 31 Vitest tests, 15 intake-worker tests, ESLint, TypeScript/Vite
  production build, and Node syntax checks all pass.

**Status:** Validated.

### Live Cosmos Workflow Cutover

The user approved replacing live JSON seed lookup with the existing Cosmos
database, preserving JSON Schema validation and private, keyless access.
Use the already-confirmed subscription and Sweden Central resource group.
This is an application/configuration update, not a full infrastructure redeploy.

- Persist validated runtime documents and scenario-scoped source references in
  `atlas-dealdesk/treaty-reference-data`.
- Deploy a new immutable orchestrator image and the built web/API package.
- Grant only the worker's existing managed identity data contributor access
  to this container. Do not loosen networking or local authentication.
- Enable Cosmos only after code validation; never use current seed documents
  or golden outputs as live submission evidence.
- Unsupported AGRAVIS contracts and incomplete extracted information block
  explicitly rather than bypassing validation.

- [x] All validation checks pass
  - [x] Core validation (CLI, authentication, Bicep build, ARM validation, what-if)
  - [x] Bicep linting
  - [x] Azure Policy validation
  - [x] Application, contract, worker, lint and production-build checks

**Deployment verification — 2026-11-09:**

- ACR remote build `dt6` succeeded with tag
  `treaty-orchestrator:cosmos-live-20261109-1558`.
- Worker deployed by immutable image digest
  `sha256:6462b25f74335de4c932e9d096860aff7807fb2ca4999aa4cb1738d2f9f4cf89`.
  Revision `aca-ama-dealdesk-orchestrator-01--0000035` is healthy and ready.
  Startup and `/health` verify Cosmos container access.
- Worker Cosmos assignment `657d07ce-49fb-5479-9e6c-7304cb3ff5a8`
  matches the deterministic IaC UUID and grants only the existing container.
  The web identity retains its pre-existing account-scoped data grant.
- Web deployment `d6bf6d7e-e52b-4474-9d97-d75713c80159` succeeded;
  no broad file cleanup was used.
- Both services persist `DATA_PROVIDER=cosmos` and the endpoint/database/container
  settings. The API was enabled only after the new worker became ready.
- Live `GET /api/health/data` returned
  `{"status":"ready","dataProvider":"cosmos","schemaValidation":true}`.
- Atlas returned HTTP 200 at
  `https://ama-dealdesk-adafc151-cyethmcvhhh9g9f6.swedencentral-01.azurewebsites.net/`.
- Cosmos remains `publicNetworkAccess=Disabled`, `disableLocalAuth=true`.
- No underwriting decisions or existing submission records were changed for
  verification. This verifies the live storage cutover, not successful processing
  of incompatible AGRAVIS contracts or missing normalized intake metadata.

**Status:** Deployed.
