# Atlas Underwriting Workbench

A supervised treaty underwriting workbench with managed-identity submission intake on Azure. Atlas demonstrates how submission intake, exposure reconciliation, deterministic pricing, approved-clause drafting, human approvals, audit evidence, and model-governance controls can appear in one responsive workbench.

The prototype never binds a treaty automatically. Missing facts remain missing, model output is labelled as recommendation-only, and authority exceptions pause for an authenticated human decision.

## Run locally

Requirements: Node.js 22 or later and npm 10 or later.

```powershell
npm install
npm run dev
```

Open the local URL printed by Vite. Useful validation commands:

```powershell
npm run lint
npm test
npm run build
```

For CI build diagnosis, use `npx tsc -b --force` to bypass local incremental
results. The Node/Vite declarations must not import browser-only source types
or React components into `tsconfig.node.json`.

### Value provenance and Decision trail

Dotted-underlined intake, exposure, pricing and clause values open **Where this
number comes from**. Captured evidence includes document locations/excerpts,
engine inputs and versions, actual model/prompt metadata when available, and
trusted human changes. Inputs are clickable to follow the calculation chain.
Missing metadata is displayed as **Source not captured**; a configured deployment
is not evidence that a model ran. Deterministic outputs are labelled accordingly.
New intake analyses record the instruction SHA-256 as the prompt version; an
unreported model version remains absent.

The treaty **Decision trail** shows local event times, actors, before/after,
reasons, governance results and provenance links. Filter by actor/approval or run.
JSON and CSV exports always include the complete captured history across all runs,
regardless of display filters. Verification is computed by the server, not a UI
constant. Imported events are explicitly marked: the chain attests integrity
since capture, not the authenticity of previously uncaptured history.

Review events and values are create-only in the existing Cosmos container under
`review:<treatyId>`. Event hashes chain to a conditionally updated head using one
partition transaction. Blob/local providers retain the same contract with
conditional Blob writes or an exclusive local journal lock. These records are
not removed by submission cleanup or **Reset demo treaty**, which appends
`DemoReset`. They are application-enforced append-only evidence, not a replacement
for storage retention policies, backups or an independently anchored ledger.

Reusing the same documents and UMR creates distinct submission/run identities
under the matching treaty. Provenance refers to the exact captured artifact and
input hashes, not just its UMR. Retries reuse captured events; prior approvals
never authorize another run's terms snapshot. Uncaptured historical sources are
not reconstructed from the current draft. Reviewer reads and human mutations
require an appropriate trusted Easy Auth principal; demo-profile headers cannot
grant that authority.

Read-only review endpoints:
- `GET /api/treaties/{referenceId}/decision-trail`
- `GET /api/treaties/{referenceId}/decision-trail/export?format=json|csv`
- `GET /api/treaties/{referenceId}/provenance?artifactId=...&path=...`
- `GET /api/treaties/{referenceId}/provenance/{valueId}`

### Quote approval, release and binding

On Pricing, confirm **Our line %** and **Lead / Follow** with the quoted rates.
Defaults come from the treaty request and the versioned
`appsettings/authority-matrix.v2026.11.json`; the default does not silently replace
an existing treaty line. Exposure is the sum of layer limits times our line;
premium share uses the confirmed quoted premiums, not technical premiums.

The pricing controls offer **Accept broker's rate (x%)** and **Counter at y%**,
with editable suggested reasons. Every confirmed decision requires a reason.
The live authority preview uses the signed-in user's server-provided matrix
limits and current quote controls; approval always repeats the checks server-side.
The Senior approval card retains the selected decision, reason and all breaches.
By default the demo ends at the Outlook quote draft: review and send it in Outlook.
Set `SHOW_BIND_STEPS=true` **before the frontend build** to reveal firm-order and
bind controls. This visibility flag never grants authority or bypasses server checks.

The lifecycle is `DRAFT` → `PENDING_FOUR_EYES` → `QUOTE_APPROVED` →
`QUOTE_RELEASED` → `FIRM_ORDER_RECEIVED` → `BOUND`. Within authority, a quote
goes directly from draft to approved; rejection returns it to draft with the
reviewer's comment. Approval never binds a treaty.

On the contract screen, **Send quote for approval** records the underwriter's
wording sign-off and asks the configured Senior Underwriter to review the saved
terms snapshot. Open Legal referrals block it. Delegated-authority checks and
authority-breach displays wait until every Legal referral is clear.
**Replace with house standard**
uses the clause-library mapping, preserves the approved wording, records the slip
deviation and adds a broker-query item; it does not send an email. Senior
Underwriter authority never substitutes for Legal authority.
Pricing or terms-validation failures remain visible as binding blockers without
hiding Legal referrals or their mapped house-standard replacements. Binding
stays disabled, with no terms hash or financial totals, until validation succeeds.
Unavailable bind controls offer an explicit retry and do not permit editing.
Bind validation never downgrades the immutable confirmed pricing version pinned
by the Terms request to an older request-scoped pointer. Existing drafts with
that stale pointer recover when reopened, without a reset or resubmission.
Participation and quoted-rate saves update request-, submission- and treaty-scoped
pricing pointers together.

The server recomputes authority, hashes, Legal clearance and the GOV-002/GOV-011
release rules on each lifecycle action. A programme line above EUR 50m or quoted/technical below 0.95
creates a hashed, pending four-eyes request for the first configured independent
Senior Underwriter (configuration order determines routing when several exist).
Agents and service identities cannot quote or bind. The approver lands on
**Quote awaiting approval** (`/approvals`), sees the saved read-only contract and must
provide an approval or rejection comment. Self-approval and client-supplied roles
are rejected. Changed terms void a pending approval and require a new request.
The Senior Underwriter cannot edit pricing/terms or bind, even with both human roles.
The configured authority is EUR-only; other contract currencies block binding
rather than comparing unconverted amounts with an EUR limit.

**Send quote to broker** opens an editable message generated from the approved
snapshot, including layer terms, line, deviations, subjectivities and quote dates.
Default validity/firm-order windows are configured in `appsettings/quote-policy.json`
and pinned to the snapshot. The broker recipient comes from the source submission;
missing addresses must be entered rather than invented. **Create Outlook draft**
reuses Easy Auth's delegated token and Graph `POST /me/messages` with
`Mail.ReadWrite`, never `Mail.Send`. It records the Outlook ID/link and
`QuoteReleased`, then displays the saved draft link; the human sends it in Outlook.
A PDF may be selected for attachment; files above 3 MB are skipped with a note.
Clipboard fallback is explicitly audited with channel `clipboard`.
Conditional durable reservations prevent duplicate drafts, including concurrent
requests. An unconfirmed Graph outcome remains locked: check Outlook before retrying.

**Record firm order** captures the date, broker reference, final line and layer
rates separately from the approved snapshot. Only the underwriter can then
**Bind (write line)**. An unchanged order binds without further approval;
changed terms within authority may bind, but changed terms above authority return
409 and offer **Send for re-approval**. Every decision retains user UPN, role,
timestamp and terms hash. The contract/PDF/Word shows DRAFT, QUOTED or BOUND and
the separate request, approval, release, firm-order and binding identities.

**Required Entra setup:** the existing `Underwriter.Write` app role maps to
canonical `Underwriter` authority, and `Underwriter.Approve` maps to
`SeniorUnderwriter`. The server normalizes these trusted Easy Auth claims through
`appsettings/entra-role-mappings.v2026.11.json`; no additional Entra role or
assignment change is required. The earlier `UnderWriter.Approve` spelling and
canonical `Underwriter` / `SeniorUnderwriter` claims remain supported.
Supervisor-only accounts cannot edit pricing or terms, and read-only or absent
role claims do not grant underwriting authority. Sign out and in after changing
Entra role assignments to refresh the role claims.
Easy Auth must authenticate the request and supply `X-MS-CLIENT-PRINCIPAL`.
Names, UPNs and acting roles come from that principal, not the demo profile
selector or routing configuration. The demo password never grants bind authority.
No tenant role assignments are performed by loading this configuration.
Profile photos are presentation-only settings in `appsettings/organization.json`;
Kian uses `/images/kian-photo.jpg`. Configured names and photos never grant roles,
and the header continues to use the signed-in principal's display name.

With `DEMO_MODE=true`, the configured reset administrator can choose **Reset demo
treaty** from the user/profile menu while viewing a configured demo treaty.
The action requires confirmation and refreshes the current workspace. Reset returns the lifecycle to
`DRAFT`, restores replaced non-standard clauses and their Legal referrals, voids
pending requests and records an audit event. It also creates a new pricing-result
revision with undecided layers and no Terms handoff, so either pricing path can be
rehearsed again without reusing approval. Previous pricing and audit history remain.
Regenerated terms drafts are scoped to their immutable request, so repeated
rehearsals cannot overwrite an earlier draft or reuse its document identity.
It does not add
an administrator app role or remove the approval history. Bind state, snapshots
and audit-outbox events use Cosmos transactional batches in Cosmos mode, Blob
ETag journals in Blob-only mode, or atomic local journals for the JSON provider.
Governance seed ownership belongs to Charlotte; Kian is the Senior reviewer.
The deliberately unauthorized review remains an Underwriter negative golden case.
Legacy v1.12.0 records migrate atomically to v1.13.0 on access. Legacy demo binds
become quote approvals, not underwriter binds; non-demo bound records remain bound.
Historical events are preserved, with a corrective `QuoteLifecycleMigrated` event.

Focused checks:
```powershell
npx vitest run server\bind-workflow.test.ts server\bind-api.test.ts src\bind\ApprovalsView.test.tsx src\terms\ContractFinalizationView.test.tsx src\terms\contractExport.test.ts --maxWorkers 1
npm run contracts:check
npx tsc -b --force
```

### Draft broker queries

On screen 1, choose **Draft Email** in the **Continue to Exposure Reconstruction?**
confirmation to draft a query without starting reconstruction. It is also
available under **Document processing issues** (the bell) as **Draft broker query**.
The intake issue list scrolls independently of the email editor; draft actions
remain visible directly below the email editor in the right-hand pane.
Review the first ten intake issues and their source warnings,
uncheck unwanted requests, and edit To, optional Cc, Subject and the plain-text
Body. Only **Ask broker** issues enter the numbered list. Changing the selection
is local; replacing a manually edited body requires confirmation. Addresses
must be plain email addresses, separated by commas or semicolons.
The greeting uses the received email sender's first name, not the broker company.
Browser uploads without sender metadata use a neutral greeting instead.
Draft preparation does not call an AI model. Each source warning remains a
separate item, including repeated warnings across files. The issue list and email
are limited to the first ten items in the existing request-category order. When
more items exist, the email says these are the first items to be addressed,
without a separate limit notice. Omitted items do not enter the email.
Existing deterministic rules keep underwriting
judgements and informational notes out of the email. Missing broker facts remain
requests even when their warnings mention vulnerability. Questions use the
source text rather than an AI summary.

The **Copy to clipboard** icon works without Microsoft Graph. **Create Outlook draft**
only saves to the signed-in user's Drafts folder; Atlas has no email-sending
operation. The resulting **Open in Outlook** link opens the saved draft.
After creation it replaces the primary Create button. The saved receipt is
remembered per submission and signed-in Entra user, including after closing
and reopening the modal. **Create another draft** requires confirmation and
keeps the existing draft. Editing the preview never updates a saved Outlook
draft. Creation is disabled in flight; conditional storage writes also prevent
concurrent or repeated requests from creating unintended duplicates.
If Graph's outcome is uncertain, further creation is blocked rather than
silently retrying; check Outlook Drafts and resolve the pending receipt before
retrying.
Copy and draft creation record actor, submission, UMR, selected issue IDs,
recipients and timestamps; creation also records the Graph message ID.
Email bodies and access tokens are not included in audit or telemetry.

Server settings:

| Setting | Purpose |
| --- | --- |
| `ATLAS_COMPANY_NAME` | Sign-off company; defaults to the existing organization configuration. Bicep exposes `atlasCompanyName`. |
| `ATLAS_GRAPH_DRAFTS` | Defaults to enabled in production; `false` hides Outlook creation while retaining Copy. |
| `ATLAS_DEV_USER` | Optional local display-name fallback. Outlook drafts are always disabled outside production. |

Bicep supplies the draft settings to App Service. Code-only GitHub releases do
not apply infrastructure: configure these app settings separately for an
already-provisioned app. Broker-query drafting needs no model configuration;
analysis settings used by other workflows remain unchanged. Prepared issues
are cached in submission storage by submission and warnings hash, using a new
cache version so previous AI summaries are not reused. Selections, dates and
user sign-offs are not cached. Source text remains untrusted data. Response-by dates use the
browser's IANA time zone and the real clock: two business days before quote
deadline, clamped to at least the next business day (weekends, not public
holidays). Missing or already-passed deadlines are called out for review.

#### Entra and Easy Auth configuration for Outlook

Configure the **existing App Service web app registration**, not the worker
managed identity:

1. Add Microsoft Graph **delegated `Mail.ReadWrite`** and grant tenant admin
   consent under your tenant's consent policy. No email-sending permission is
   needed or requested.
2. Keep the Web redirect URI
   `https://<app-host>/.auth/login/aad/callback`. Create a confidential-client
   secret, store its **value** in a protected App Service setting or Key Vault
   reference, and set AuthV2
   `identityProviders.azureActiveDirectory.registration.clientSecretSettingName`
   to that setting's name. Do not commit the secret.
3. Enable AuthV2 `login.tokenStore.enabled`. Preserve the existing registration,
   issuer, allowed token audiences, and allowed applications (browser app,
   Logic App and GitHub deployment identity).
4. Merge the following scope parameter into
   `identityProviders.azureActiveDirectory.login.loginParameters`, preserving
   unrelated login parameters:

   ```json
   ["scope=openid profile email offline_access https://graph.microsoft.com/Mail.ReadWrite"]
   ```

5. Sign out and sign in again after consent/scope changes. Easy Auth must inject
   `X-MS-CLIENT-PRINCIPAL` and the delegated Graph
   `X-MS-TOKEN-AAD-ACCESS-TOKEN`; only the server reads that token. An expired
   token triggers one browser `GET /.auth/refresh` and one retry. Missing tokens,
   failed refresh or denied Graph access hide Outlook creation with a reason;
   Copy remains available. The user must have an Exchange Online mailbox.

API: `POST /api/submissions/:id/broker-query/draft` takes `{timeZone}`.
`POST .../outlook-draft` takes edited `{to,cc,subject,body,warningsHash,issueIds}`.
Only a confirmed additional draft includes `previousDraftId` matching the
latest saved receipt; otherwise the existing receipt is returned.
`POST .../copied` records `{to,cc,warningsHash,issueIds}` after a successful
clipboard write. If intake warnings change during review, reopen the query.
These routes retain the application's submission-access checks.

Focused checks: `npx vitest run server/broker-query.test.mjs
server/broker-query.integration.test.mjs src/submission/BrokerQueryDialog.test.tsx
src/submission/brokerQueryService.test.ts`.

