# Atlas Underwriting Workbench

Atlas brings a treaty reinsurance renewal into one supervised workflow: from the
broker's submission to exposure review, technical pricing, contract wording,
quote approval and the underwriter's final decision.

## What the solution does

The workbench helps an underwriter:

1. **Prepare a submission.** Upload broker documents or receive them from a
   connected mailbox. Atlas extracts treaty facts, normalizes supporting data,
   and highlights missing information and conflicting documents.
2. **Review the exposure.** Compare current and prior-year exposure, catastrophe
   model results and loss history. Resolve findings and confirm the exposure
   basis before moving to pricing.
3. **Assess technical pricing.** Review deterministic calculations, assumptions,
   layer results and the difference between technical and quoted terms.
4. **Draft and approve wording.** Build terms from approved clauses, identify
   deviations and Legal referrals, and obtain an independent Senior Underwriter
   approval where delegated authority requires it.
5. **Release the quote and record the outcome.** Prepare an Outlook draft for
   human review and sending. Where enabled, record the firm order and let the
   authorized underwriter bind the agreed terms.

Source-linked facts and a decision trail connect these stages. Reviewers can see
where a value came from, what changed, who made the decision and which version
was approved.

Atlas also provides:

- **A work-first HOME page:** assigned submissions, outstanding exceptions,
  renewal deadlines and governance holds.
- **Broker relationship context:** Microsoft Work IQ summarizes the signed-in
  underwriter's broker correspondence and internal Teams discussions, with
  separate attribution and source links.
- **A Swiss reinsurance market pulse:** Microsoft Web IQ supplies public news,
  article thumbnails and a short underwriting-impact summary.
- **An optional voice demonstration:** the Drive experience uses Azure Voice
  Live to discuss an accessible submission and retrieve its supporting evidence.

**Humans retain authority.** Agents do not release quotes or bind treaties.
Senior Underwriters approve quotes; underwriters release them and, where
enabled, bind them. Atlas creates Outlook drafts, not sent messages. Missing
facts remain explicit gaps rather than invented values.

This is a demonstration solution, not certified actuarial advice, legal advice
or a claim of production readiness. Sample scenarios are illustrative; business
outputs and operational controls require validation before production use.

## Solution architecture

![Atlas Azure solution architecture](docs/atlas-azure-solution-architecture.svg)

[Open the architecture diagram at full size](docs/atlas-azure-solution-architecture.svg).
The diagram shows the component topology. The checked-in Bicep parameters are
the source of truth for deployment regions, model versions and SKUs.
The supplied diagram's `GlobalStandard` model label differs from the current
`DataZoneStandard` deployment profile; the diagram is included unchanged.

### Main components

| Component | Responsibility |
| --- | --- |
| **React, TypeScript and Vite** | The browser workbench: submission review, pricing, wording, approvals and evidence. |
| **Node.js on Azure App Service** | Serves the UI and API, enforces authorization, persists user actions and publishes live progress over WebSockets. |
| **Microsoft Entra ID and App Service Authentication** | Authenticate users and supply trusted identities and role claims to the backend. |
| **Azure Logic Apps** | Receives broker email through the Office 365 connector and submits its documents to the intake API. |
| **Azure Service Bus** | Carries intake commands, agent results and human-review handoffs without putting document bytes into queue messages. |
| **Python workers on Azure Container Apps** | Run submission intake and the treaty orchestration/specialist workflow for exposure reconstruction, technical pricing, terms and governance. |
| **Azure Blob Storage** | Holds source documents, extraction artifacts and submission processing results. |
| **Azure Cosmos DB for NoSQL** | Holds reference data, workflow state, approval snapshots, review evidence and cached context. |
| **Azure Document Intelligence** | Extracts PDFs and scanned documents. Word and spreadsheet files use native parsing where supported. |
| **Microsoft Foundry / Azure OpenAI** | Provides document interpretation, drafting and grounded summaries. Deterministic calculations remain separate from generated narrative. |
| **Azure AI Search** | Provides submission-scoped keyword/vector retrieval and source citations, using embeddings from Azure OpenAI. |
| **Microsoft Work IQ and Web IQ** | Supply user-delegated Microsoft 365 context and public market news respectively; they are separate data and authentication paths. |
| **Azure Container Registry and GitHub Actions** | Store immutable worker images and tested release packages, then deploy the selected components. |
| **Application Insights and Log Analytics** | Support application and worker monitoring and diagnostics. |

### How a submission moves through the system

1. A browser upload or mailbox-triggered Logic App reaches the Node API.
2. The API stores the submission and source files in Blob Storage and publishes
   references to the `submission-intake` queue.
3. The intake worker extracts and classifies the documents, writes normalized
   artifacts and publishes results to `agent-results`. Search indexing runs
   alongside intake and is not the source of financial calculations.
4. Confirmed intake and explicit review actions advance the exposure, pricing
   and terms stages. The orchestrator coordinates typed handoffs; findings,
   missing inputs and authority breaches stop progression for human review.
5. The workbench reads the saved results and presents progress, evidence,
   exceptions and approval actions. Quote approvals are tied to the exact terms
   snapshot; changing the terms can require a new approval.

The versioned [JSON contracts](contracts/README.md) define the boundaries between
the Node API and Python services. Service-specific details live in the
[intake service](services/submission-intake/README.md) and
[orchestrator](services/orchestrator/README.md) documentation.

### Identity, data boundaries and controls

- **User authorization is server-side.** Trusted Entra claims determine
  underwriting and approval authority. Demo profiles, display names and browser
  role selectors do not grant permission.
- **Azure service access uses managed identities.** Bicep defines resource-scoped
  permissions, VNet integration and private endpoints for the configured data
  and AI services. Private-service maintenance requires the corresponding
  network and DNS access.
- **Work IQ uses the user's delegated access.** The server obtains its token
  from the signed-in Easy Auth session and calls only the read-only `fetch` and
  `retrieve` tools. Broker email and internal Teams/meeting sources remain
  separately labelled, including colleague email in Internal. Teams chats and
  channel messages are searched independently of broker email, using any matching
  cedent, UMR, treaty or largest-account client from the saved submission brief.
  Cached summaries are isolated by submission, tenant and user; raw correspondence
  and tokens are not stored in the cache or shared server logs.
- **Web IQ receives public queries only.** Queries come from configuration,
  never from a submission, broker or cedent. The shared news cache refreshes at
  most every six hours and retains summaries, article metadata and optional
  thumbnail URLs, not article bodies or image bytes. Missing or broken images
  have a readable fallback.
- **Evidence is retained with the decision.** Versioned artifacts, source
  references, actor information and hash-chained review events support review
  and audit. Application-enforced append-only records do not replace storage
  retention, backups or an independently anchored audit ledger.

## How to deploy

Infrastructure provisioning and application releases are separate:

- **Bicep** provisions Azure resources, networking and role assignments.
- **GitHub Actions** validates, packages and deploys application code.

For an existing Atlas environment, do not reprovision infrastructure just to
release a UI or backend change.

### 1. Prepare the Azure environment

You need an Azure subscription, an infrastructure operator able to provision
resources and assign roles, and sufficient quota for the selected AI models.
Review regional availability and processing geography before provisioning.

The infrastructure entry points are:

| File | Purpose |
| --- | --- |
| [Bootstrap template](infra/fresh-environment-bootstrap.bicep) and [parameters](infra/fresh-environment-bootstrap.bicepparam) | Create the registry, GitHub OIDC identity/federation and worker image-pull identities. |
| [Main template](infra/main.bicep) and [environment parameters](infra/main.new-tenant.bicepparam) | Provision the application, workers, data/AI services, reference-import job, networking and scoped permissions. |

For a new environment:

1. Create or select the target resource group. Customize both parameter files
   for the environment, including globally unique resource names and GitHub
   repository/federation identifiers. The supplied profile targets Sweden Central.
2. Apply the bootstrap template.
3. Make the initial `submission-intake` and `treaty-orchestrator` images available
   in the registry under the same immutable tag. Initial image publication
   requires registry push access; do not start a normal application release
   before its target services exist.
4. Set `ATLAS_IMAGE_TAG` to that published tag and supply `ATLAS_INTAKE_KEY`
   securely, then apply the main template.