### Broker relationship via Work IQ

The submission view and live treaty workspace include an independently loading
**Broker relationship** panel. `GET /api/submissions/{id}/broker-context` requires
a trusted Easy Auth human identity, an Underwriter or SeniorUnderwriter role,
and existing access to the submission. Demo profiles and service identities
cannot authorize it. The temporary administrator diagnostic was removed after
successful deployed token redemption and tool discovery as Charlotte.

The backend redeems the signed-in user's injected refresh token with MSAL using
the same app registration and existing
`MICROSOFT_PROVIDER_AUTHENTICATION_SECRET`. It discovers the Work IQ input
schemas at runtime and calls only `fetch` and `retrieve`. Each MCP request,
including streamed response reading, has an 8-second timeout. Broker email
statistics cover the last 12 months and stop at 100 (`100+` in the panel),
without `$skip` or `$skiptoken`. Sparse grounding is searched separately for
broker email and internal Teams messages/meetings.

The existing Azure OpenAI analysis deployment receives sanitized, untrusted
grounding and returns at most six cited bullets. Source metadata enforces
**Broker** versus **Internal** attribution; Teams/meeting sources cannot be
labelled Broker. Protected sources and known broker-involved
Teams/meeting sources are excluded. Empty results show
"No prior correspondence or internal discussion found".
For this demo, email relevance comes from the broker/cedent/treaty-scoped Work IQ
query; optional sender/recipient metadata is not an additional email veto.
No extra per-message verification fetches are required.

The last successful summary and source metadata are persisted in the existing
Cosmos workflow container (or submission blob store for the non-Cosmos provider).
Cache keys include submission, tenant and user; changed broker/cedent/treaty
metadata invalidates the cached basis. Errors return the isolated cached result
with an "as of" time, or "Context unavailable" without blocking the page.
Raw email/chat text and tokens are never cached or logged. Operational logs
contain only tool name, status, duration and result count.
Unavailable API responses include a safe error code/stage, not upstream content.
An active Easy Auth session may outlive its stored ID token: that token supplies
identity metadata only, while Entra validates delegated refresh-token redemption.
Fresh responses also include count-only `retrieval` metadata: hits per search,
accepted sources and exclusion counts. These counts contain no correspondence
and are not persisted. Rejected retrieval hits are an unavailable-context error,
not evidence of no correspondence. Sparse fallback retains initial hits; an
empty search with a positive email count is explicitly distinguished in the panel.

GitHub Actions supplies `WORKIQ_ENDPOINT=https://workiq.svc.cloud.microsoft/mcp`
and `WORKIQ_SCOPE=api://workiq.svc.cloud.microsoft/WorkIQAgent.Ask`.
Explicit MSAL scopes are the Work IQ scope and `offline_access`; MSAL also
adds `openid` and `profile`. The existing Graph token and Easy Auth login
parameters are not modified. No token exchange runs from intake or a background job.

**Known gaps / post-demo:** the existing confidential-client secret remains in
its current App Service setting, not a Key Vault reference, by explicit request.
No tenant, consent, billing, Easy Auth or Logic App changes are required.

### HOME market pulse via Web IQ

HOME independently loads **Market pulse: Swiss reinsurance** from
`GET /api/market-news`, using the same authenticated session as the dashboard.
It never sends dashboard, submission, cedent, broker or treaty fields to Web IQ.
The endpoint accepts no query parameters or mutations. Search queries come only
from `WEBIQ_NEWS_QUERIES`, a JSON array of 1–8 fixed public queries; interpolation
placeholders are rejected. Defaults are `Swiss reinsurance`,
`reinsurance renewals January 2027`, `European natural catastrophe insured losses`
and `FINMA insurance`.

The backend uses the documented News Search REST API directly, with no new SDK
or Node runtime requirement and no runtime upgrade. Each query requests at most
five passages with `freshness: "month"`, `language: "en"` and `region: "CH"`.
Web IQ filters by discovery date, with a documented 12-hour tolerance; displayed
dates use article update time, falling back to crawl time. Results are
de-duplicated by canonical URL (ignoring fragments and tracking parameters) and
the six most recent are retained.

Only sanitized headlines and passages go to the existing
`AZURE_OPENAI_ANALYSIS_ENDPOINT` / `FOUNDRY_MODEL_DEPLOYMENT_NAME` deployment.
The model must return three own-words underwriting implications; instruction-like
source lines are stripped and long quotes/verbatim spans are rejected. News
requests time out after eight seconds; model requests after twenty seconds.
Logs contain only the configured query (or null for cache failures), status,
duration and result count, never credentials, article passages or model input.

The existing Cosmos workflow container stores one summary/metadata record,
with blob storage as the non-Cosmos alternative. A conditional ETag write
claims a refresh before searching, enforcing a six-hour interval across
instances, restarts and failed attempts. It preserves the previous successful
summary on failure; no passage or article body is persisted. HOME displays the
retrieval time, or **Market news unavailable** without blocking the queue.
After correcting configuration following a failed first attempt, the next
refresh remains subject to that six-hour interval.

**One-time resource/authentication setup:**