Example infrastructure commands, after customizing the parameter files:

```powershell
az deployment group create `
  --resource-group "<resource-group>" `
  --template-file .\infra\fresh-environment-bootstrap.bicep `
  --parameters .\infra\fresh-environment-bootstrap.bicepparam

$env:ATLAS_IMAGE_TAG = "<published-image-tag>"

az deployment group create `
  --resource-group "<resource-group>" `
  --template-file .\infra\main.bicep `
  --parameters .\infra\main.new-tenant.bicepparam
```

These commands provision infrastructure; they do not replace the GitHub Actions
application release. Bicep does not complete interactive mailbox consent,
Microsoft 365 licensing or the Web IQ portal binding.

### 2. Configure sign-in and external integrations

Configure these once for the target environment; preserve existing registrations
and grants when updating an already-running deployment.

| Integration | Required setup |
| --- | --- |
| **Entra sign-in** | Enable App Service Authentication and its token store. Use the web callback `https://<app-host>/.auth/login/aad/callback` and configure the confidential-client secret setting referenced by Easy Auth. |
| **Underwriting roles** | Assign the web application's roles to the appropriate users. The server maps `Underwriter.Write` to `Underwriter` and `Underwriter.Approve` to `SeniorUnderwriter` using the [role mapping](appsettings/entra-role-mappings.v2026.11.json). |
| **Outlook drafts** | Grant delegated Graph `Mail.ReadWrite` with the required consent. Request `openid profile email offline_access https://graph.microsoft.com/Mail.ReadWrite` at sign-in. Users need an Exchange Online mailbox. `Mail.Send` is not required. |
| **Email intake** | Authorize the Office 365 connector for the intended mailbox and filters. The Logic App and intake API must use the same securely supplied `ATLAS_INTAKE_KEY`. |
| **Work IQ** | Grant delegated `api://workiq.svc.cloud.microsoft/WorkIQAgent.Ask` to the web application and ensure the user's Microsoft 365 access/licensing is in place. This integration is user-delegated, never an application-only worker call. |
| **Web IQ** | Create/connect a resource in the [Web IQ portal](https://webiq.microsoft.ai/profiles) and bind the App Service managed identity's client ID. The backend requests `https://api.microsoft.ai/.default`. Set `WEBIQ_APP_ID` if profile selection is needed. |

Use Key Vault references for new secrets. If Web IQ managed identity cannot be
used for a resource, store a new API key in Key Vault and reference it through
`WEBIQ_API_KEY`; do not reuse the Easy Auth secret. The existing demo retains its
current `MICROSOFT_PROVIDER_AUTHENTICATION_SECRET` setting.

The main template supplies core runtime settings. The principal setting groups
are listed below; use the relevant service's environment example for its exact
requirements.

| Area | Settings |
| --- | --- |
| Storage and messaging | `STORAGE_BLOB_ENDPOINT`, container names, `SERVICE_BUS_NAMESPACE_FQDN` and queue names |
| Workflow state | `DATA_PROVIDER=cosmos`, `COSMOS_ENDPOINT`, `COSMOS_DATABASE_NAME`, `COSMOS_REFERENCE_CONTAINER_NAME` |
| Model access | `FOUNDRY_PROJECT_ENDPOINT` for workers, `AZURE_OPENAI_ANALYSIS_ENDPOINT` for backend summaries, `FOUNDRY_MODEL_DEPLOYMENT_NAME` |
| Document extraction | `DOCUMENT_INTELLIGENCE_ENDPOINT` on the intake worker |
| Search and embeddings | `AZURE_SEARCH_ENDPOINT`, `AZURE_SEARCH_INDEX`, `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_EMBEDDING_DEPLOYMENT`, `EMBEDDING_DIMENSIONS` |
| Work IQ | `WORKIQ_ENDPOINT=https://workiq.svc.cloud.microsoft/mcp`, `WORKIQ_SCOPE=api://workiq.svc.cloud.microsoft/WorkIQAgent.Ask` |
| Public news | Optional `WEBIQ_NEWS_QUERIES` JSON array and `WEBIQ_APP_ID`; defaults supply the Swiss reinsurance queries |
| Optional experiences | `VOICELIVE_*` for voice, `DEMO_MODE` for the Drive demo, and build-time `SHOW_BIND_STEPS=true` to expose firm-order/bind controls |

Environment examples: [web/API](.env.example),
[intake worker](services/submission-intake/src/submission_intake/.env.example) and
[orchestrator](services/orchestrator/src/orchestrator/.env.example).
Replace example endpoints; never commit populated environment files or tokens.

### 3. Configure GitHub Actions and release the application

Set these GitHub repository **variables**, not client-secret credentials:

| Variable | Value |
| --- | --- |
| `AZURE_CLIENT_ID` | Client ID of the GitHub OIDC deployment identity, not the web sign-in registration or Web IQ AppID |
| `AZURE_TENANT_ID` | Target Entra tenant ID |
| `AZURE_SUBSCRIPTION_ID` | Target Azure subscription ID |

The federated credential must match the repository's actual OIDC subject,
including its immutable repository identifiers. The checked-in workflows also
pin the existing tenant, subscription, registry and application names. Update
those target checks together with the infrastructure configuration before using
the workflows for another environment.

The normal release path is:

1. Merge or push the reviewed change to `main`.
2. [Atlas CI](.github/workflows/ci.yml) validates affected components, runs the
   applicable tests and builds the web package and worker images.
3. [Deploy Atlas](.github/workflows/main_ama-dealdesk-adafc151.yml) follows a
   successful main-branch CI run and deploys its exact tested commit.
4. The release runs the private reference-import job, updates changed
   components, and checks application health, contracts and data readiness.

The reference importer is create-only with read-back verification; it is not a
read-only check or a startup task on every App Service restart. Conflicting
reference data stops the release rather than being overwritten automatically.
Keep `initializeReferenceDataOnStartup=false` and the normal startup command
`npm start`.

Releases compare against the last successful release baseline in the private
registry. Failed or cancelled changes remain included in the next release.
Documentation-only changes do not deploy the application; infrastructure-only
changes do not apply Bicep. To retry the same tested release, rerun **Deploy
Atlas**, rather than rebuilding it through CI.

### 4. Verify the deployment

- Sign in as an underwriter and confirm the HOME queue loads.
- Upload a representative submission or receive a test broker email. Confirm
  intake completes, source links open and the reviewed workflow can advance.
- Check that quote approval and release follow the assigned human roles.
  Creating an Outlook draft must not send it.
- If enabled, verify broker context under the signed-in user's access and market
  news independently of submission processing.
- Review the Actions smoke checks for `/api/health`, `/api/contracts/versions`
  and `/api/health/data`, plus worker logs for failed or blocked processing.

The news cache keeps its six-hour refresh limit across releases. Existing cached
articles without thumbnails gain pictures on the next normal refresh.

In **Broker relationship**, **Refresh** forces a live request without using the
stored fallback or an already-running request. The last successful fetch time
remains visible if that attempt fails. **Inspect Internal response** also forces
a live request and shows the exact discovered-schema arguments, raw structured
Internal responses and source-rejection counts in the signed-in browser and its
console only. Credentials and policy-protected content are redacted; diagnostic
responses are not persisted. Work IQ searches the Microsoft 365 index, so a newly
created Teams message might not be retrievable immediately.

### Local development

Use Node.js 22 LTS and npm. Python 3.13 and `uv` are required for worker
development and the full test suite's native-document fixtures.

```powershell
npm ci
Copy-Item .env.example .env.local
```

Edit `.env.local` for your environment, authenticate your local Azure identity
where required, then run `npm run dev`. Private Azure endpoints require suitable
network access; a local UI does not emulate the cloud services. Delegated
Microsoft 365 features require the deployed Easy Auth session.

Use `npm run lint`, `npm test` and `npm run build` for application validation.
Before the full test suite, restore its fixture dependencies with
`uv sync --frozen --project .\services\submission-intake\src\submission_intake`.
Contract-generation and service-specific commands belong in the
[contracts](contracts/README.md), [intake](services/submission-intake/README.md)
and [orchestrator](services/orchestrator/README.md) guides.