1. Connect the existing Web IQ resource in the
   [Web IQ Developer Portal](https://webiq.microsoft.ai/profiles) to obtain its
   Web IQ AppID. This is not the Entra application/client ID.
2. Prefer the App Service managed identity, requesting
   `https://api.microsoft.ai/.default`. Web IQ requires an authorized Entra
   client-ID binding on its profile; verify that the resource accepts the
   managed identity before relying on this mode. If needed, set `WEBIQ_APP_ID`
   to select the bound Web IQ profile. No app-registration, Easy Auth or
   delegated Graph permission change is required by this feature.
3. If managed identity is not supported for the resource, create a Web IQ
   API key in that portal and store it as a **new** Key Vault secret. Grant
   the App Service managed identity **Key Vault Secrets User** on the vault
   (or equivalent secret-get access under its existing permission model).
   Add only `WEBIQ_API_KEY` as an App Service Key Vault reference:
   `@Microsoft.KeyVault(SecretUri=https://<vault>.vault.azure.net/secrets/<new-secret>/)`.
   A configured key selects key authentication and omits the Entra-only APPID
   parameter. Never put the key in source control, the frontend, or CI output.
   Leave `MICROSOFT_PROVIDER_AUTHENTICATION_SECRET` exactly as it is.
4. Optionally add `WEBIQ_NEWS_QUERIES` as an App Service setting. The defaults
   work without it. Redeploy application code through the existing GitHub
   Actions workflow; this change does not provision resources or modify
   authentication settings.

Checks: `npx vitest run server/market-news.test.mjs server/market-news.live.test.mjs
src/home/MarketNewsPanel.test.tsx src/home/dashboard.test.tsx`.
The live integration test is skipped unless `WEBIQ_LIVE_TEST=1`; it uses the
configured key or available Azure credential and requires a successful news
response with at least one article. Do not print or commit an API key to run it.

Focused checks: `npx vitest run server/workiq.test.mjs
server/broker-context.test.mjs src/submission/BrokerRelationshipPanel.test.tsx`.
The read-only live suite `server/workiq.live.test.mjs` is skipped unless
`WORKIQ_LIVE_TEST=1`. Supply a short-lived delegated
`WORKIQ_TEST_ACCESS_TOKEN` securely in the test process environment; do not put it
in source, command history or logs. It discovers `fetch`/`retrieve`, retrieves
Email and Teams/Meetings separately (empty results pass), and verifies a
metadata-only `/me/messages` fetch returns 200. It never sends mail or messages.

### Presentation

Open [the HTML deck](docs/atlas-reinsurance-story.html) directly in a browser.
It also publishes at `/slides/` on the workbench hostname through the normal
GitHub Actions web deployment. `npm run build` packages the deck and only its
referenced images and Nordmarsch introduction video into `dist/slides/`;
the source remains directly viewable without a build. Use arrow keys for
slide/build navigation and `F` for fullscreen. The main counter excludes the
recorded-demo backup, which is reachable by the right arrow after Questions.
The animated company network reads its logo URLs from image preload links in
the deck head, so packaging and deployment checks include dynamically rendered
logos as well as static images.

The presentation and its media are public to anyone with the link. Deployment
preserves existing Easy Auth settings and exempts only the `/slides` and
`/presentation` route trees;
the workbench and API remain protected. Missing slide assets return 404, not the
workbench SPA, and video requests support byte ranges for playback and seeking.
The deck and media revalidate on each request so updates do not remain cached
for a year. Deployment checks load the deck and media without an access token
and verify a video byte range. The recorded-demo backup is still a placeholder,
not a published demo recording.
After updating Easy Auth, deployment allows up to two minutes for public-path
exclusions to propagate; login redirects are never followed or accepted as a
successful slide check.

Append `?placeholders=1` to the HTML file URL to open the development-only
placeholder inventory, grouped by slide. Amber TBC labels deliberately mark
unverified claims; diagram notes are included in the inventory.

The evaluation slide reports five exact comparison groups for one Weserstein
reference treaty, not measured production performance. Reproduce them with:

```powershell
Set-Location sample-documents\nordmarsch-inputs\nordmarsch-seed-data
uv run --project ..\..\..\services\orchestrator\src\orchestrator python run_golden_checks.py
```

Focused presentation regressions: `npm test -- atlas-reinsurance-story.test.mjs --maxWorkers=1`.

### GitHub deployment target

The main-branch GitHub Actions workflow deploys to subscription
`ce7a58d1-520e-4caa-9d50-a91a2b6d9066` in tenant
`33b4c8cd-cf87-4722-91c2-a7c23b67b41d`, resource group
`rg-ama-2027`.
It uses OIDC with repository variables `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`
and `AZURE_SUBSCRIPTION_ID`, not the previous tenant's App Service secrets.
The deployment identity is `id-atlas-github-ce7a58d1`, federated only to
`francisnazareth/ama-dealdesk` on `main`; Bicep grants resource-scoped
Website Contributor, Container Apps Contributor and AcrPush permissions.
The workflow checks the logged-in tenant/subscription before Azure writes.
GitHub uses immutable IDs in its OIDC subject:
`repo:francisnazareth@73844173/ama-dealdesk@1431364368:ref:refs/heads/main`.
The bootstrap Bicep and the identity's `github-main` credential must match that
exact subject, issuer `https://token.actions.githubusercontent.com` and audience
`api://AzureADTokenExchange`. Confirm the current prefix using
`gh api repos/francisnazareth/ama-dealdesk/actions/oidc/customization/sub`
before changing these values; do not broaden the trust or disable immutable IDs.

The web target is `atlas-workbench-ce7a58d1`, registry `acratlasce7a58d1`,
and workers `aca-atlas-intake-ce7a58d1` and
`aca-atlas-orchestrator-ce7a58d1`. The deployment package includes the
create-only reference importer and all three scenario seeds because the
package validates them offline and retains the explicit maintenance command.
Before deploying application code or updating workers, GitHub Actions runs the Bicep-provisioned
`job-atlas-reference-import` Container Apps job. The job uses its own managed
identity, restricted to ACR pulls and the Cosmos reference container, and runs
inside the existing VNet-connected environment so the Cosmos firewall stays
closed. It runs the existing create-only importer with `--verify` for all three
scenarios; repeat deployments verify matching records without overwriting them.
Failed or timed-out initialization stops the release before application deployment.
Normal App Service startup is `npm start`; the workflow enforces it and the
new-tenant parameters leave `initializeReferenceDataOnStartup=false`.
Do not run the importer on every web restart: changed immutable source inputs
correctly fail import, which would otherwise prevent the server from starting
and leave the deployment smoke check returning HTTP 503. For a fresh environment,
apply the main Bicep template and then deploy code through GitHub Actions;
reference initialization is automatic, with no SSH/import step. Existing
environments need the updated Bicep applied once to provision the job and its roles.
For an existing environment, the standalone
`infra/modules/reference-import.bicep` module can provision only this job and its
roles, without redeploying the app, workers, models or mailbox workflow.
No additional importer image is needed before Bicep provisioning: the workflow
supplies its tested image when starting each execution. Unchanged reference inputs
reuse the image from the last successful release. Execution overrides preserve
the full job template, including its managed-identity and Cosmos environment.
Refresh changed canonical references only
through the reviewed maintenance procedure below, never as an automatic repair.
Existing old-tenant resources and secrets are not deleted or changed.

The workflow reads only the five non-secret Search/OpenAI settings from App
Service, validates them through the worker's `SearchSettings`, and supplies them
with the intake image update. A valid OpenAI `/openai/v1` URL is normalized to
the resource root for the Azure SDK. Missing required settings stop the workflow
before application deployment; optional index/dimension settings default to
`atlas-submissions` and `1536`. The shared underwriter directory is included in
the deployment package because the backend imports it at runtime.

For a new environment, set `searchIntegration` in the Bicep parameters to the
Search service name to create, embedding account/deployment, index and dimensions.
[`infra/main.new-tenant.bicepparam`](infra/main.new-tenant.bicepparam) contains
the fresh **Switzerland North** target values. [`infra/main.bicep`](infra/main.bicep) automatically
sets the five settings on **both App Service and the intake worker** and creates:

- A **Standard** Search service with one replica and one partition, free-tier
  semantic search, **public network access disabled**, and **local/API-key
  authentication disabled**.
- Worker: **Search Service Contributor**, **Search Index Data Contributor**,
  and **Cognitive Services OpenAI User**.
- App Service: **Search Index Data Contributor** (read/search plus the later
  immediate email-indexing path) and **Cognitive Services OpenAI User**.
- Search private endpoint in `snet-pe`, the `privatelink.search.windows.net`
  DNS zone, its VNet link, and an endpoint DNS zone group that manages the A record.
  App Service and the intake worker wait for this DNS setup before provisioning.

All grants are scoped to the respective Search or embedding resource; there are
no subscription-wide Search grants or Search API keys. When the embedding
account is the Foundry account created by this template, Bicep also creates the
`text-embedding-3-small` version `1` deployment with the configured deployment
name, `searchEmbeddingModelSkuName` (regional `Standard` by default) and
`searchEmbeddingModelCapacity` (default 120).
A separate embedding account/deployment, if selected, must be provisioned first.
Empty `searchIntegration.serviceName` leaves the legacy template's Search
integration disabled. The legacy `main.bicepparam` remains Sweden Central.

Fresh deployments create `pe-<search-service>` (including its connection and
custom `-nic` name), the Search private DNS zone and `<vnet>-link`; the fresh
parameter file does not reference previously provisioned endpoints or DNS links.
Keep `AZURE_SEARCH_ENDPOINT` on the normal
`https://<search-service>.search.windows.net` hostname; private DNS selects the
endpoint IP. Validate DNS and authenticated Search access from both runtimes.
Local maintenance and Search Explorer also need private-network connectivity
after public access is disabled.

Bicep provisioning and code deployment remain separate: this GitHub workflow
does **not** apply Bicep or overwrite live role assignments. The roles above are
created when Bicep is deployed to a new environment by an appropriately authorized
infrastructure identity. On worker startup, `EnsureIndex()` creates/updates the
index idempotently; the standalone CLI is documented in the
[`submission-intake README`](services/submission-intake/README.md).

#### Fresh Caldova deployment in Sweden Central

The fresh profile targets Caldova subscription
`ce7a58d1-520e-4caa-9d50-a91a2b6d9066`, resource group
`rg-ama-2027`. All regional resources are in `swedencentral`.

These are preparation steps, not approval to delete or deploy resources:

1. Back up uploaded documents, Cosmos records, reference data and required
   configuration before deleting a resource group. Deletion is irreversible for
   some resources; some globally unique names may remain reserved or
   soft-deleted. Confirm name availability before recreating them.
2. Create the target resource group in `swedencentral`. Apply
   [`fresh-environment-bootstrap.bicep`](infra/fresh-environment-bootstrap.bicep)
   with its matching parameter file first. It creates the registry, GitHub OIDC
   identity/federation, pull identities and their registry grants.
3. Build and push both real worker images to the new registry through the
   approved image-publishing process. Set `ATLAS_IMAGE_TAG` to their common,
   immutable tag before compiling/deploying `main.new-tenant.bicepparam`; old
   bootstrap tags will not exist after deleting the registry. A bootstrap
   operator needs registry push access; the main template adds the normal
   GitHub deployment grants. Update the GitHub OIDC client ID after the identity
   is recreated. Do not start the normal app-deployment workflow before its
   target services and Search settings exist.
4. Supply `ATLAS_INTAKE_KEY` securely and apply
   [`main.bicep`](infra/main.bicep) with
   [`main.new-tenant.bicepparam`](infra/main.new-tenant.bicepparam). This creates
   Search, private endpoints/DNS, app/worker identities and scoped Search RBAC,
   as well as the other resources declared by the template. The bootstrap
   GitHub identity is intentionally referenced rather than created twice.
5. Authorize the newly created Office 365 connector interactively, deploy the
   application through GitHub Actions, and explicitly import/verify reference
   data from a network that can reach the private services. Verify private DNS
   and managed-identity Search queries/index writes from both runtimes.

The fresh profile puts all regional resources in **Sweden Central**, including
App Service, its VNet/subnet, application workers, data services, Search, private
endpoints, Foundry and its project/model deployments. The original model
identities and versions are unchanged. `foundryLocation` defaults to `location`
for other profiles.

| Purpose | Model / version | Deployment SKU |
| --- | --- | --- |
| Analysis | `gpt-6.1-sol` / `2026-09-29` | `DataZoneStandard` |
| Search embeddings | `text-embedding-3-small` / `1` | `DataZoneStandard` |
| Drive voice | `gpt-realtime-2.1` / `2026-07-07` | `DataZoneStandard` |

The fresh profile supplies `voiceIntegration` with the original realtime model
and `byom-azure-openai-realtime` profile; it does not substitute GPT-4.1.
The selected Swedish model versions list DataZone Standard rather than regional
Standard, so all three use that non-global SKU.
An empty `voiceIntegration.deploymentName` leaves legacy voice settings
unmanaged. Speech recognition/synthesis processing has its own scope; a
regional language model alone does not establish Swiss-only audio processing.

Prefer regional `Standard` when the selected model/region supports it, otherwise
use `DataZoneStandard`; do not change the model just to move its account. Re-check
quota and platform capacity before deployment. Soft-deleted Foundry accounts
can continue to consume model quota; do not assume resource-group deletion
immediately releases it.

Bicep accepts only `Standard` or `DataZoneStandard` for the analysis deployment:
there is no global fallback. Both parameter profiles select `DataZoneStandard`
for analysis; the legacy profile still targets Sweden Central. Regional Standard
keeps processing within the selected Azure geography; DataZone Standard allows
processing across Microsoft's specified data zone, **not Switzerland only**.
See Microsoft's [deployment types and processing locations](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/deployment-types).
Office 365 consent, worker images, application code and data restoration are not
recreated by a Bicep resource declaration.

### Logic App email intake

The Search pipeline implementation reads documents concurrently, builds a deterministic
SubmissionBrief alongside embedding/indexing, and continues the existing agent
pipeline without waiting for Search. Readiness events are ordered
`submission.ready` then `submission.searchReady`; Search failures add a timeline
entry but do not fail intake. Email text is indexed immediately through a separate
durable job. See the [pipeline configuration, permissions and APIs](services/submission-intake/README.md#azure-ai-search-pipeline).
Both App Service and the intake worker require the five Search/OpenAI settings
shown in `.env.example`, Search Index Data Contributor, and embedding access.
The worker additionally needs Search Service Contributor for index bootstrap.
Application deployment remains through GitHub Actions; the workflow does not
apply Bicep or change live role assignments.
Deploy the updated application before expecting the new endpoints and events;
creating the index alone does not index submissions.

### Change-aware CI and application releases

Two workflows separate validation/build from deployment:

- **Atlas CI** (`.github/workflows/ci.yml`) runs on main pushes and pull requests.
  Workbench-only changes run frontend tests, lint, type-check/build and web
  packaging, without Python tests or container builds. Backend Node changes run
  the full Node test suite. Affected Python service tests/scenarios and image
  builds run in parallel, with uv and per-image Docker layer caches.
  The web job restores cached intake Python dependencies because two existing
  React/voice integration tests generate offline fixtures from native documents;
  this does not run the Python service test suites or build their images.
- **Deploy Atlas** (`.github/workflows/main_ama-dealdesk-adafc151.yml`) accepts only
  successful same-repository main CI runs, checks out that exact commit, downloads
  its tested web archive from the existing private ACR, and updates only changed components. It never rebuilds
  application artifacts or reruns unit tests. PR runs cannot deploy or push images.
- Shared contracts, package manifests, CI configuration and unknown runtime paths
  trigger broad validation. Seed changes rebuild the consumers and importer.
  Documentation-only changes do not deploy the application; infrastructure-only
  changes validate without provisioning Azure.
- Main compares changes with the last successful release's `release-state:main`
  metadata image in ACR, not just the previous commit. Failed/cancelled releases therefore
  remain included in the next release. First migration, missing baseline
  state, or a manual CI dispatch deliberately validates and builds everything.
- Every application release retains reference initialization/read-back and
  authenticated health/contracts/data/Drive checks. A successful release records
  its exact component image tags for reuse. Releases are serialized and superseded
  commits are skipped. To redeploy the same tested artifacts, rerun **Deploy
  Atlas**, rather than rerunning CI. Tested archives and CI plans use commit-SHA
  tags in ACR (`web-package` and `ci-plan`); no GitHub artifact-storage allowance
  is required. Docker build-record uploads are disabled for the same reason.
  Preserve `release-state:main` and its referenced component images during registry
  maintenance. Pull requests cannot read or write private registry artifacts.

Deployment packaging validates actual backend imports, not just syntax, so
missing runtime JSON/assets fail before release. The post-deployment smoke check
allows up to five minutes for App Service cold-start recovery (HTTP 503), while
still requiring healthy API/data responses, the expected contract registry and
the demo route. Permanent HTTP errors and unexpected payloads fail explicitly.
When Easy Auth is enabled and required, the workflow preserves its existing
allowed-client applications and adds the GitHub deployment identity if needed.
It reads AuthV2 through the ARM API directly, avoiding AuthV1/AuthV2 CLI-extension
differences between local machines and GitHub runners.
It obtains a short-lived token for the configured Entra audience using its OIDC
login, masks the token in Actions, and authenticates all four checks over HTTPS.
Login redirects fail rather than being mistaken for a healthy application.
No anonymous exceptions, client secrets or changes to browser/Logic App access
are required.

### In-car Atlas voice: Voice Live relay and drive experience

The existing map and email read-out are preserved. The drive voice overlay uses
the server-only `@azure/ai-voicelive` SDK relay at
`/api/voice/ws?submissionId=SUB-...`. No Foundry hosted-agent endpoint is used,
and the browser never connects directly to Azure.

Open `/drive`, sign in to Atlas first, and tap **Start drive** once to enable
browser audio. When the car finishes reading the email, say **Open Atlas**
(also accepts **Hey Car Play, open Atlas** and **open at last**). Wake listening
pauses during the mail read-out and the Atlas session. Browser speech recognition
may require its own online service and microphone permission; if unavailable,
use **A** or the small microphone button. **Space** after the mail read-out
also opens Atlas. `?wake=auto` opens it once, 1.5 seconds after each read-out.
`?submissionId=SUB-...` pins presenter-triggered sessions; a real email's
submission ID takes precedence. Without either, the relay selects the latest
accessible submission.

The overlay shows live captions, file readiness and an audio-reactive orb.
Microphone capture uses an AudioWorklet to resample to 24 kHz mono PCM16 in
40 ms frames. Playback buffers are scheduled back-to-back and cleared on
barge-in. Say **that's all** for the exact farewell; **Escape** or **X** requests
a polite ending, and a second press closes immediately. The overlay waits for
farewell playback, returns to the map and shows a four-second desk-ready toast.
Connection/microphone failures release the microphone, display an unavailable
message for three seconds, then restore wake listening. Reset (**R**) or leaving
the page stops capture/playback and closes the socket. The map and mail reader
still work without Voice Live. Use HTTPS (or localhost) for browser microphone
and AudioWorklet support. The same relay is wired into `npm run dev`.

Configure App Service settings before enabling the relay:

| Setting | Value |
| --- | --- |
| `VOICELIVE_ENDPOINT` | Foundry resource root, HTTPS or WSS, e.g. `https://your-resource.services.ai.azure.com` |
| `VOICELIVE_API_VERSION` | Supported service version, e.g. `2026-01-01-preview` |
| `VOICELIVE_MODEL` | Defaults to `gpt-realtime-2.1`; must be your BYOM deployment |
| `VOICELIVE_PROFILE` | Defaults to `byom-azure-openai-realtime` |
| `VOICELIVE_VOICE` | Defaults to `en-GB-SoniaNeural` |
| `ATLAS_APP_URL` | Allowed application origin; defaults to `https://WEBSITE_HOSTNAME` in App Service |
| `DEMO_MODE` | `true`, as for the existing drive demo |

Endpoint and API version are required together. With neither set, Atlas still
starts normally and the voice route returns 503. Partial/invalid configuration
fails startup explicitly. Localhost origins are also allowed. Authentication is
`DefaultAzureCredential` with managed identity/Azure CLI, first using
`https://ai.azure.com/.default`, then the Cognitive Services scope only after a
minted token is rejected. No key or Azure token reaches the browser. The caller
needs Voice Live/model access on the configured Foundry resource. App Service
WebSockets must be enabled, and its identity needs the existing Blob,
embedding and Search data-plane permissions.

After upgrade, send the existing Atlas demo session within five seconds:
`{"type":"authenticate","session":"<serialized Atlas demo session>"}`.
This uses the same demo authentication as the submission event socket, not a
production identity/security boundary. After the `greeting` state, send binary
24 kHz mono PCM16 (normally 40 ms frames; maximum one second per message).
For testing, send a user-only `conversation.item.create` with one `input_text`
part, followed by `{"type":"response.create"}`. Client instructions, tool
outputs and arbitrary upstream protocol events are rejected.

Atlas introduces itself once when a call connects. Follow-up answers and
submission-readiness updates do not repeat the introduction. A new call gets
a fresh introduction.

The relay returns binary PCM16 and small `state`, `readiness`, `user_transcript`,
`assistant_transcript`, `tool_called`, `stop_playback`, `closing` and `error`
JSON events. Barge-in cancels the active response and suppresses stale audio.
Browser control-frame heartbeats run every 20 seconds. Since the SDK does not
expose transport pings, empty acknowledged session updates keep the upstream
alive. Sessions have a ten-minute limit. The closing response is followed by
`closing`; close after playback, or the server closes after eight seconds.

Voice tools use the current submission brief and shared slip calculations.
Before brief readiness they return `processing`; Search returns `indexing`
until Search readiness. Tool execution has a four-second timeout. Readiness
refreshes instructions without generating or interrupting a response.
Existing governance audit/timeline entries record `voice.session.started`,
`voice.tool.called` and `voice.session.ended`. Final user/assistant text is stored
under `SUB-.../voice/<sessionId>/transcript.json` in the existing results container;
audio and partial captions are not stored. Protect and retain this transcript
according to the same access/retention rules as submission evidence. These
records support traceability; they do not constitute compliance certification.

Run the focused tests:

```powershell
npx vitest run server\voice-live.test.mjs server\voice-relay.test.mjs server\voice-tools.test.mjs server\submission-intake.test.mjs scripts\voice-smoke.test.mjs src\features\slip\slipDerived.test.ts
npx vitest run src\drive
```

After GitHub Actions deployment and submitting the sample with a ready brief:

```powershell
node scripts\voice-smoke.mjs --base-url https://YOUR_APP.azurewebsites.net --submission-id SUB-YOUR-READY-SUBMISSION
```

The smoke script uses the existing Charlotte demo directory entry (or
`ATLAS_DEMO_SESSION`), checks the exact greeting, audio, the 195-million total
limit and exact farewell/closing sequence. It accepts both digits and their spoken-word equivalent. In development,
startup prints the exact BYOM URL without credentials. Deploy application code
through the existing GitHub Actions workflow, not a direct CLI deployment.
After deployment, verify real microphone speech, interruption, farewell playback,
permission denial and wake recognition in the presentation browser. Deadline
answers follow the uploaded slip (the current Nordmarsch sources say 11 December
for quote and 18 December 2026 for firm order), not the older demo-script dates.

Email intake and ZIP upload use the same Service Bus intake pipeline, AI
classification, document-gap checks and persisted results. Upload endpoints and
their limits are unchanged. ZIP `classify-bundle` now returns HTTP **202**
`{status:"processing",fileIds:[...]}` after durably queuing work. The browser
polls file status until classification and the canonical intake result have both
been persisted. No Outlook connection is needed to test HTTP intake.

Email and ZIP bundles are reconciled by the same leased, blob-backed job scanner.
Waiting for the worker is not a processing failure and is not limited to the
former three-minute HTTP wait. The scanner checks the existing analysis batch
without re-dispatching it, including after a restart or browser closure. Startup
also recovers previously timed-out ZIP bundles and failed legacy email jobs whose
original analysis has arrived. Valid results clear stale file errors and preserve
the original documents, submission identity, message deduplication and audit history.
Storage and reconciliation errors still produce explicit failed status and
a correlation ID; they do not synthesize a successful intake result.

The Intake agent requests schema-constrained `IntakeAgentAnalysis` output and
reads the SDK's parsed final assistant response. Invalid model output remains
a processing failure eligible for Service Bus retry, not an invalid-input
rejection. Errors do not log raw model/document content.

After correcting a downstream failure, an operator can call
`POST /api/intake/submissions/{submissionId}/retry` with the same server-only
`x-atlas-intake-key`, then check `GET /api/intake/submissions/{submissionId}`.
Only failed email jobs can be retried (otherwise HTTP 409). Recovery is leased,
uses a fresh analysis batch and reuses the saved submission and original files;
it preserves email deduplication and the existing audit timeline. Reposting the
original email is not a processing retry.

Configure these **server-only** App Service settings (or environment variables
before `npm run dev`). Never put the key in frontend/Vite variables or source:

| Setting | Purpose |
| --- | --- |
| `ATLAS_INTAKE_KEY` | Strong random shared secret sent as `x-atlas-intake-key`; missing/wrong keys return 401. |
| `ATLAS_INTAKE_OWNER_ID` | Intake creator identity; defaults to `usr-underwriter` (Charlotte Waltson). Treaty assignment still defaults to Unassigned. |
| `ATLAS_INTAKE_OWNER_EMAIL` | Intake creator email; defaults to `charloette@alpenkreuz.ch`. |

Sender names/companies are mapped case-insensitively in
[`appsettings/intake-senders.json`](appsettings/intake-senders.json). Unknown
addresses display as themselves, with company `Unknown broker`. The deployment
package includes this non-secret configuration.

#### Broker mailbox infrastructure

[`infra/main.bicep`](infra/main.bicep) includes the optional
[`broker-email-intake` module](infra/modules/broker-email-intake.bicep) and its
[workflow definition](infra/modules/broker-email-intake.workflow.json).
[`infra/main.new-tenant.bicepparam`](infra/main.new-tenant.bicepparam) creates the
Consumption Logic App `la-email-from-broker` in Switzerland North with its
system-assigned identity and a new `office365` API connection. The connector
requires fresh interactive OAuth consent; this profile is for a clean rebuild,
not an in-place move of the existing Sweden Central resources.

The captured workflow polls the shared mailbox
`treaty-submissions@caldova27253403.onmicrosoft.com` every minute, filtering for
mail from `AndreL@Caldova27253403.OnMicrosoft.com`, subject containing `UMR`, and
attachments. It extracts the UMR and attachments, posts the intake JSON, then
moves the email to the configured `Atlas – Received` folder after HTTP success.
Polling retains the deployed `Arab Standard Time` setting.

The portal workflow was refreshed on 12 November 2026. Its HTTP action now targets
`https://atlas-workbench-ce7a58d1.azurewebsites.net/api/intake/submissions` and
includes `x-atlas-intake-key`, verified to match the App Service setting without
exporting its value. Chunked transfer is still enabled. No end-to-end email test
was performed during this refresh.

The 13 November email test exposed a size-mapping error: Office 365 reported
34,159 bytes for a survey whose decoded attachment contained 33,693 bytes.
The workflow now calculates `size` from the base64 content length minus its
padding instead of copying connector metadata. This covers all base64 padding
lengths and preserves Atlas's strict byte-count validation. Inline signature
images are still ignored by the intake API.
The live workflow received the same size-only correction. Retrying the failed
email succeeded: Atlas returned HTTP 202 in 265 ms for five documents, and the
Logic App moved the message to `Atlas – Received`.
This verifies receipt, not completed document processing: the retry subsequently
hit a separate Intake-agent failure caused by malformed model-analysis JSON,
and its processing request was dead-lettered.

The Bicep version deliberately retains the deployed Atlas app's
`/api/intake/submissions` endpoint, supplies `x-atlas-intake-key` through a secure
parameter rather than copying the live key, and disables the chunked-transfer protocol because
Atlas accepts a single JSON request. HTTP inputs/outputs are hidden in Logic App
run history to protect the key and payload. The same secure `atlasIntakeKey`
parameter configures the workflow and the App Service's `ATLAS_INTAKE_KEY`.
The mailbox filters, payload mappings and move-after-success sequence match the
refreshed workflow. No credentials, callback signatures, or OAuth tokens are
exported. Retrieval does not deploy these corrections to Azure.

Before deploying the new-tenant parameters, supply the existing Atlas intake key
through a secret environment variable (for example, masked PowerShell input):

```powershell
$env:ATLAS_INTAKE_KEY = Read-Host 'Existing Atlas intake key' -MaskInput
```

Missing environment configuration fails parameter compilation rather than
silently deploying an unauthenticated workflow. Do not print or commit compiled
parameter JSON, which contains the supplied key. Clear the variable after use
with `Remove-Item Env:\ATLAS_INTAKE_KEY`.

`createOffice365Connection: false` preserves the existing authorised connection.
For a fresh resource group, set it to `true`, then authorise the Office 365
connection in Azure Portal using an account with access to the shared mailbox;
delegated Outlook consent cannot be exported or provisioned as a secret in Bicep.
The destination mail folder must already exist. Other parameter sets leave this
module disabled through an empty `emailIntake.workflowName`.

**POST `/api/intake/submissions`** with JSON and `x-atlas-intake-key`:

```json
{
  "source": "email",
  "internetMessageId": "<unique-mailbox-message-id>",
  "from": "AndreL@Caldova27253403.OnMicrosoft.com",
  "to": "atlas-intake@alpenkreuz.ch",
  "cc": "",
  "subject": "Lead quote request - UMR B9999MRB2701401",
  "receivedAt": "2026-11-12T17:50:00Z",
  "umr": "B9999MRB2701401",
  "body": "<html><body>Please review the attached renewal.</body></html>",
  "files": [
    { "name": "Broker Slip.pdf", "contentType": "application/pdf", "size": 4, "contentBytes": "dGVzdA==" }
  ]
}
```

The example has dummy bytes, not a parseable PDF. Use the actual five documents
from [`sample-documents/nordmarsch-inputs`](sample-documents/nordmarsch-inputs)
with the [PowerShell](scripts/send-test-submission.ps1) or
[Bash](scripts/send-test-submission.sh) sender. The nested seed directory,
reference ZIP and image are not email attachments.
The tiny [automated-test payload](server/fixtures/email-submission.json) also
contains dummy bytes and tests the transport, not document extraction.

- Maximum JSON request: **30 MB including base64 overhead** (413 above this).
  Direct attachments: `.docx`, `.xlsx`, `.pdf`, `.zip`. ZIPs expand to at most
  10 documents / 200 MB, with the existing traversal, encryption and bomb checks.
  Existing ZIP-only `.xls`/`.csv` support is preserved inside archives.
  Inline signature images are ignored. Invalid payloads return 400.
- UMR is required; when omitted, it is extracted from `UMR <reference>` in the
  subject. Content bytes must be canonical base64 and match the declared size.
- Files and `email.json` go to the existing private submissions container under
  `submissions/<umr>/<yyyyMMdd-HHmmss>/`. Timestamp folders are reserved to avoid
  collisions. No HTML body is rendered in the browser.
- Success: **202** `{submissionId,status:"accepted",files:[{name,role}]}` after
  private storage succeeds, without waiting for AI. Initial filename roles are
  provisional; the shared Intake agent remains authoritative. Other documents
  appear as supporting files; missing required inputs are recorded as gaps.
- Message-ID claims are atomic and persisted. A repeated accepted
  `internetMessageId` (or `messageId` when `internetMessageId` is absent) returns
  **200** `{submissionId,status:"duplicate"}` without saving/dispatching again,
  including after a server restart. Existing Message-ID identity is preserved.
  A simultaneous unfinished save returns 409 and can be retried.
- Durable blob-backed jobs resume after process restart and use leases to avoid
  concurrent workers. **GET `/api/intake/submissions/{submissionId}`**, with the
  same key, returns `status`, `files`, `timelineCount` and `error`/`correlationId`
  on failure. Statuses: `accepted`, `processing`, `completed`, `failed`.
- Email Search indexing runs independently of document intake. Indexing errors
  are logged without blocking document dispatch or email receipt notifications.
- Reopening a completed intake with missing normalized artifact references
  restores them from its active processed batch and records a new intake version.
  Uploads and treaty confirmation are preserved; incomplete or superseded
  batches are not substituted.
- Storage failures return 500 with a correlation ID. Background failures persist
  failed status, file errors and a decision-timeline entry. Logs contain IDs,
  file names/sizes and duration, never attachment bytes or the intake key.

The assigned owner's queue refreshes over its authenticated WebSocket, showing
`Email · Andre Lawson, Wharfside Re Brokers` and received time. Uploads show
`Upload`. The first decision-timeline entry preserves the original message ID
as evidence. Email receipts also publish to the existing demo `/drive` SSE feed;
the **M** hotkey remains available. The map itself still works offline.

`authorizeIntake` in `server/email-intake.mjs` is the single authentication seam
for replacing the key with Entra token validation later (`aud=api://atlas-intake`
and the Logic App managed-identity object ID). It does not change other routes.

#### Immediate mailbox pickup from Drive

After sending the broker email, click **Click to start** on `/drive`. Drive sends
an authenticated **POST `/api/intake/poll-now`** immediately, then every eight
seconds for at most sixty seconds. Fast polling stops on the first new-mail SSE
event, reset, navigation/unmount, going offline, or a failed poll request. Pending
requests do not overlap. The original Logic App one-minute recurrence and the
Drive mail-event subscription remain unchanged. No error banner interrupts the
demo; failed fast polls are logged and normal scheduled pickup remains available.
This shortens mailbox pickup latency, not document extraction or AI processing.

Configure just one **server-only App Service application setting**:

```text
LOGICAPP_WORKFLOW_URL=https://portal.azure.com/#@33b4c8cd-cf87-4722-91c2-a7c23b67b41d/resource/subscriptions/ce7a58d1-520e-4caa-9d50-a91a2b6d9066/resourceGroups/rg-ama-2027/providers/Microsoft.Logic/workflows/la-email-from-broker/logicApp
```

Paste the normal Logic App portal URL, as above; an ARM workflow resource URL
(`https://management.azure.com/subscriptions/.../providers/Microsoft.Logic/workflows/...`)
is also accepted. Atlas extracts the subscription, resource group and workflow
from this URL, then discovers the workflow's enabled trigger through ARM.
There are no separate subscription, resource-group, workflow-name or trigger-name
parameters. Discovery is cached for five minutes and refreshed when the target URL
changes. A workflow with no enabled trigger or multiple enabled triggers fails
explicitly rather than guessing which to run.

When `emailIntake.workflowName` is enabled, Bicep sets this one setting
automatically from the deployed workflow's ARM URL and assigns the App Service's
system identity the custom `Atlas Intake Trigger Poller (<resource group>)` role
on that workflow only. No additional deployment parameters are required.
A code-only GitHub Actions deployment does not provision infrastructure;
existing deployments need the role assignment once, or an infrastructure update.
Do not expose ARM
credentials, access tokens, or the intake key in frontend/Vite configuration.

The custom role grants the **App Service's managed identity** only
`Microsoft.Logic/workflows/triggers/read` and
`Microsoft.Logic/workflows/triggers/run/action` on this specific workflow.
The definition is assignable within the resource group, but the web app's
assignment is restricted to this workflow; no subscription-wide Contributor
or workflow-edit permission is granted. This is the web app's outbound
permission, not the Logic App's identity or its Office 365 mailbox consent.
Locally, `DefaultAzureCredential` uses the developer's configured Azure identity,
which needs the same trigger permissions. Existing private-blob access is also
required for the shared rate limit and timeline.

The endpoint requires `DEMO_MODE=true` and a valid `x-atlas-demo-session`, never
the server-only intake key. It uses `DefaultAzureCredential` with
`https://management.azure.com/.default` and the
[Logic Apps trigger Run API](https://learn.microsoft.com/en-us/rest/api/logic/workflow-triggers/run?view=rest-logic-2019-05-01).
HTTP **200/202** means the trigger request succeeded, not that an email was found
or its documents finished processing. A missing, blank or invalid workflow URL
returns **501** with a server warning. Only HTTPS Azure portal/ARM workflow URLs
are accepted; tokens are sent only to `management.azure.com`. The shared, atomic blob-backed five-second limit
returns **429** and `Retry-After: 5`, including across app instances/restarts.
Other Azure responses return **502** with the Azure error message; authentication,
transport, storage-gate or malformed-response failures also return **502**.

Because no submission ID exists when polling starts, `intake.poll_requested`
is a **mailbox-level timeline event**, with the HTTP result and (when available)
the Azure status. It is logged and saved immutably under
`.intake/poll-events/` in the private submissions container. Audit-storage
failures are explicitly logged without changing the poll's result. The atomic
rate-limit marker is `.intake/poll-now`. Tokens are never logged or persisted.
Duplicate mailbox deliveries still use the existing persistent Message-ID claim,
so scheduled and manually requested polls cannot create two accepted submissions
for the same message.

### Driving display demo

Set `DEMO_MODE=true` before starting Vite or building. Open `/drive` directly;
it has no navigation link and no workbench shell. Production also requires
`DEMO_MODE=true` on the Node server (off by default at both build and runtime).
Example: `/drive?duration=300&hints=0&autostartMailAfter=0`.
The fixed 1920×1080 dashboard scales with letterboxing.
The main-branch deployment workflow enables demo mode for both the frontend
build and the Azure Web App. After changing this flag, push and let the workflow
rebuild/redeploy; changing only the Azure setting cannot enable a frontend
that was built with demo mode off. Other deployments remain off by default.

Click **Click to start** before sharing the screen to unlock audio. Hidden
presenter keys: **M** mail, **Space** voice-button glow and (after reading) Atlas
placeholder, **R** reset, **P** pause/resume motion, **H** hints. Auto-mail is
queued until audio is unlocked. Reset cancels speech, notifications and timers,
restarts the route, and rearms the configured auto-mail delay. At the destination
the route parks; it never loops. Reduced-motion mode advances in two-second steps.
Atlas conversation is intentionally not implemented.

Start also plays the bundled `audio/kiravale-instrumental-music-593654.mp3`
instrumental at 12% volume on a loop. It stops as soon as mail arrives or Atlas
opens, and does not resume after the readout, conversation, or presenter reset.
Reload the page and click Start to play it again. Leaving the page also stops
playback. Music failures are logged and shown
in the Now playing card without blocking the demo. Vite includes the local MP3
in the production assets; no streaming service or external audio URL is used.

The map uses only local SVG geometry, with no external fonts or map services.
Drive uses the authenticated mail-event feed and, on Start, the optional mailbox
poll endpoint above. With no saved Atlas session, or while offline, neither
request is made. Local presenter controls still work. For a
fully disconnected demo, serve the built assets locally; this is not an
installable/offline-cached application.
Real Zurich street names appear in the top turn card and just above the route,
aligned with travel: Mythenquai, General-Guisan-Quai, Stockerstrasse, Bleicherweg,
and Talstrasse. The city geometry remains illustrative, not geographic navigation.

The assistant uses a local English browser voice (install an English female
system voice for offline speech), or optionally
`public/assets/voice/car-assistant-mail.mp3`, added **before building**.
The recording is used only for the exact default email; live-mail content is
spoken dynamically. Missing/unavailable audio produces an explicit caption
notice rather than blocking the demo. Chimes are generated locally with WebAudio.

#### Broker-mailbox connector

For actual document intake, use `/api/intake/submissions` above; it automatically
notifies the driving display. The separate notification-only connector remains
available: POST to `/api/demo/drive-mail`. Set a
server-only `DRIVE_MAILBOX_TOKEN` of at least 24 characters and send it as
`Authorization: Bearer <token>` with `Content-Type: application/json`:

```json
{
  "source": "broker-mailbox",
  "messageId": "unique-provider-message-id",
  "sender": "Wharfside Re Brokers",
  "subject": "Weserstein Agri 2027: renewal submission",
  "attachmentCount": 5
}
```

Only forward messages from the broker mailbox after the connector's mailbox
filtering/authentication. The endpoint emits a notification; it does not create
or process a submission. Duplicate message IDs are suppressed in memory for up
to 24 hours (bounded to 1,000 IDs); SSE reconnect replay is bounded to 100 events.
This demo feed is process-local: use a single server instance and a trusted
demo environment. It is not a durable mailbox integration.

For live delivery, sign in to Atlas in the same browser origin first. The page
subscribes to `/api/demo/drive-events` using the existing demo-session header,
reconnects after interruptions, and never sends the mailbox token to the browser.
The stream establishes a replay cursor as soon as it connects, before the first
email. A reconnect replays retained emails received during the interruption,
including the first email; an unknown resume cursor replays the retained window.
Opening a fresh drive page establishes the current position without replaying
earlier mail. The client remembers cursor-only frames and suppresses duplicate
mail events.
Both endpoints return 404 outside demo mode. Feed problems are logged and shown
when hints are enabled; the independent **M** trigger remains available.

### Work-first Home dashboard

Home uses `/api/home-dashboard` to read the shared underwriter submission queue
and submission-scoped intake, reconstruction, pricing, terms and governance
results. It does not populate the queue or statistics with the illustrative
workspace fixtures. Missing prices and confidence remain unavailable.

The four keyboard-accessible summary cards filter the actionable queue.
Review deadlines, distinct unbound January renewals, unresolved agent findings
and release holds are calculated from saved state. The API's `exceptions` summary
is the single count for both **Exceptions open** and the sidebar badge: unresolved
exposure, pricing and terms findings assigned to the signed-in underwriter.
Governance release holds remain a separate metric. Terms findings are included
in the exception total and shown separately when present. Queue links resume
the relevant existing workflow step without repeating approvals. The queue
shows the ten most recently updated rows by default. Click Updated, Gross premium,
Confidence or Owner to toggle ascending/descending order; unavailable values stay
last. Sorting applies before the ten-row limit. The queue-header Refresh button
reloads the dashboard without resetting filters or sorting and is disabled while
loading. **Upload submission**, beside Refresh, opens the existing upload flow.
Treaty links show the saved programme title above the cedent short name; long
labels wrap rather than being truncated. The footer offers View all when more
than ten submissions match.
Loading/error/retry states and mobile row cards remain available; the workflow
strip appears only for an empty queue.

The header shows the profile avatar and trusted Easy Auth role, without a
duplicate sidebar user card. The profile menu retains the full name, UPN and
role. Trailing company suffixes in principal display names are removed for
display only; the authenticated identity and audit records are unchanged.

Owner is a work assignment, separate from the immutable upload creator. New
submissions default to **Unassigned**; existing saved assignments are retained.
Click the Owner cell to search Charlotte Waltson, Colin Ballinger, Aisha West,
Brooke Gray or Kadji Bell by name/email, choose **Assign to me**, or clear an
assignment with **Unassigned**. `PATCH /api/submissions/:id/owner` validates the
selected directory user and persists the change with its actor/history. Only
underwriters can assign treaties, and underwriters can access one another's
submissions and documents. Other roles retain creator-scoped access.
Reassignment does not invalidate treaty confirmation or dispatch processing.
Assigned-underwriter details are optional for treaty confirmation. The listed
work-email accounts can use demo login; Charlotte's existing demo login remains
an alias for the same stable user identity.

The five-step workflow navigation can reopen Document Intake for the same saved
submission from any later step. Once intake has handed off to underwriting, its
step navigation also allows returning to the other stages without submitting
again. Unsaved-change confirmation and the existing approval/release gates
remain in effect; incomplete intake cannot use the step navigation to skip handoff.

### Run the Exposure Reconstruction Agent locally

The immutable reference inputs are in `exposure-reconstruction-data-seed`.
The deterministic JSON repository validates every source document against the
`v1.1.0` contracts, executes R1–R9, and writes generated documents only to
`data/runs`.

```powershell
Set-Location services\orchestrator\src\orchestrator
$env:PYTHONPATH = "."
uv sync --frozen
uv run python -m exposure_reconstruction.cli err-TR-2027-RMV-001-v1
```

Set `DATA_PROVIDER=json` (the default) for local files. `DATA_SEED_DIR`,
`DATA_RUNS_DIR`, and `EXPOSURE_RECONSTRUCTION_SCHEMA_DIR` can override their
repository-root defaults. The deployed workflow uses `DATA_PROVIDER=cosmos`;
`json` remains an explicit local-demo option, not a live fallback.

### Live Cosmos workflow

The Nordmarsch demonstration is registered as `agri-nordmarsch`: Nordmarsch
Agrar eG is the insured account, Weserstein Versicherung AG the cedent, and
Alpenkreuz Re AG the reinsurer. Atlas Workbench remains the product name.
Upload the four primary Office documents from `sample-documents/nordmarsch-inputs`
in a ZIP (leave the NMA-007 survey out of the primary bundle).
Reference import includes the 21 numbered input JSON files from
`sample-documents/nordmarsch-inputs/nordmarsch-seed-data`. Cosmos import excludes
expected outputs and the event replay, but this is not complete fixture isolation:
see the existing loader limitations below.

```powershell
npm run reference:import -- --scenario agri-nordmarsch --dry-run --verify
node scripts\import-supporting-evidence.mjs --source sample-documents\nordmarsch-inputs --source sample-documents\nordmarsch-broker-follow-up --as-of-date 2026-12-07 --dry-run
```

#### Canonical reference data and submission dates

The five broker attachments and all Weserstein agent inputs have one source:
`sample-documents/nordmarsch-inputs`, with agent JSON in its
`nordmarsch-seed-data` subdirectory. Do not copy them into
`samples/email-submission` or keep another seed archive. The Key terms mockup
lives only at `docs/mockups/slip-max-key-terms.png`.

Application code uses the real current instant through `server/clock.mjs`.
Home and Key terms display the user's local calendar date; the voice client sends
the user's IANA time zone so the same helper computes its deadline counts.
Tests inject a clock or instant, never a global/environment date override.
Submission dates come from the current batch's SubmissionBrief and parsed slip;
a confirmed quote deadline takes precedence in the UI. Missing quote/firm-order
dates do not create timeline points. Receipt/audit timestamps remain real.

The reinsurer's identity, email domain and demo roster are configuration in
`appsettings/organization.json`, not submission facts or voice-prompt literals.
Presenter mail hotkeys show an explicitly generic demo notification; actual email
events retain their received sender, subject and attachment count.

Exposure chart years and account labels come from workbook headers, with no
account-specific site-ID prefix. Triangle valuation and account-loss shares come
from their supplied workbook or structured loss history. The existing EUR-only
visualisation and German exposure-map format constraints are unchanged.

#### Submission completion cards and retained samples

Completion cards use the authenticated draft response's current-batch
`SubmissionBrief`, the consumed intake result and the actual file manifest.
Confirmed treaty details take precedence for user-editable fields. Programme
structure is the layer count and total limit; individual layer details remain
available in the extracted facts and the structure tooltip. Premium is the
submission's proposed/deposit premium, with an expiring comparison only when
documented. Missing facts show `Pending`, not legacy sample numbers. Missing
premium does not block completion, but cannot bypass bind authority checks.
Receipt/attachment provenance refers to submission metadata, not the broker slip.
Reopening a completed row in the same session preserves its processed snapshot.
Cold workflow links fetch the authenticated draft and use the same card mapper.
Loading, errors and retries remain scoped to the requested submission ID; late
responses after navigation cannot replace the selected treaty. No previous
treaty's facts or bind controls are shown while the requested submission loads.
The legacy synthetic paper, timestamp and extractor version are sample-only.
Live workspaces show reported provenance (or `Pending`) and an explicit pending
preview linking to the actual uploaded documents in Document Intake, including
when no extracted fields are available.
Native slip periods are parsed from their inception and explicit expiry or
stated duration, rather than assuming a January renewal.

Changed production files: [card mapping](src/submission/submissionCard.ts),
[completion hook](src/submission/useSubmissionUpload.ts),
[submission types](src/submission/types.ts), [draft API](server/submission-api.mjs),
[app rendering](src/App.tsx), [domain types](src/domain.ts),
[samples](src/data.ts), [bind guards](src/orchestration.ts),
[reconstruction pending-currency rendering](src/reconstruction/ExposureReconstructionView.tsx),
[native period parsing](services/submission-intake/src/submission_intake/readable_primaries.py)
and [normalization](services/submission-intake/src/submission_intake/normalization.py).
Regression tests cover actual Office documents, a copied slip with another cedent,
UMR, layer limit and April inception, missing premium, source metadata, sample
identity isolation, deep-link loading/error/retry/races, uploaded loss-workbook
selection and bind safety. The native Office test fixture generator is
shared with voice tests; source documents and expected/golden files are unchanged.

All records below, including exceptions and governance checks, have `isSample: true`.
No retained static record uses the live Weserstein/Nordmarsch name, UMR or submission
IDs. They are retained without visual changes; live completions have `isSample: false`.

| Static treaty in `src/data.ts` | Cedent / broker | Currency; structure; premium | Other recorded figures |
| --- | --- | --- | --- |
| TR-2026-0841 | Alpine Mutual / Helvetia Risk Partners | EUR; 100m xs 50m; 8.45m | Subject premium 312.4m; brokerage 10%; confidence 94%. |
| TR-2026-0837 | Nordstern Industrie / Locke & Rowe | EUR; 75m xs 25m; 6.12m | Extracted attachment and subject premium missing; brokerage 12.5%; confidence 61%; 3 exceptions. |
| TR-2026-0829 | Meridian Coastal / Atwood Specialty | GBP; 80m xs 40m; 9.87m | Subject premium 226m; brokerage 10%; confidence 87%; 2 exceptions. |
| TR-2026-0816 | Bermuda Arc Re / Mariner Broking | USD; 120m xs 80m; 14.2m | Subject premium 455m; brokerage 7.5%; confidence 96%. |
| TR-2027-RMV-001 | Rheinland Mutual Versicherung AG / Meridian Re Brokers Ltd | EUR; 600m xs 50m; 32.5m | Programme-top field 600m; TIV 434bn; confidence 98%; 13 exceptions. |

None stores a UMR; all five renew on 1 January 2027. App initialization selects
the first treaty, copies this treaty list, loads the audit list below and starts
with four exceptions. Rheinland Mutual and Meridian Re Brokers are retained
names awaiting a separate rename decision. No static record here uses Agravis,
Matterhorn Re or Atlas AG.

| Static pricing scenario (no treaty/UMR or units stored) | Expected loss | Capital | Expense | Technical premium | ROL |
| --- | --- | --- | --- | --- | --- |
| Conservative | 4.12 | 1.75 | 0.92 | 8.96 | 8.96 |
| Base case, selected | 3.64 | 1.52 | 0.85 | 8.45 | 8.45 |
| Competitive | 3.31 | 1.28 | 0.78 | 7.82 | 7.82 |

| Static audit, all for TR-2026-0841 / Alpine Mutual; no UMR | Facts |
| --- | --- |
| AE-901, intake, 28 Sep 08:42 | 4 artifacts; 38 fields; doc-extract-2.4.1; confidence 94%. |
| AE-902, reconstruction, 08:44 | 124 records; TIV +6.4%; reconcile-rules-1.8; confidence 97%. |
| AE-903, pricing, 08:47 | 3 scenarios; cat-xol-adapter-3.2.0; confidence 96%. |
| AE-904, human scenario selection, 09:02 | Selected 8.45% ROL. |
| AE-905, drafting, 09:04 | 6 clauses; 2 variables; terms-assist-1.6.0; confidence 91%. |

The four sample exceptions are EX-204 and EX-203 for Nordstern (missing attachment
and subject premium), and EX-199 and EX-198 for Meridian Coastal (exposure +17.8%
against a 10% threshold, and delegated authority). The six governance records
report 12/12 approved invocations, 99.2% provenance, human bind enforcement,
one authority breach, clause library v2026.3 and 1,284 verified events.

Remaining `550`, `32.5` and `0.98` matches are the test-only Rheinland adapter in
[submissionService.ts](src/submission/submissionService.ts); the retained Rheinland
sample also keeps its 32.5m premium and 98% confidence. None supplies the completion
card. The exported application service uses the real API, not the test adapter.

#### Reference inputs versus fixtures: existing loader limitations

These roles describe the intended data boundary; loaders are unchanged by the
real-clock update:

| Canonical files | Intended role |
| --- | --- |
| `00`, `10`–`13` | Treaty lineage and prior-bound terms, exposure, models and loss history: reference data. |
| `40`, `51`, `60`, `71`, `72`, `80`, `85`, `86`, `88` | Agent configuration, pricing assumptions, clauses, drafting rules, governance policies and approved register: reference/configuration data. |
| `20`–`23`, `30`, `50`, `70` | Sample current-submission documents and requests: fixtures, not live submission evidence. |
| `87`, `90`, `95`, `97`, `99`, expected wording, reference Python runners and golden checks | Replay, test oracles and verification fixtures. |

It is **not** currently correct to say all fixtures are test-only or every
reference loads once through an upsert:

- [The reference importer](server/treaty-reference-data.mjs) imports all 21 inputs,
  including the seven current-submission/request fixtures. Ordinary imports are
  idempotent **create-only** and reject changed existing values. Only explicit
  guarded `--refresh` replaces changed canonical inputs.
- [Cosmos workflow](server/cosmos-workflow.mjs) uses request fixtures `50` and `70`
  to select approved pricing/clause/rule references. Financial/current input
  documents must still be live runtime records; they do not fall back to seeds.
- [Input visualisation reference selection](server/input-visualisation-source.mjs)
  supplies only programme-scoped prior terms and clause references. Loss-triangle
  visuals read the selected uploaded workbook through the authenticated file API,
  never current sample loss history `23`. A missing upload returns an error,
  not a seeded replacement, with either provider.
- The non-Cosmos governance runtime replays `87` at initialization. The JSON
  provider materializes pricing and terms from expected outputs `95` and `97`.
  Cosmos does not use these expected-output materializers.
- Governance initialization and clients/schema definitions are cached. Programme
  and visualisation lookups still query reference documents; the JSON
  visualisation path rereads the source catalog. This is not a universal
  load-once reference cache.
- [Search references](services/submission-intake/src/submission_intake/reference_corpus.py)
  allowlist only `10`, `71` and `72`; request/replay/expected fixtures are excluded.
  The embedded Rheinland mock in
  [the submission service](src/submission/submissionService.ts) belongs only to
  `createTestSubmissionService`; the exported application service is the real API.

Runtime-source audit (updated after the approved preview, deep-link and loss-source fixes):
`N` below means `sample-documents/nordmarsch-inputs/nordmarsch-seed-data/`.

| Screen / agent | Source and reader | Data set | Runtime handling |
| --- | --- | --- | --- |
| Loss-triangle input visual | Selected uploaded workbook's Blob, through the authenticated draft/file API and [workbook parser](src/submission/triangles/parseLossTriangles.ts) | The actual uploaded submission, regardless of programme | Parsed from the uploaded bytes; no seeded current-loss fallback. File and draft access checks remain enforced. |
| Broker-slip comparisons | `N/10_prior_2026_bound_treaty_terms.json` and `N/71_clause_library.json`, same reader | Weserstein, or the selected older scenario | Stored reference data; current terms and dates still come from the verified uploaded slip/current-batch brief. |
| Reference catalog / importer | `20`-`23`, `30_exposure_reconstruction_request.json`, `50_technical_pricing_request.json`, `70_terms_drafting_request.json`, via [treaty-reference-data.mjs](server/treaty-reference-data.mjs) | All three scenarios: Weserstein, Agravis and Rheinland | Current-document/request fixtures are imported alongside references. Importing them is not live computation. |
| Cosmos pricing / drafting orchestration | `N/50_technical_pricing_request.json`, `N/70_terms_drafting_request.json`, through [cosmos-workflow.mjs](server/cosmos-workflow.mjs) | Selected scenario | Precomputed request templates select approved reference versions. Current financial inputs must be live runtime documents, not seeded current-year financials. |
| JSON/file reconstruction, pricing and drafting engines | Configured `DATA_SEED_DIR`, otherwise root `exposure-reconstruction-data-seed`, `technical-pricing-seed`, `terms-drafting-seed`, `model-governance-seed`, via [repository.py](services/orchestrator/src/orchestrator/exposure_reconstruction/repository.py) | Older Rheinland by default; Weserstein/Agravis when explicitly configured | Loads current sample documents/requests plus references and saved runs. Engines compute results from those supplied inputs, not necessarily live intake. Cosmos live adaptation uses verified intake artifacts and programme-scoped prior references instead. |
| JSON API technical-pricing screen | `technical-pricing-seed/95_expected_pricing_result.json`, or a matching file in `DATA_SEED_DIR`, via [submission-api.mjs](server/submission-api.mjs) and [pricing-workflow.mjs](server/pricing-workflow.mjs) | Older Rheinland by default; configured oracle must match the requested treaty | Reads expected output, not a fresh pricing calculation. The JSON source-hash adapter is Rheinland-specific and rejects unknown references; it does not silently substitute Rheinland output for Weserstein. |
| JSON API terms / contract screens | `terms-drafting-seed/97_expected_terms_draft.json` and matching `70_terms_drafting_request.json`, or configured equivalents, via the same API | Older Rheinland by default; exact treaty-ID selection | Precomputed draft/template; Cosmos does not use this expected-output materializer. |
| Non-Cosmos Model Governance | `model-governance-seed/87_event_stream.jsonl`, or `MODEL_GOVERNANCE_SEED_DIR/87_event_stream.jsonl`, via the same API | Older Rheinland by default; configurable Weserstein/Agravis | Replays fixture events at initialization; governance state is calculated from replay plus subsequent events. Cosmos does not replay this stream. |
| Governance configuration | `85_governance_policies.json`, `86_approved_register.json`, `88_governance_agent_config.json`, through [cosmos-workflow.mjs](server/cosmos-workflow.mjs) | All three reference scenarios | Stored policy/register configuration, not submission financials. Compatibility is checked before combining shared policies/register entries. |
| Voice / Search evidence | `N/10_prior_2026_bound_treaty_terms.json`, `N/71_clause_library.json`, `N/72_drafting_rules.json`, via [reference_corpus.py](services/submission-intake/src/submission_intake/reference_corpus.py) | Weserstein reference corpus by default | Indexed stored references; live submission facts come from the brief/uploaded documents. No request, event-stream or expected-output files enter this reference corpus. |
| Legacy Treaty workspace paper / provenance **resolved** | Inline sample preview and real completion-card provenance in [App.tsx](src/App.tsx) | Synthetic Alpine/Helvetia content only when `isSample === true` | Live records show a pending preview linked to Document Intake. Capture time/extractor come from saved intake metadata when reported, otherwise `Pending`. |
| Cold/deep-link treaty recovery **resolved** | Authenticated saved-draft lookup in [App.tsx](src/App.tsx) and [shared card mapper](src/submission/submissionCard.ts) | Requested submission only | Loading/error/retry state replaces object copying; identity mismatches and late responses cannot display another treaty. |

**Approved follow-ups implemented:** sample-only synthetic preview/provenance,
identity-safe deep-link loading, and uploaded-workbook loss visuals. Other
provider/importer limitations listed above remain unchanged.
No older Rheinland/Agravis financial fixture was found silently crossing the
UMR/scenario guards into the Weserstein Cosmos pipeline.

Proposed follow-up, **not implemented here**: import only reference/configuration
inputs; replace request templates with dedicated approved reference-version
configuration; and isolate replay/oracles in explicit test/demo adapters. Decide reference
refresh/cache semantics separately rather than silently changing immutable data.
Seed-source scenario names and exact retired-ID migration guards intentionally
remain in maintenance code; removing those guards would weaken live-data safety.

Deploy application code through GitHub Actions. The real-clock update needs no
re-seed. If separately refreshing canonical reference sources, review the
read-only plan before writing. From an authenticated checkout (`az login`) with
`COSMOS_ENDPOINT` and the existing Search/embedding environment configured, run:

```powershell
# Offline catalog validation; no Cosmos calls.
npm run reference:import -- --scenario agri-nordmarsch --refresh --dry-run
# Read Cosmos and print the proposed changes without writing.
npm run reference:import -- --scenario agri-nordmarsch --refresh --plan --credential azure-cli
# Explicitly refresh only this scenario, then verify every canonical envelope.
npm run reference:import -- --scenario agri-nordmarsch --refresh --verify --credential azure-cli

# Use the existing intake Python environment and managed-identity/CLI credentials.
uv run --project services\submission-intake\src\submission_intake python scripts\index-reference-docs.py --dry-run --retire-old-demo
uv run --project services\submission-intake\src\submission_intake python scripts\index-reference-docs.py --retire-old-demo
```

Ordinary imports remain create-only. Explicit demo refresh checks the complete
canonical 21-input catalog before writing; changed records use ETags. It retires
only the former demo submission ID, with scenario/source checks for reference
envelopes and matching treaty/correlation for runtime records. It never scans
or deletes arbitrary live-submission partitions or Blob intake data.

The Search script defaults to three allowlisted JSON inputs: prior bound treaty
terms, clause library and drafting rules (indexed as guidelines). Citations use
JSON pointers. Expected/golden documents and current seeded financial outputs
are not indexed as evidence. Reindexing replaces only these reference filenames,
preserving other optional reference corpora. `--retire-old-demo` additionally
removes the former seed's exact Search partition, including email, after checking
its UMR. Both refresh operations are repeatable; live email IDs are unaffected.
The obsolete ID remains only in the two explicit migration guards, not as demo
data. `--directory` still supports a separate optional Office/PDF corpus.

Run the supplied golden check without changing its expected files:

```powershell
Push-Location sample-documents\nordmarsch-inputs\nordmarsch-seed-data
uv run --project ..\..\..\services\orchestrator\src\orchestrator python run_golden_checks.py
Pop-Location
```

GitHub Actions runs the same check. Legacy dates in other scenarios and actual
deployment/license/Office authoring history are intentionally preserved.

Follow-up evidence is optional, immutable and pending review. Its NMA-001
rooftop ZUERS 4 does not replace the submitted ZUERS 3; its confirmed Storm
Sabine loss of EUR 17.43m backfills missing AY2020 without replacing other
submitted events. Account-specific loss shares are attributed to
`KA-NORDMARSCH`, not AGRAVIS. Supporting-evidence v1.8 adds named account
shares while continuing to validate existing v1.6 AGRAVIS records. Regenerate
these schemas with `node contracts\scripts\generate-account-evidence-schemas.mjs`,
then run the usual contract generation/check/tests. Reference engine expected
figures are comparison oracles, not a replacement for live pricing and its
explicitly approved BI adjustment.

Readable slip clause identifiers also persist in canonical TreatyTerms v1.8,
so non-standard broker wording reaches the real drafting referral instead of
silently becoming a standard clause. Missing account geocodes, outstanding site
surveys and unknown hail-resistance evidence carry into pricing and Terms
subjectivities; receiving a survey does not close its conditions. Step 3 also
re-reads a concurrently completed blocked result before surfacing a dispatch
block, keeping its explicit BI review accessible.
Word schedules use the uploaded interest, territory and perils wording when
available, rather than the older property demonstration's schedule text.
Saved Terms approvals advance both submission and drafting-request pointers;
an older worker pointer cannot make finalization forget an approval.

The web API and orchestrator use Microsoft Entra managed identities and:

```text
DATA_PROVIDER=cosmos
COSMOS_ENDPOINT=https://amadealdeskcosmosfn01.documents.azure.com:443/
COSMOS_DATABASE_NAME=atlas-dealdesk
COSMOS_REFERENCE_CONTAINER_NAME=treaty-reference-data
```

Cosmos replaces local seed-file lookup, **not JSON Schema validation**. Source
envelopes remain immutable in their scenario partitions; validated runtime
requests and results are stored as domain documents in programme/treaty
partitions. Documents and downloadable artifacts remain in private Blob Storage.
The confirmed UMR and inception date select the exact treaty lineage; an unknown
or ambiguous programme stops with an explicit error, never another programme's
history. Current inputs must come from SHA-256-verified intake artifacts.

Pricing and Terms are queued to the deterministic Python engines after the
required human review, rather than materialized from expected-output fixtures.
In Step 2, use the left-hand checkboxes to select open findings, then choose
**Review selected**, enter one comment, and **Approve selected**. The same
comment and decision apply to every selected finding, even across rules.
**Select all open findings** includes all severities, not just the current
filter; the selection count identifies any hidden selected items. Already
reviewed and informational findings cannot be selected. Individual row reviews
remain available. Each finding retains its own immutable decision and audit
record. If an update fails partway through, successful decisions remain saved
and unchecked; the dialog retains only remaining findings for retry. Querying
the broker applies the comment but keeps findings open.

In Step 3, a Vendor B business-interruption coverage block exposes
**Review BI adjustment**. The dialog reads the exact live model and existing
TIV adjustment, displaying excluded BI, both multipliers and their combined
effect. A named underwriter or manager must enter a rationale and explicitly
confirm that the excluded BI is additional to the dropped-location adjustment
before **Approve and rerun pricing** is enabled. The current treatment applies
both gross-ups multiplicatively; it does not infer or remove overlap. If the
exposures overlap, correct the source inputs instead of approving this treatment.
Approval is bound to the reviewed model/request hashes and recorded in a new
immutable Cosmos pricing request and governance audit event. Original results
remain intact. The UI polls the queued rerun automatically; retries reuse the
approved request after queue failures. Stale/conflicting approvals and governance
holds stop explicitly. Approval does not accept layer recommendations or release
terms; those later reviews still apply.

While a submitted Terms request is still running, the Terms endpoint returns
pending and checks that request's worker state, not superseded pricing/BI jobs.
Historical failures remain recorded without blocking the new draft; a block or
failure on the current Terms request still surfaces explicitly. The screen polls
for the draft without requiring pricing decisions or BI approval to be repeated.

Reconstruction decisions retain the authenticated Entra reviewer in their audit
records, separately from the configured governance identity. Historical GOV-007
identity-mismatch holds are corrected only when the signed-in user matches the
original reviewer and the immutable result hash, finding decisions and reason
verify. The server appends a corrective audit event, retaining the original
event and cleared finding. Other users' decisions and unrelated holds are not
cleared; BI approval and pricing authority checks still apply.

Intake producing events are submission-scoped. Before consuming an intake under
its canonical treaty, the server verifies the immutable intake version/digest
against the original producing audit event and appends a treaty-scoped provenance
link. Historical GOV-008 findings caused solely by a missing cross-scope link
are reconciled with explicit audit events after the same checks; the original
findings remain in history. Changed content, conflicting hashes, missing or
ambiguous producers and unrelated holds remain blocked. Persisted governance
snapshots are loaded before status and approval checks, including after restart.

Programme-participation saves publish the immutable pricing version's output
hash before returning, including audit-delivery retries that do not change the
saved line. No extra pricing-page reload is needed before confirming a layer.
Historical GOV-008 holds from participation events missing their output link
are repaired only after verifying the exact consumed version/hash, the original
authenticated human audit, the prior version's registered producing hash and a
replay proving that only participation changed. The server appends a corrective
audit event; original events and cleared findings remain in history. Altered
content, missing evidence, conflicting hashes and unrelated holds stay blocked.

Pricing recognizes source label `River and flash flood` as flood, independent of
case, in both peril coverage and AAL. A stale flood-replacement flag cannot add a
replacement when Vendor B already models flood: the result explicitly records a
factor of 1 and its reason. The approved BI and dropped-location adjustments
remain independent. Unexpected worker failures are persisted and surfaced to the
screen instead of being presented indefinitely as queued work. Treaty-detail
confirmation also saves the displayed values before confirming, rather than
racing the delayed autosave.
Terms and final-contract screens wait for their own submission's drafting request;
they never show another submission's treaty-wide draft while that request is pending.

Pending screens refresh automatically; blocked data/schema prerequisites are
shown as errors. Result reads for an accessible saved submission return HTTP
**202** `{status:"PENDING",submissionId,stage}` until that stage has an output,
rather than repeated 404 errors. Unknown or inaccessible references remain 404;
blocked and failed workers remain explicit errors.
Governance loads approved references from Cosmos and does not
replay the demo event stream. `GET /api/health/data` checks Cosmos connectivity
and governance configuration and reports the active provider.

Canonical v1.5 contracts support the AGRAVIS extensions without stripping
agricultural fields or changing original source data. The live readers select
registered schemas rather than assuming the property-only v1.1 shape. This
does not invent missing live intake facts: a ready database health check does
not imply all underwriting prerequisites have been met.

#### AGRAVIS four-file demo

Start by uploading a ZIP containing only these four readable documents:

- `Rheinland Mutual Agri 2027 - Broker Slip.docx`
- `Rheinland Mutual Agri 2027 - Cat Loss Triangles.xlsx`
- `Rheinland Mutual Agri 2027 - Cat Model Outputs.xlsx`
- `Rheinland Mutual Agri 2027 - Exposure Schedule.xlsx`

Do not upload `agravis-seed-data.zip`: it is a separate reference/test pack,
not a submission. No supporting-file upload or preliminary review is required.
Confirm the extracted treaty details, then start the normal underwriting flow.
In Step 2, findings start **OPEN** and human reviewers choose **NOTED**,
**LOAD_IN_PRICING**, **ASK_BROKER**, or **SUBJECTIVITY**. Every change records
the authenticated actor, timestamp, old/new status and a reason of at least
10 characters (optional only for **NOTED** on **INFO**). Legacy **ACCEPTED**
findings read as **NOTED** without changing their historical audit events;
the next human revision persists the migrated statuses.

Select-all/bulk **NOTED** leaves protected open findings for individual decisions:
loss growth outpacing TIV growth, and R2 growth above the
`BULK_NOTE_MAX_GROWTH_PCT` environment setting (default `30`). The agricultural
seed holds back exactly the flagged R4 and the R2 greenhouse-growth finding.
**ASK_BROKER** findings join the existing Draft broker query issue list.

Click a findings column header to toggle ascending/descending order. Delta
sorts signed percentage values numerically, with missing values last; choosing
a column overrides the initial priority ordering. **Select all** toggles rows
matching the current severity and status filters without changing selections
outside those filters. With **Warning** selected it selects warnings; with
**All** and all statuses selected it selects every finding.

Below the table, **Confirm exposure basis for pricing** records the chosen
bound/broker-expiring baseline, model weights, optional finding loadings and
reason. Weight defaults come from the approved pricing assumptions.
**Confirm and continue to Technical Pricing** remains disabled while any warning
or critical finding is **OPEN**, or reconstruction is blocked. Confirmation
appends **ExposureBasisConfirmed**, persists an immutable revision and hands the
same basis to pricing; only then does the footer say **Step 2 complete**.
The live Python pricing engine uses the confirmed A/B weights and adds entered
finding percentages to the existing exposure loss-cost uplift. The baseline
records the selected source TIV; it does not invent an additional pricing
multiplier. Existing approved adjustments and sensitivities remain in place.
The Node JSON fixture preview uses fixed seed pricing and explicitly labels
weights/loadings as audit-only; it is not the live Cosmos pricing engine.
Canonical v1.9 results retain segment/metric metadata and R1/R6 comparison
values. Both Cosmos and the default file repository select the registered
result schema; an explicit file-schema override remains explicit.
Current financial inputs come from the four uploaded documents, not seed
current-year fixtures. Normalized v1.6 artifacts retain agricultural exposure,
broker/slip terms, loss-indexing basis, development and model metadata.

Supporting information is imported separately into Cosmos as immutable,
programme-scoped `SupportingEvidence`. The live adapter requires matching UMR,
treaty, lineage, scenario and underwriting year; ambiguous versions are not
silently selected. Supporting evidence supplements the uploaded inputs; it
does not replace any of the four primary documents.

Prepare/validate the supporting evidence without database access:

```powershell
npm run evidence:import -- --dry-run
```

With `COSMOS_ENDPOINT` configured, import from an authorized environment
with private Cosmos connectivity (database/container overrides use the
standard workflow environment variables):

```powershell
npm run evidence:import -- --verify --credential azure-cli
```

The importer reads the supplied survey and CSVs, records their SHA-256 hashes,
deduplicates byte-identical loss confirmations, and creates rather than
overwrites records. It uses the same deterministic parser as intake and
validates the registered canonical contract before writing.

The supplied evidence contains 40 geocoded sites, 48 greenhouse hail records,
four confirmed 2020 events, six development points and the AGX-007 survey.
Unknown values remain unknown. The confirmed Sabine indexed loss is EUR 17.43m,
not the earlier EUR 17.34m history-based imputation.

`reviewStatus: pending_review` means **ordinary downstream underwriting
review**, not a prerequisite to uploading the ZIP. Receipt is not approval:
four greenhouse hail classes remain unknown; AGX-001's ZUERS 4 conflicts
with the earlier ZUERS 3; and the survey is dated 18/25 November 2026
(future-dated as of 9 November), with outstanding recommendations including
R1/R2. These concerns remain visible. Vendor B's BI gap still requires an
explicitly approved matching adjustment, and pricing enforces the approved
1.5% minimum technical ROL. All supporting material is demonstration data,
not verified real-world AGRAVIS information.

Live cutover verified **2026-11-09**: the API readiness endpoint reports
`{"status":"ready","dataProvider":"cosmos","schemaValidation":true}`, Atlas
returns HTTP 200, and orchestrator revision `0000035` is healthy with the
digest-pinned Cosmos image. Its dependency readiness check also reads the
Cosmos container. Source envelopes remain in both scenario partitions.

Canonical v1.5 upgrade verified **2026-11-09**: all **21 AGRAVIS and 21
property reference inputs** pass validation. Cosmos contains 42 new immutable
validation records, all read-back verified, alongside the 42 unchanged
original source envelopes. The deployed API schema-set hash matches the
validation records, and worker revision `0000036` is healthy. This resolves
canonical compatibility; the four-file intake upgrade described above adds
readable document parsing and supporting-evidence integration.

### Immutable Cosmos reference-data catalog

The Node catalog is **raw source storage, not authoritative runtime canonical
validation**. Importing it does not itself change `DATA_PROVIDER` or make the
application process AGRAVIS end to end. The initial import's compatibility
assessment is historical; newer canonical validation records are stored
separately. Agricultural fields are preserved, not removed to manufacture
compatibility.

Provision the database `atlas-dealdesk` and container `treaty-reference-data`
with partition-key path `/partitionKey` separately. The importer never creates
infrastructure. Grant the importing identity Cosmos data-plane read/create
permissions and network access. No keys or connection strings are used.

The isolated provisioning module adds only the database and reference container
to the existing account:

```powershell
az deployment group create --resource-group rg-ama-2027 `
  --template-file infra\modules\treaty-reference-data.bicep `
  --parameters cosmosAccountName=amadealdeskcosmosfn01
```

The container has dedicated **400 RU/s, billable even when idle**. Account public
network access remains disabled and key authentication is disabled; import from
a trusted network with access to the existing private endpoint.

Verified deployment on **2026-11-09**: account `amadealdeskcosmosfn01`,
database `atlas-dealdesk`, container `treaty-reference-data` contains
**21 `property-rmv` and 21 `agri-agravis` source catalog entries**, all 42
verified by exact read-back. Compatibility counts (compatible / incompatible /
unregistered) are **16 / 3 / 2** for property and **3 / 16 / 2** for AGRAVIS.
Private-only access was preserved; dedicated **400 RU/s remains billable when
idle**. This describes the initial import; the live workflow configuration is
documented above. Incompatible documents are not silently normalized or
activated for runtime processing.

```powershell
# Offline collection, duplicate checks and compatibility report; no Cosmos calls.
npm run reference:import -- --dry-run

# Only after the database/container and access have been provisioned:
$env:COSMOS_ENDPOINT = "https://<account>.documents.azure.com:443/"
$env:COSMOS_DATABASE_NAME = "atlas-dealdesk" # optional default
$env:COSMOS_REFERENCE_CONTAINER_NAME = "treaty-reference-data" # optional default
az login
npm run reference:import -- --credential azure-cli --verify
# Optional repeatable filter: --scenario property-rmv --scenario agri-agravis
```

Default authentication is `DefaultAzureCredential` (managed identity in Azure);
`--credential azure-cli` explicitly selects `AzureCliCredential` for developers.
`--verify` reads back every imported/skipped item and checks its complete envelope,
including the source-byte SHA-256 and unchanged JSON payload. Combined with
`--dry-run`, it remains entirely offline.

Scenario `property-rmv` combines `exposure-reconstruction-data-seed`,
`technical-pricing-seed`, `terms-drafting-seed`, and `model-governance-seed`.
Scenario `agri-agravis` reads
`sample-documents\agravis\agravis-seed-data`. Only numbered `00`–`88` JSON
inputs are selected; expectations/golden outputs, generated result/event
documents, JSONL replay events, scripts, DOCX and ZIP are excluded.

Each immutable `TreatyReferenceData` envelope (`schemaVersion: "1.0.0"`) keeps
the original document id, uses the scenario id as its outer `partitionKey`,
and embeds the entire raw parsed JSON as `document`. Original partition,
lineage and extensions stay untouched. `source.fileName` is a repository-relative
path (portable slash notation); `source.sha256` hashes actual file bytes,
including original line endings, without reserializing the JSON.
Shared global/config ids therefore remain isolated between scenarios.

Compatibility selects the latest available schema by source `docType` only,
using the union of the contract registry and all versioned schema directories
registered with AJV. `validation.status` is
`compatible`, `incompatible`, or explicitly `unregistered` (including governance
documents without contracts), with up to 50 exact AJV errors. Incompatibility
does **not** prevent raw catalog import. Reports include per-scenario validation
counts, original partitions/lineage, source-directory counts and duplicates.
Malformed JSON, missing required source metadata, oversized items and
conflicting duplicate ids fail before writing. Byte-identical duplicate ids
within a scenario are deduplicated deterministically.

Imports are create-only: all local inputs and existing live items are
preflighted before any create; exact existing envelopes are skipped, changed
ones rejected. A racing HTTP 409 is skipped only after an exact read-back match.
There is no upsert, overwrite, or cross-partition transaction; a network failure
can leave a partial import, which can safely be rerun against unchanged inputs.

The deployment image explicitly enables `--migrate-seeds` for the approved
Charlotte/Kian fixture migration in
[reference-seed-migrations.v2026.11.json](appsettings/reference-seed-migrations.v2026.11.json).
Only the nine listed reference records can change, and only when their original
source-byte and canonical document hashes and the new source hash match the
allowlist. Every replacement uses an ETag-conditional Cosmos transaction that
also creates a `TreatyReferenceMigration` audit containing the complete previous
envelope, migration version, time and importing managed identity's client ID.
Unexpected differences still block deployment before any import writes.
Repeating a successful migration skips the already-current records. Live
submissions, decisions, bind approvals and existing audits are not reset or
changed. Ordinary imports without this flag remain strictly create-only.

Node API (`server\treaty-reference-data.mjs`):
`getReferenceRepository()` returns a singleton-client-backed repository.
`readById(scenarioId, id)` requires scenario scope.
`findByOriginalPartition(scenarioId, originalPartitionKey, sourceDocType)` uses
parameterized filters and the SDK scenario `partitionKey` option.
`collectReferenceData()` returns `{ envelopes, report, duplicates, sources }`.
`summarizeReferenceData(collection)` and
`repository.import(collection.envelopes, { verify: true })` also support
programmatic collection/import. The catalog is independent of the runtime's
canonical repository adapters.

After upgrading contracts, revalidate already-imported sources:

```powershell
npm run reference:import -- --revalidate --verify
```

This preflights every original source/hash before any writes. It creates
immutable `TreatyReferenceValidation` records in the same scenario partitions,
keyed by source SHA-256 and the exact canonical schema-set SHA-256, with the
contract registry version. The original source envelopes, including their
historical import-time validation reports, are never overwritten. Identical
revalidations are idempotent; altered sources or conflicting reports fail.
Both Node and Python revalidate embedded source documents against the active
contracts on read rather than trusting a stored compatibility flag.

### Run the Technical Pricing Agent locally

The deterministic engine reads the immutable exposure and technical-pricing
seed packages, applies assumptions version `2027.1`, and writes versioned
results only to `data/runs`. Microsoft Foundry is used only for the guarded
underwriter narrative; it never calculates or changes pricing values.

```powershell
npm run pricing:run
```

The equivalent direct CLI supports one or more `--seed` directories:

```powershell
Set-Location services\orchestrator\src\orchestrator
$env:PYTHONPATH = "."
uv run python -m technical_pricing.cli price `
  --request tpr-TR-2027-RMV-001-v1 `
  --seed ..\..\..\..\exposure-reconstruction-data-seed `
  --seed ..\..\..\..\technical-pricing-seed `
  --out ..\..\..\..\data\runs
```

The command prints the four-layer pricing table and persists a
`TechnicalPricingResult`. Each layer remains recommendation-only until an
underwriter records an accept, edit, or reject action in the Pricing tab.
Each layer has a separate **Your quoted rate** slider and percentage input.
An engine counter-offer is an unconfirmed suggestion; otherwise the initial
quote is the broker's rate. Nothing is decided until the underwriter confirms.
The existing per-layer decision POST route recomputes quote premium
(`quotedRol * limit`) and adequacy (`quotedRol / technicalRol`), validates the
reason, and records an immutable `PricingDecisionRecorded` audit. Repeating
the same save does not create another decision. Reasons are mandatory for
every decision, including broker acceptance and the engine's suggested counter.

Quotes below 95% of technical are recorded as **ESCALATED**, never completed
pricing, and emit `PricingEscalated`. After all layers are reviewed, Atlas
routes these to the existing Terms senior-underwriter approval path.
**Review senior approval** opens that referral; **Continue to terms** stays
disabled until pricing is confirmed. A declined layer blocks the handoff and
can be revised before Terms review starts. Normal quotes require every layer
to be confirmed before a typed `TermsDraftingRequest` is emitted.
Terms uses the saved quoted ROL as its `agreedRateOnLine` and preserves the
server-computed quoted premium, including fractional EUR, rather than reverting
to broker/technical premiums or rounding to whole EUR. Quote totals
are stored under `underwriterDecision.programme`; engine results and L2
recommendations remain unchanged. The v1.10.0 pricing-result contract retains
read compatibility with earlier saved decisions.

The **Pricing summary** gives a plain-language recommendation for each layer,
with broker, technical and suggested counter-offer rates formatted as percentages.
It is rendered directly from the saved engine values, without another AI call
or the raw narrative dump. These are recommendations, not confirmed quotes;
the underwriter still sets and confirms rates in the quoted-rate controls.

The Technical Pricing screen shows an always-visible, per-layer calculation
table with formulas: adjusted model blend, exposure data-quality uplift,
historical burning cost, credibility-weighted expected loss, allocated capital,
risk load, expense gross-up, reinstatement credit, minimum premium, technical
premium/ROL, broker premium, broker-vs-technical difference and broker expected
loss ratio. Data-quality uncertainty loads apply to the model exposure component
before credibility weighting, not as an additional uplift to final expected loss.
Brokerage and internal expenses are grossed up by dividing by
`1 - brokerage - internalExpense`; reinstatement credits and minimum ROL can
change the final premium.

New engine results persist their actual applied assumptions and intermediate
steps in each layer's optional `calculation` trace. This is display/provenance
data, not a change to the pricing formula. Existing immutable results remain
readable, with unrecorded steps explicitly labelled **Not recorded** rather
than inferred from current assumptions. Deploying the change does not rewrite
old pricing results; a new pricing request is needed to generate a full trace.

### Run the Terms Drafting Agent locally

The Terms Draft JSON is the source of truth. Deterministic code selects only
approved library clauses, substitutes parameters, calculates premiums and
rates, identifies referrals, and renders the tracked-change Word document.
Microsoft Foundry may draft comments and a short cover note, but it cannot
write or alter clause wording.

```powershell
npm run terms:run
```

The equivalent direct CLI accepts repeated seed directories:

```powershell
Set-Location services\orchestrator\src\orchestrator
$env:PYTHONPATH = "."
uv run python -m terms_drafting.cli draft-terms `
  --request tdr-TR-2027-RMV-001-v1 `
  --seed ..\..\..\..\exposure-reconstruction-data-seed `
  --seed ..\..\..\..\terms-drafting-seed `
  --out ..\..\..\..\data\runs
```

The command writes the immutable `TermsDraft` JSON and the `.docx` named by
the request. Underwriters resolve every escalation in the Terms tab. A pricing
referral below 95% of technical requires the Underwriting Manager acting as
`SeniorUnderwriter`. **Release to broker** first publishes
`TermsReleaseRequested`. The release proceeds only after Model Governance
returns an `ALLOWED` gate; Atlas does not send the document externally.

#### Contract document preview

**Preview contract** opens the saved draft in **Document** mode, including drafts
with outstanding referrals. **Edit** reveals section editors for letterhead,
schedule, premium wording, missing loss definitions, additional conditions,
security/subscription, law/jurisdiction and signing details, plus individual
clause and subjectivity editors. Every save requires a reason and creates a new
audited draft version; released drafts remain read-only. Confirmed rates, limits,
financial source inputs, calculated premiums, signatures and approval records
cannot be overwritten by these editors. The recipient's
**Prepared for** label and preview controls are outside the contract.

The A4-style preview contains Articles 1–8, every saved subjectivity, a signing
schedule, Appendix A and an approval block. Schedule facts come from the draft's
referenced `TreatyTerms`; clause text and versions remain those selected in the
saved draft. Unselected library wording is never silently adopted. Missing
contract type, payment terms, ultimate-net-loss wording, governing law, signatures
and other unavailable facts appear as amber **TBC** placeholders.

`GET /api/terms-drafts/:reference/preview` recomputes layer deposits from the
confirmed quoted rate (carried by the existing `agreedRateOnLine` field) times
limit, programme totals, M&D from the source/rules percentage, and unrounded
deposit/GNPI ratios. It does not trust cached premium totals or substitute broker
or technical rates. Money uses currency codes and full amounts; adjustment rates
are displayed to three decimal places. Existing immutable drafts are not rewritten.

Configure letterhead in `appsettings/organization.json` under `contractLetterhead`:
`legalName`, `addressLines` and an optional root-relative `logoPath` such as
`/assets/reinsurer-logo.svg` (place the file under `public/assets`). The configured
organisation name is the logo fallback. No legal entity or address is fabricated
from the trading name.
The configured Alpenkreuz Re defaults use the supplied logo and contact details.
Letterhead edits default to also updating organisation defaults for future
contracts; uncheck the option for a draft-only change. Defaults are stored as
immutable, attributed snapshots in the results container under
`contract-letterhead/`, or the equivalent directory under `DATA_RUNS_DIR` locally.
If updating defaults fails after the draft is saved, the UI says so and offers
**Retry letterhead defaults** without saving the draft a second time.

Manual details reopen underwriter review; manual legal wording and clause edits
require both underwriter and Legal review. Editing again invalidates approvals
for the changed section, without clearing unrelated pricing approvals.
Legal authority is not granted by work-item ownership or by creating an Entra
user; the signed-in user still needs an explicitly configured approval role.
There is not yet a configured Legal profile/action in the workbench, so adding
the Legal reviewer workflow remains a separate setup task.
**Export Word** is disabled while document reviews remain open; the UI lists
those blockers. Export uses the same saved preview data, including manual edits,
quoted-rate-derived amounts, currency and letterhead. Exporting does not require
release or send anything externally; an unreleased export is labelled DRAFT.

**Print / Save as PDF** prints only the document, even from Edit mode, with A4
margins, article page breaks, unsplit table rows, and paged UMR/treaty/version/date
footers with **Page X of Y**. Use current Chrome or Edge for CSS paged-margin
footers; disable the browser's own headers/footers in its print dialog if enabled.
The draft watermark remains until explicit release approval and outstanding
document reviews are cleared. `READY_FOR_RELEASE` alone is not approval; release
is not evidence of agreement or signature, so rates remain labelled **quoted**.
Open referrals appear next to the affected term/clause and in Appendix A.
An underwriter approval is never relabelled as Legal sign-off.

### Run the Model Governance Agent replay

Model Governance runs continuously in the background rather than as a final
pipeline step. Its deterministic policy engine consumes the append-only
`AuditEvent` stream, places and clears treaty holds, records DORA incidents,
and controls the Terms release gate. The optional LLM can summarize a final
governance record only; it cannot perform policy checks or change findings.

```powershell
npm run governance:run
```

Equivalent direct invocation:

```powershell
Set-Location services\orchestrator\src\orchestrator
$env:PYTHONPATH = "."
uv run governance-replay `
  --events ..\..\..\..\model-governance-seed\87_event_stream.jsonl `
  --seed ..\..\..\..\model-governance-seed `
  --out ..\..\..\..\data\runs
```

The replay writes `governance_result.json` and prints every status transition
and finding. Live events are also appended to
`data\runs\events\<treatyId>.jsonl`; governance checkpoints, state, final
records, portfolio alerts, and the DORA register remain immutable evidence
under `data\runs\governance`.

### Intake input previews

The four required input cards retain their file summaries and offer **File / Visualise**
tabs after successful parsing. Each preview opens a keyboard-accessible full-screen
dialog with three views; Escape or Close returns focus to its maximise button.
Cards retain their fixed height except the Broker slip Visualise tab, which expands
to keep its proportional tower and layer details readable. Removing a file clears its preview.

- **Exposure schedule:** year-on-year state bars, an offline German states map,
  state/LoB treemap and Nordmarsch top sites. Optional uploaded site-geocodes CSVs
  replace explicitly approximate state anchors. Treemap labels adapt to tile
  brightness for AA contrast; narrow screens scroll the chart to retain legible
  text, with full values and data-quality details available on hover or focus.
  The bundled Natural Earth
  boundaries are public domain; attribution accompanies the assets in
  [public/assets](public/assets/). No map tiles or external map service are used.
- **Loss triangles:** incurred/paid heatmaps, development curves and reserves
  comparisons. Missing accident years remain visible; future development is blank.
  A matching programme's loss-history reference is preferred when available, with
  EUR converted to millions; otherwise the uploaded workbook is read directly.
- **Cat model outputs:** OEP/AEP curves, layer loss costs and peril AALs with run
  provenance. Bands use parsed slip layers when available; differences are flagged.
- **Broker slip:** the agent's hash-verified extracted terms, not browser-side Word
  parsing, drive the tower, expiring comparison and key-terms views. Expiring terms
  are selected from the matching programme, never an unrelated treaty.
  During extraction, the file summary shows the live processing status without
  a duplicate reading placeholder or shaded stripes.
  The compact preview uses a to-scale tower with hatched additional limit, layer
  premium details and the uploaded model's 100/250-year OEP markers and AAL note.
  Missing model data is explicitly labelled. Pure calculations and focused tests
  live in `src/features/slip/`. With Vite running, the Playwright helper
  `smokeSlipCompact(page, { baseURL })` in `scripts/slip-compact-smoke.mjs` verifies
  the complete 420px card, proportional bands, leader alignment, keyboard highlight
  and unchanged File summary using the parsed sample sources. It also checks all
  three maximised tabs at 1280px and 1920px and Escape/focus return.
  The maximised views share the scaled tower, a reconciled premium bridge and
  grouped key terms with separate placement/cover timeline scales. Supplemental
  terms come from the extracted slip; absent clause lists, dates or payment terms
  are labelled rather than inferred from the mockups. Clause matches use the
  matching programme's reference library and flag changed/unmatched wording.

Previews are read-only and do not change underwriting inputs, approvals or workflow
status. XLSX parsing uses a bounded lightweight ZIP reader and native XML parsing;
unsupported or invalid preview sources show an error on File instead of invented
chart data. Existing XLS/CSV uploads remain supported as files.

The New Submission page uses the real same-origin API. Local API execution requires `az login`,
network access to the private endpoints, and these environment variables:

```text
STORAGE_BLOB_ENDPOINT=https://stamadealdeskfn01.blob.core.windows.net/
SUBMISSIONS_CONTAINER_NAME=submissions
INTAKE_RESULTS_CONTAINER_NAME=intake-results
SERVICE_BUS_NAMESPACE_FQDN=dealdesk-routing-swe-fn-01.servicebus.windows.net
SERVICE_BUS_INPUT_QUEUE_NAME=submission-intake
```

In Azure, Bicep supplies these settings to App Service. App Service uses its system-assigned
managed identity; no storage key, Service Bus connection string, or SAS token is used.

The App Service deployment artifact is self-contained. The GitHub Actions workflow packages
`dist/`, `server.mjs`, the complete `server/` module tree, and lockfile-pinned production
dependencies. Keep these files together because the Node entry point imports the submission API
and WebSocket handlers from `server/`.

The same workflow validates the Python intake-worker tests, builds an immutable ACR image tagged
with the Git commit SHA, deploys the App Service package, updates
`aca-ama-dealdesk-intake-01` to that image, and reports the active Container App revision.

## Demo sign-in

Use any valid `@alpenkreuz.ch` email address with any non-empty password for Alpenkreuz Re AG. Unlisted addresses receive a synthetic Treaty Underwriter profile. The predefined accounts below retain their role-specific access:

Existing browser sessions migrate to the new email domain on reload, retaining
user IDs, roles and access to saved submissions. Historical audit records retain
the email addresses recorded when the original actions occurred.

The default underwriter is Charlotte Waltson, with the greeting
"Welcome Charlotte". Existing Maya sessions restore this profile on reload,
keeping the same `usr-underwriter` identity and access to saved submissions.

| Email | Role |
|---|---|
| `charloette@alpenkreuz.ch` | Treaty Underwriter |
| `elena.rossi@alpenkreuz.ch` | Underwriting Manager |
| `noah.williams@alpenkreuz.ch` | Pricing Actuary |
| `aisha.rahman@alpenkreuz.ch` | Model Risk Reviewer |
| `lucas.meyer@alpenkreuz.ch` | Compliance Reviewer |
| `sofia.andersson@alpenkreuz.ch` | Platform Administrator |

The selected demo identity is stored in browser local storage so refreshes preserve the session. Use the profile menu to sign out or switch roles. Only the Treaty Underwriter role can record the final bind decision.

## Prototype roles

- Treaty underwriter: reviews facts, pricing, wording, exceptions, and records the final decision.
- Underwriting manager: supplies four-eyes approval above delegated authority.
- Pricing actuary: reviews approved pricing inputs and adapter outputs.
- Model-risk reviewer: inspects versions, confidence, controls, and overrides.
- Compliance reviewer: uses the evidence mapping as a review aid.
- Platform administrator: configures approved versions and access policy.

## Included scenarios

1. **Rheinland Mutual** — deterministic R1–R9 reconstruction with 27 findings and 13 escalations.
2. **Alpine Mutual** — standard submission progressing through pricing review.
3. **Nordstern Industrie** — missing attachment and subject premium; automation stops at intake.
4. **Meridian Coastal** — material exposure delta and delegated-authority exception.
5. **Bermuda Arc Re** — bind-ready scenario requiring a rationale and four-eyes approval.

All cedants, brokers, documents, people, and values are fictional.

## Workbench areas

- Submission queue with search and status filtering
- Source-document and provenance-linked extracted facts
- Prior/current exposure reconstruction across programme, region, line of
  business, region × line of business, model, layer, and loss-history checks
- Controlled L3 restatement, imputation, reconciliation, and escalation actions
- Deterministic scenario pricing with assumptions separated from recommendations
- Approved clause sources, unresolved variables, and prior-year redlines
- Human exception and approval inbox
- Exportable JSON decision trail
- Continuous model-governance dashboard
- Human-only bind confirmation with delegated-authority guardrails

## Architecture

The React workbench is served by a Node.js App Service that exposes the submission API.
Submission drafts, source documents, file metadata, and manifests are stored under one
submission-scoped prefix in private Blob Storage. The API publishes Blob-reference messages
to Service Bus for the private Submission Intake Container App, which uses Document
Intelligence and Microsoft Foundry. See [Architecture](docs/architecture.md).

ZIP children are classified as one bundle. The intake worker extracts PDFs and scanned
images with Azure Document Intelligence, reads DOCX OpenXML locally (paragraphs, tables,
headers/footers and notes), and reads XLSX/XLS/CSV values directly (including cached
formula results). It then makes one Foundry call that first classifies each document and
then performs cross-document reconciliation. Findings retain severity, evidence references,
agent/version, model deployment, extraction method, and file hash provenance.
Native Word/spreadsheet extraction makes no Document Intelligence call; semantic interpretation
still uses Foundry. Textless/corrupt Word files are explicitly rejected; scanned pages
should be uploaded as PDFs/images. Saved worker extraction artifacts determine provenance,
so recovering older service-extracted Word batches does not relabel them as native.
Treaty fields show one compact extraction summary plus field-level source, verbatim evidence,
confidence, conflict, and user-edit states; manually entered and system-default values are not
presented as AI output.

Drafts are auto-saved; underwriters share underwriter-created drafts while other users
remain scoped to their own. The creator is immutable provenance, not the treaty's Owner.
Meaningful auto-saved drafts and
drafts explicitly saved with **Save and close** appear in the submission queue with a Draft
status. Opening a Draft row restores its treaty details, uploaded document metadata,
classification results, and any processing that still needs to resume.

ZIP uploads are expanded in an isolated operating-system temporary directory. The API rejects
encrypted entries, symbolic links, path traversal, nested archives, unsupported types, more
than ten files, expanded content above 200 MB, and suspicious compression ratios. The
temporary directory is removed in a `finally` block. Each accepted entry receives its own
file ID and Blob metadata record before format-specific extraction and classification
by the Azure OpenAI-backed intake agent.

## Security and governance

This prototype includes UI and domain guardrails but does not provide production authentication, authorization, immutable persistence, malware scanning, encryption, or tenant isolation. Those integration boundaries and abuse cases are documented in [Security and governance](docs/security.md).

## Demo reset

Use the profile menu to sign out or, as the configured demo reset administrator,
choose **Reset demo treaty** for the current configured demo treaty. Reset requires
confirmation and preserves audit history and existing Outlook drafts.

## Limitations

- No real insurer or broker data; synthetic examples only.
- Authentication is a local `@alpenkreuz.ch` dummy-login simulation and is not a security boundary or Entra ID integration.
- The audit export is generated locally and is not cryptographically signed.
- Pricing calculations are deterministic demonstration fixtures, not actuarial advice.
- Regulatory mappings are review aids only, not legal advice or compliance certification.
- No business outcome, loss-ratio improvement, or regulatory compliance claim is made.
