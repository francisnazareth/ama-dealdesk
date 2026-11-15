# Atlas Workbench: Azure architecture

**Resource group:** `rg-ama-2027`  
**Subscription:** `ce7a58d1-520e-4caa-9d50-a91a2b6d9066`  
**Tenant:** `33b4c8cd-cf87-4722-91c2-a7c23b67b41d`  
**Workload region:** Sweden Central  
**Base configuration verified:** 12 November 2026\
**AI Search and Voice Live refreshed:** 15 November 2026\
**Email intake end-to-end verified:** 14 November 2026 (UTC+03)\
**Inventory:** 50 ARM resources listed on 15 November 2026, plus the selected child resources listed below.

## Overview

Atlas runs its React interface and Node.js API on Linux App Service. Azure Service
Bus connects the API to the submission-intake worker and treaty orchestrator in an
internal Container Apps environment. Private endpoints provide access to Blob
Storage, Cosmos DB for NoSQL, Document Intelligence, Microsoft Foundry and Azure AI Search.
Application identities use Microsoft Entra ID and resource-scoped data-plane
permissions; separate user-assigned identities pull container images.

Azure AI Search supplies submission-scoped hybrid retrieval and source citations.
The API indexes email text; the intake worker indexes attachment text. Both generate
1536-dimensional embeddings using `text-embedding-3-small` in the same Foundry
account. Drive voice runs through an in-process App Service relay to Foundry
Voice Live and the deployed `gpt-realtime-2.1` model. Search has public network
access disabled and is reached through its private endpoint and VNet-linked DNS
zone. Foundry retains its private endpoint but also currently permits public
network access. Application clients authenticate with Entra ID, not API keys.

GitHub Actions uses OIDC to deploy the web app and immutable agent images.
Resource and container logs flow to Log Analytics, with workspace-linked
Application Insights and a failure-anomaly alert. This is a configuration
snapshot, not a claim that every route or telemetry stream has been exercised.
The resource group's metadata location is **East US**; its regional workloads
are in **Sweden Central**. DNS zones, DNS links and the alert are global resources.

**The Logic App now targets the Atlas intake API with the matching intake key.**
The enabled workflow posts to
`https://atlas-workbench-ce7a58d1.azurewebsites.net/api/intake/submissions`.
Its key was verified against the App Service setting without exporting the value.
Chunked transfer is still enabled. The Bicep version retains this endpoint and
uses a secure `ATLAS_INTAKE_KEY` parameter, a single JSON request and protected
HTTP run history. Those configuration differences are documented below.
A fresh five-document broker email passed end-to-end intake on 14 November
(UTC+03): HTTP 202, matching original sizes and hashes, five normalized artifacts
and no processing errors. Processing completed in about three minutes.

## Architecture overview

[Open the scalable SVG diagram](rg-ama-2027-architecture.svg).

![Atlas Workbench Azure architecture](rg-ama-2027-architecture.svg)

The SVG is self-contained and works offline. The following Mermaid diagrams
provide the detailed application, network and operations views.

### Application and data flow

**Email path:** Email from broker -> Underwriter mailbox -> Azure Logic App ->
Atlas intake API. The Office 365 trigger, submission preparation and HTTP POST
are shown inside one Logic App workflow, not as separate intake applications.
The trigger uses the separately provisioned `office365` API connection resource;
grouping it with the workflow shows its logical use, not an ARM parent-child
relationship.

```mermaid
graph LR
  BROWSER["Underwriter / presenter<br/>Browser"]
  BROKER["Email from broker<br/>Submission + attachments"]
  MAILBOX["Underwriter mailbox<br/>Exchange Online / shared inbox"]

  subgraph LOGIC["Azure Logic App / la-email-from-broker / Consumption"]
    O365["Office 365 email trigger<br/>office365 connection / delegated OAuth"]
    PREPARE["Prepare submission<br/>Extract UMR + attachment files"]
    HTTP["HTTP action<br/>POST /api/intake/submissions"]
  end

  subgraph WEB["Public web entry point"]
    PLAN["asp-atlas-ce7a58d1<br/>Linux / P0v4"]
    APP["atlas-workbench-ce7a58d1<br/>React UI + Node.js 22 API"]
    VOICE["Voice relay + server tools<br/>In-process App Service capability"]
    PLAN -->|"Hosts"| APP
    APP -->|"Hosts in the same process"| VOICE
  end

  subgraph SB["sb-atlas-ce7a58d1 / Standard / public TLS endpoint"]
    Q_IN["submission-intake"]
    Q_RESULTS["agent-results"]
    Q_REVIEW["human-review"]
  end

  subgraph ENV["cae-atlas-ce7a58d1 / internal Container Apps / Consumption"]
    INTAKE["aca-atlas-intake-ce7a58d1<br/>1 vCPU / 2 GiB / 0-3 replicas"]
    ORCH["aca-atlas-orchestrator-ce7a58d1<br/>0.5 vCPU / 1 GiB / 0-1 replicas"]
  end

  subgraph PRIVATE["Private-link PaaS services / Foundry also enables public access"]
    SEARCH["Azure AI Search / ai-search-ama-vectordb<br/>Standard / Private Link / public access disabled"]
    BLOB["statlasce7a58d1 / Standard_LRS<br/>submissions + intake-results + diagnostics"]
    COSMOS["cosmos-atlas-ce7a58d1 / NoSQL<br/>atlas-dealdesk / treaty-reference-data"]
    DI["di-atlas-ce7a58d1<br/>Document Intelligence / S0"]
    subgraph FOUNDRY["foundry-atlas-ce7a58d1 / Microsoft Foundry / S0"]
      PROJECT["Foundry project: atlas"]
      MODEL["Account model deployment: gpt-6.1-sol<br/>GlobalStandard / capacity 125"]
      REALTIME["Voice Live: gpt-realtime-2.1<br/>DataZoneStandard / capacity 10"]
      EMBED["text-embedding-3-small<br/>1536-dimensional client-generated embeddings"]
      PROJECT -->|"Configured model"| MODEL
    end
  end

  BROWSER ==>|"HTTPS: UI, ZIP upload, API"| APP
  APP -->|"Live updates: WebSocket / demo SSE"| BROWSER
  BROWSER <-->|"WSS /api/voice/ws: audio and captions"| VOICE
  VOICE <-->|"Voice Live SDK: audio and tool events / Entra ID"| REALTIME
  VOICE -->|"Server-side search_submission tool"| SEARCH
  SEARCH -->|"Grounded excerpts and source citations"| VOICE
  APP -->|"Immediate email indexing + hybrid retrieval"| SEARCH
  INTAKE -->|"Attachment chunk indexing"| SEARCH
  APP -->|"Query + email embeddings / Entra ID"| EMBED
  INTAKE -->|"Attachment embeddings / Entra ID"| EMBED
  BROKER -->|"Email delivery"| MAILBOX
  MAILBOX -->|"Poll every minute; inbox / sender / UMR filters"| O365
  O365 -->|"New email and attachments"| PREPARE
  PREPARE -->|"Submission JSON"| HTTP
  HTTP -->|"HTTPS POST /api/intake/submissions + matching intake key"| APP
  APP -->|"Source files, drafts, jobs and result reads"| BLOB
  APP ==>|"Intake commands"| Q_IN
  APP -->|"Workflow handoff events"| Q_RESULTS
  Q_IN ==>|"Receive"| INTAKE
  BLOB -->|"Read source documents"| INTAKE
  INTAKE -->|"Write normalised results"| BLOB
  INTAKE -->|"Extraction"| DI
  INTAKE -->|"Model access"| PROJECT
  INTAKE ==>|"Typed results"| Q_RESULTS
  Q_RESULTS ==>|"Receive"| ORCH
  ORCH -->|"Workflow artifacts"| BLOB
  ORCH -->|"Model access"| PROJECT
  ORCH -->|"Reference data"| COSMOS
  ORCH -->|"Intake command capability"| Q_IN
  ORCH -.->|"When human review is required"| Q_REVIEW
  APP -->|"Reference-data access"| COSMOS
  APP -->|"Role-granted extraction access"| DI
  APP -->|"Role-granted model access"| PROJECT

  classDef azure fill:#eef6ff,stroke:#0078d4,color:#1b2433;
  classDef private fill:#edf8f3,stroke:#13795b,color:#1b2433;
  class APP,PLAN,VOICE,LOGIC,O365,PREPARE,HTTP,INTAKE,ORCH,Q_IN,Q_RESULTS,Q_REVIEW azure;
  class SEARCH,BLOB,COSMOS,DI,PROJECT,MODEL,REALTIME,EMBED private;
```

Accepted email requests and ZIP uploads feed the same server intake pipeline.
The processed-mail move follows successful HTTP
acceptance, not completion of AI processing. The app persists asynchronous intake
jobs and artifacts in Blob Storage; receipt and completion events refresh the UI.
The `/drive` page receives mail notifications over the backend's demo SSE channel.

#### AI Search and realtime voice - 15 November 2026

The original SVG omitted both integrations. This refresh checked the live resource
inventory, a whitelist of non-secret App Service settings, Search configuration,
Foundry deployments and private DNS, and the runtime code:

- **Search:** `ai-search-ama-vectordb`, Standard, one replica and one partition,
  public network access disabled, semantic tier `free`. The configured index is
  `atlas-submissions`. The API performs keyword-plus-vector queries with semantic
  ranking, filters by submission, and returns source-file/section/locator citations.
  Voice search excludes shared reference records.
- **Search networking:** approved endpoint `pe-aisearch-ama-vectordb` in `snet-pe`,
  group `searchService`, custom NIC `pe-aisearch-ama-vectordb-nic`, private IP
  `10.0.0.11`. The `privatelink.search.windows.net` zone contains the matching A
  record and links to `vnet-atlas-ce7a58d1` through the existing `4xbf42xkdjliq`
  link (registration disabled). The `default` endpoint DNS zone group manages
  that record. Clients keep the normal `https://ai-search-ama-vectordb.search.windows.net`
  URL; private DNS selects the endpoint. Bicep now declares these networking
  resources and reuses their live names. The Search service remains an existing
  resource, so Bicep does not change its manually disabled public access, SKU,
  capacity or authentication. This checks control-plane configuration, not DNS
  resolution or authenticated Search requests from inside the runtimes.
- **Indexing and embeddings:** the API indexes email text independently of the
  worker's attachment indexing. Both clients call the account deployment
  `text-embedding-3-small` (version `1`, GlobalStandard, capacity 1000), with
  `EMBEDDING_DIMENSIONS=1536`. There is no Search index vectorizer or direct
  Search-to-model embedding call.
- **Voice:** browser PCM16 audio crosses `/api/voice/ws` to the App Service relay.
  The relay uses the Voice Live SDK, API version `2026-01-01-preview`, profile
  `byom-azure-openai-realtime`, and model deployment `gpt-realtime-2.1` (version
  `2026-07-07`, DataZoneStandard, capacity 10). Its configured resource endpoint is
  `https://foundry-atlas-ce7a58d1.cognitiveservices.azure.com`. The existing private
  DNS record resolves that resource's private-link name to `10.0.0.5`; public
  network access is also currently enabled on the account.
- **Tools and trust boundary:** realtime tool calls execute in the App Service,
  not the browser or a separate agent host. `search_submission` calls the same
  submission-filtered `SearchSubmission` service used by the API. Financial tools
  read authoritative persisted artifacts rather than calculating from retrieved
  prose. Azure credentials remain server-side.

The runtime uses managed identity via `DefaultAzureCredential`. Bicep declares
Search Index Data Contributor for the API, that role plus Search Service
Contributor for worker index bootstrap, and Cognitive Services OpenAI User for
embedding access. These are the required runtime grants, not an assertion that
all existing role assignments were re-audited during this documentation refresh.
No live audio call, new document ingestion, deployment or Azure configuration
change was performed as part of this verification.

#### Refreshed Logic App configuration

| Setting | Verified live value |
| --- | --- |
| Workflow | `la-email-from-broker`, enabled; version `08584070228119385591`. |
| Last changed | `2026-11-13T15:34:33.553172Z`. |
| Mail source | Shared mailbox `treaty-submissions@caldova27253403.onmicrosoft.com`; sender filter `AndreL@Caldova27253403.OnMicrosoft.com`; subject contains `UMR`; attachments required and included. |
| Polling | Every minute; `Arab Standard Time`; split each received message into a workflow run. |
| Connector | Existing `office365` connection, display name `new_conn_be791`; status `Connected`. |
| Live HTTP | `POST https://atlas-workbench-ce7a58d1.azurewebsites.net/api/intake/submissions`; `Content-Type: application/json` and `x-atlas-intake-key`; key verified to match the App Service setting; chunked-transfer protocol enabled. |
| Processing | Extract UMR, select attachment fields with sizes calculated from decoded byte lengths, send submission JSON, then move the message to `Atlas – Received` after HTTP success. |
| Bicep normalisation | Keep the same intake endpoint, inject the key through a secure parameter, send one JSON request and hide HTTP inputs/outputs in run history. |

The mailbox, sender, folder, connector and payload mappings already match the
parameterised workflow definition. They remain unchanged in Bicep. The deliberate
HTTP differences are secure key parameterisation, single JSON transfer and
run-history protection. The live key is never copied into source. The original
12 November refresh was read-only; the 13 November size repair and email retry
are recorded below.

#### Attachment-size repair - 13 November 2026

A fresh email triggered successfully, but the Atlas POST returned HTTP 400:
Office 365's attachment size metadata differed from the decoded file lengths
(the survey reported 34,159 bytes versus 33,693 actual bytes). All five document
contents were intact; the sixth attachment was an inline signature image.

The workflow calculates each document's decoded byte length as
`base64 length * 3 / 4 - padding characters`, rather than copying the
connector's `size`. The Bicep module embeds this same workflow definition.
Atlas retains strict size/base64 validation and ignores inline images.
Mailbox filters, authentication, connector bindings and the move-after-success
sequence are unchanged.

The live size-only update was verified against the Bicep source. Retrying the
failed email produced a successful workflow run: Atlas returned HTTP 202 in
265 ms, with submission `SUB-20261113-1DD5B8A0` and all five document roles.
The inline signature image was ignored, and `Move_email_(V2)` succeeded.
The receipt's Message-ID matches the newly sent email, not the older demo
submission.

Downstream normalization initially did not complete: the Intake agent rejected malformed
`IntakeAgentAnalysis` JSON, the request was dead-lettered, and the submission
recorded a processing failure. This is separate from the corrected Logic App
mapping; workflow success and HTTP 202 confirm receipt, not normalized outputs.

#### Successful five-document email test - 14 November 2026 (UTC+03)

After the structured-output and durable-completion fixes were deployed through
GitHub Actions, a fresh broker email passed the full mailbox-to-normalized-intake
path without retries or deployment/configuration changes during verification:

- Logic App run `08584070010303229724841384227CU17` succeeded, including
  `Files`, `UMR`, `Send_to_Atlas` and `Move_email_(V2)`.
- Atlas returned HTTP **202 in 97 ms** and created
  [submission `SUB-20261113-D6544523`](https://atlas-workbench-ce7a58d1.azurewebsites.net/submissions/SUB-20261113-D6544523/edit).
- All five document sizes and SHA-256 hashes matched the originals; the inline
  signature image was excluded correctly.
- The worker completed at `2026-11-13T21:40:38.147Z`, about three minutes after
  Atlas acceptance. The durable job completed and `INTAKE_COMPLETE` was
  confirmed at `2026-11-13T21:40:43Z`, with no failed or processing files.
- All five normalized references were present: treaty terms, exposure, loss
  history, cat-model results and supporting evidence. Each referenced the
  expected v1.6.0 schema and a submission-scoped artifact with a valid SHA-256.
  Read-only normalized broker visualization also succeeded.
- The latest saved submission subsequently reached
  `READY_FOR_EXPOSURE_RECONSTRUCTION`. The queue drained with no new dead letters.

### Network and private endpoints

```mermaid
graph TB
  APP["App Service<br/>Public HTTPS ingress"]
  ENV["Container Apps environment<br/>Internal / Consumption"]

  subgraph VNET["vnet-atlas-ce7a58d1 / 10.0.0.0/23"]
    WEB_NET["snet-appservice-outbound<br/>10.0.0.32/27"]
    ACA_NET["snet-container-apps<br/>10.0.0.64/27"]
    PE_NET["snet-pe<br/>10.0.0.0/27"]
    NSG_WEB["nsg-atlas-web-ce7a58d1"]
    NSG_ACA["nsg-atlas-workers-ce7a58d1"]
    NSG_PE["nsg-atlas-private-ce7a58d1"]
    PE_BLOB["pe-statlasce7a58d1-blob<br/>Approved / blob"]
    PE_COSMOS["pe-cosmos-atlas-ce7a58d1-sql<br/>Approved / Sql"]
    PE_DI["pe-di-atlas-ce7a58d1<br/>Approved / account"]
    PE_FOUNDRY["pe-foundry-atlas-ce7a58d1<br/>Approved / account"]
    PE_SEARCH["pe-aisearch-ama-vectordb<br/>Approved / searchService / 10.0.0.11"]
    NIC_BLOB["Blob private-endpoint NIC"]
    NIC_COSMOS["Cosmos private-endpoint NIC"]
    NIC_DI["Document Intelligence private-endpoint NIC"]
    NIC_FOUNDRY["Foundry private-endpoint NIC"]
    NIC_SEARCH["Search private-endpoint NIC"]

    NSG_WEB -->|"Associated NSG"| WEB_NET
    NSG_ACA -->|"Associated NSG"| ACA_NET
    NSG_PE -->|"Associated NSG"| PE_NET
    WEB_NET -->|"Private outbound routing"| PE_NET
    ACA_NET -->|"Private routing"| PE_NET
    PE_NET -->|"Contains"| PE_BLOB
    PE_NET -->|"Contains"| PE_COSMOS
    PE_NET -->|"Contains"| PE_DI
    PE_NET -->|"Contains"| PE_FOUNDRY
    PE_NET -->|"Contains"| PE_SEARCH
    PE_BLOB -->|"Managed NIC"| NIC_BLOB
    PE_COSMOS -->|"Managed NIC"| NIC_COSMOS
    PE_DI -->|"Managed NIC"| NIC_DI
    PE_FOUNDRY -->|"Managed NIC"| NIC_FOUNDRY
    PE_SEARCH -->|"Managed NIC"| NIC_SEARCH
  end

  subgraph PAAS["PaaS targets / not deployed inside the VNet"]
    BLOB["Blob Storage"]
    COSMOS["Cosmos DB for NoSQL"]
    DI["Document Intelligence"]
    FOUNDRY["Microsoft Foundry account"]
    SEARCH["Azure AI Search<br/>Public network access disabled"]
  end

  subgraph DNS["Global private DNS resources"]
    DNS_BLOB["privatelink.blob.core.windows.net"]
    DNS_COSMOS["privatelink.documents.azure.com"]
    DNS_COG["privatelink.cognitiveservices.azure.com"]
    DNS_OPENAI["privatelink.openai.azure.com"]
    DNS_SERVICES["privatelink.services.ai.azure.com"]
    DNS_CA["livelymoss-02cc97db.swedencentral.azurecontainerapps.io"]
    DNS_SEARCH["privatelink.search.windows.net<br/>ai-search-ama-vectordb = 10.0.0.11"]
    LINK_BLOB["vnet-atlas-ce7a58d1-link<br/>Blob zone"]
    LINK_COSMOS["vnet-atlas-ce7a58d1-link<br/>Cosmos zone"]
    LINK_COG["vnet-atlas-ce7a58d1-link<br/>Cognitive Services zone"]
    LINK_OPENAI["vnet-atlas-ce7a58d1-link<br/>OpenAI zone"]
    LINK_SERVICES["vnet-atlas-ce7a58d1-link<br/>Foundry Services zone"]
    LINK_CA["container-apps-vnet-link<br/>Container Apps zone"]
    LINK_SEARCH["4xbf42xkdjliq<br/>Search zone"]
    DNS_BLOB -->|"VNet link"| LINK_BLOB
    DNS_COSMOS -->|"VNet link"| LINK_COSMOS
    DNS_COG -->|"VNet link"| LINK_COG
    DNS_OPENAI -->|"VNet link"| LINK_OPENAI
    DNS_SERVICES -->|"VNet link"| LINK_SERVICES
    DNS_CA -->|"VNet link"| LINK_CA
    DNS_SEARCH -->|"VNet link"| LINK_SEARCH
  end

  APP -->|"Outbound VNet integration; route all enabled"| WEB_NET
  ENV -->|"Infrastructure subnet integration"| ACA_NET
  PE_BLOB -->|"Private Link"| BLOB
  PE_COSMOS -->|"Private Link"| COSMOS
  PE_DI -->|"Private Link"| DI
  PE_FOUNDRY -->|"Private Link"| FOUNDRY
  PE_SEARCH -->|"Private Link"| SEARCH
  PE_SEARCH -->|"default DNS zone group manages A record"| DNS_SEARCH
  LINK_BLOB -->|"Registration disabled"| VNET
  LINK_COSMOS -->|"Registration disabled"| VNET
  LINK_COG -->|"Registration disabled"| VNET
  LINK_OPENAI -->|"Registration disabled"| VNET
  LINK_SERVICES -->|"Registration disabled"| VNET
  LINK_CA -->|"Registration disabled"| VNET
  LINK_SEARCH -->|"Registration disabled"| VNET
```

App Service VNet integration is **outbound-only**; it does not make the browser
entry point private. The intake worker has no HTTP ingress. The orchestrator's
port 8088 ingress is restricted to its Container Apps environment. No direct
browser or App Service HTTP connection to that environment-only endpoint is
assumed. Service Bus and ACR retain public endpoints; application clients use
Entra ID/RBAC. Foundry also currently allows public network access. The five
private endpoints apply to storage, Cosmos, the two AI accounts and Search.
Search public access is disabled; local maintenance and portal Search Explorer
require private-network connectivity. Atlas's public web UI entry point is unchanged.

### Delivery, identity and monitoring

```mermaid
graph LR
  GH["GitHub Actions<br/>main branch"]
  DEPLOY["id-atlas-github-ce7a58d1<br/>User-assigned deployment identity"]
  ACR["acratlasce7a58d1<br/>Standard / admin account disabled"]
  PULL_INTAKE["id-atlas-intake-pull-ce7a58d1"]
  PULL_ORCH["id-atlas-orchestrator-pull-ce7a58d1"]
  APP["Atlas App Service"]
  INTAKE["Intake Container App"]
  ORCH["Orchestrator Container App"]
  ENV["Container Apps environment"]
  SB["Service Bus namespace"]
  BLOB["Blob Storage<br/>Diagnostic archives"]

  subgraph MONITOR["Monitoring in rg-ama-2027"]
    AI["appi-atlas-ce7a58d1<br/>Workspace-linked Application Insights"]
    LAW["law-atlas-ce7a58d1<br/>Log Analytics / PerGB2018"]
    ALERT["Failure Anomalies - appi-atlas-ce7a58d1<br/>FailureAnomaliesDetector"]
  end

  GOV["External resource group: McapsGovernance<br/>mcaps4caa9d50a91a2b6d9066-la"]

  GH ==>|"OIDC / Entra ID federation"| DEPLOY
  DEPLOY -->|"AcrPush: commit-SHA-tagged images"| ACR
  DEPLOY -->|"Website Contributor: deploy web package"| APP
  DEPLOY -->|"Container Apps Contributor: update image"| INTAKE
  DEPLOY -->|"Container Apps Contributor: update image"| ORCH
  PULL_INTAKE -->|"Registry identity attached to"| INTAKE
  PULL_ORCH -->|"Registry identity attached to"| ORCH
  PULL_INTAKE -->|"AcrPull"| ACR
  PULL_ORCH -->|"AcrPull"| ACR
  APP -->|"app-service-resource-logs"| LAW
  APP -->|"Resource logs and metrics archive"| BLOB
  ENV -->|"Container console / system logs"| LAW
  SB -->|"service-bus-resource-logs"| LAW
  SB -->|"setByPolicy-MCAPSGovernance"| GOV
  AI -->|"Linked workspace"| LAW
  AI -->|"Detector scope"| ALERT
```

The GitHub workflow deploys application code and both worker images; it does not
automatically apply the new Logic App Bicep module. The Logic App has a
system-assigned identity, but its Outlook connector uses delegated OAuth and its
Atlas HTTP call uses the shared intake key, not managed-identity API
authentication. No frontend Entra SSO is implied by these Azure service identities.

## Resource inventory

The following **50 rows** include the original 44-resource inventory, AI Search,
the storage Event Grid system topic, and the Search private endpoint, managed NIC,
private DNS zone and VNet link, confirmed through ARM on 15 November.
Child resources
such as queues, containers, model deployments and diagnostic settings follow in
a separate table; this is not a census of every ARM extension or deployment record.

### Application, data and email: 16 resources

| ID | Resource | Azure type | Verified configuration |
| --- | --- | --- | --- |
| APP | `atlas-workbench-ce7a58d1` | Microsoft.Web/sites | Linux; Node.js 22; HTTPS; public ingress; outbound VNet integration; WebSockets enabled. |
| PLAN | `asp-atlas-ce7a58d1` | Microsoft.Web/serverfarms | P0v4, Linux App Service plan. |
| INTAKE | `aca-atlas-intake-ce7a58d1` | Microsoft.App/containerApps | 1 vCPU / 2 GiB; 0-3 replicas; `submission-intake` to `agent-results`. |
| ORCH | `aca-atlas-orchestrator-ce7a58d1` | Microsoft.App/containerApps | 0.5 vCPU / 1 GiB; 0-1 replicas; consumes `agent-results`; environment-only ingress on 8088. |
| ENV | `cae-atlas-ce7a58d1` | Microsoft.App/managedEnvironments | Internal environment; Consumption workload profile; VNet integrated; Log Analytics logging. |
| DI | `di-atlas-ce7a58d1` | Microsoft.CognitiveServices/accounts | FormRecognizer / S0; public access and local-key authentication disabled. |
| FOUNDRY | `foundry-atlas-ce7a58d1` | Microsoft.CognitiveServices/accounts | AIServices / S0; private endpoint retained; public network access enabled; local-key authentication disabled (15 November). |
| PROJECT | `foundry-atlas-ce7a58d1/atlas` | Microsoft.CognitiveServices/accounts/projects | Foundry project used by the workers. |
| ACR | `acratlasce7a58d1` | Microsoft.ContainerRegistry/registries | Standard; public endpoint; admin account disabled; identity-based push/pull. |
| BLOB | `statlasce7a58d1` | Microsoft.Storage/storageAccounts | StorageV2 / Standard_LRS; public access and shared-key access disabled. |
| COSMOS | `cosmos-atlas-ce7a58d1` | Microsoft.DocumentDB/databaseAccounts | NoSQL; Session consistency; public access and local authentication disabled. |
| SB | `sb-atlas-ce7a58d1` | Microsoft.ServiceBus/namespaces | Standard; public endpoint; local authentication disabled. |
| LOGIC | `la-email-from-broker` | Microsoft.Logic/workflows | Enabled Consumption workflow; one-minute mailbox polling; HTTP posts to the Atlas intake API with the matching intake key; chunked transfer remains enabled. |
| O365 | `office365` | Microsoft.Web/connections | V1 Office 365 connection; delegated OAuth; refreshed status Connected. |
| SEARCH | `ai-search-ama-vectordb` | Microsoft.Search/searchServices | Standard; one replica / one partition; public network access disabled; approved private endpoint; semantic tier `free`; clients use Entra ID. |
| STORAGE_EVENTS | `statlasce7a58d1-109f58b3-7bf9-43b1-9020-30945fa32c62` | Microsoft.EventGrid/systemTopics | Source: `statlasce7a58d1`; storage-account topic; `StorageAntimalwareSubscription` child subscription. |

### Identity and monitoring: 6 resources

| ID | Resource | Azure type | Verified configuration |
| --- | --- | --- | --- |
| ID_DEPLOY | `id-atlas-github-ce7a58d1` | Microsoft.ManagedIdentity/userAssignedIdentities | Main-branch GitHub OIDC deployment identity; resource-scoped deployment roles. |
| ID_INTAKE_PULL | `id-atlas-intake-pull-ce7a58d1` | Microsoft.ManagedIdentity/userAssignedIdentities | Intake image-pull identity; AcrPull on the registry. |
| ID_ORCH_PULL | `id-atlas-orchestrator-pull-ce7a58d1` | Microsoft.ManagedIdentity/userAssignedIdentities | Orchestrator image-pull identity; AcrPull on the registry. |
| LAW | `law-atlas-ce7a58d1` | Microsoft.OperationalInsights/workspaces | PerGB2018; App Service, Service Bus and Container Apps logging destination. |
| AI | `appi-atlas-ce7a58d1` | Microsoft.Insights/components | Workspace-linked Application Insights. |
| ALERT | `Failure Anomalies - appi-atlas-ce7a58d1` | Microsoft.AlertsManagement/smartDetectorAlertRules | Global rule; FailureAnomaliesDetector; scoped to the Application Insights component. |

### Networking: 28 resources

| ID | Resource | Azure type | Verified configuration |
| --- | --- | --- | --- |
| VNET | `vnet-atlas-ce7a58d1` | Microsoft.Network/virtualNetworks | `10.0.0.0/23`; three delegated/private-endpoint subnets. |
| NSG_PE | `nsg-atlas-private-ce7a58d1` | Microsoft.Network/networkSecurityGroups | Attached to `snet-pe`. |
| NSG_WEB | `nsg-atlas-web-ce7a58d1` | Microsoft.Network/networkSecurityGroups | Attached to `snet-appservice-outbound`. |
| NSG_ACA | `nsg-atlas-workers-ce7a58d1` | Microsoft.Network/networkSecurityGroups | Attached to `snet-container-apps`. |
| PE_BLOB | `pe-statlasce7a58d1-blob` | Microsoft.Network/privateEndpoints | Approved Blob group connection to the storage account. |
| PE_COSMOS | `pe-cosmos-atlas-ce7a58d1-sql` | Microsoft.Network/privateEndpoints | Approved Sql group connection to the Cosmos account. |
| PE_DI | `pe-di-atlas-ce7a58d1` | Microsoft.Network/privateEndpoints | Approved account group connection to Document Intelligence. |
| PE_FOUNDRY | `pe-foundry-atlas-ce7a58d1` | Microsoft.Network/privateEndpoints | Approved account group connection to Foundry. |
| PE_SEARCH | `pe-aisearch-ama-vectordb` | Microsoft.Network/privateEndpoints | Approved searchService group connection to Search in `snet-pe`. |
| NIC_BLOB | `pe-statlasce7a58d1-blob.nic.ac5c121e-7198-4ba5-bc8d-40ee8a199599` | Microsoft.Network/networkInterfaces | Managed by the Blob private endpoint. |
| NIC_COSMOS | `pe-cosmos-atlas-ce7a58d1-sql.nic.43d92e7d-de9d-4dbd-adfd-2f39bf224bae` | Microsoft.Network/networkInterfaces | Managed by the Cosmos private endpoint. |
| NIC_DI | `pe-di-atlas-ce7a58d1.nic.7ac52e00-3afe-4466-85b6-87a9eb5a62d4` | Microsoft.Network/networkInterfaces | Managed by the Document Intelligence private endpoint. |
| NIC_FOUNDRY | `pe-foundry-atlas-ce7a58d1.nic.7903e44d-e050-4a6c-86be-9e7353fe007b` | Microsoft.Network/networkInterfaces | Managed by the Foundry private endpoint. |
| NIC_SEARCH | `pe-aisearch-ama-vectordb-nic` | Microsoft.Network/networkInterfaces | Managed by the Search private endpoint; private IP `10.0.0.11`. |
| DNS_BLOB | `privatelink.blob.core.windows.net` | Microsoft.Network/privateDnsZones | Global Blob private DNS zone. |
| DNS_COSMOS | `privatelink.documents.azure.com` | Microsoft.Network/privateDnsZones | Global Cosmos private DNS zone. |
| DNS_COG | `privatelink.cognitiveservices.azure.com` | Microsoft.Network/privateDnsZones | Global Cognitive Services private DNS zone. |
| DNS_OPENAI | `privatelink.openai.azure.com` | Microsoft.Network/privateDnsZones | Global OpenAI private DNS zone. |
| DNS_SERVICES | `privatelink.services.ai.azure.com` | Microsoft.Network/privateDnsZones | Global Foundry Services private DNS zone. |
| DNS_CA | `livelymoss-02cc97db.swedencentral.azurecontainerapps.io` | Microsoft.Network/privateDnsZones | Global private DNS zone for the internal Container Apps environment. |
| DNS_SEARCH | `privatelink.search.windows.net` | Microsoft.Network/privateDnsZones | Search A record `ai-search-ama-vectordb` points to `10.0.0.11`. |
| LINK_BLOB | `privatelink.blob.core.windows.net/vnet-atlas-ce7a58d1-link` | Microsoft.Network/privateDnsZones/virtualNetworkLinks | Links Blob DNS to the VNet; registration disabled. |
| LINK_COSMOS | `privatelink.documents.azure.com/vnet-atlas-ce7a58d1-link` | Microsoft.Network/privateDnsZones/virtualNetworkLinks | Links Cosmos DNS to the VNet; registration disabled. |
| LINK_COG | `privatelink.cognitiveservices.azure.com/vnet-atlas-ce7a58d1-link` | Microsoft.Network/privateDnsZones/virtualNetworkLinks | Links Cognitive Services DNS to the VNet; registration disabled. |
| LINK_OPENAI | `privatelink.openai.azure.com/vnet-atlas-ce7a58d1-link` | Microsoft.Network/privateDnsZones/virtualNetworkLinks | Links OpenAI DNS to the VNet; registration disabled. |
| LINK_SERVICES | `privatelink.services.ai.azure.com/vnet-atlas-ce7a58d1-link` | Microsoft.Network/privateDnsZones/virtualNetworkLinks | Links Foundry Services DNS to the VNet; registration disabled. |
| LINK_CA | `livelymoss-02cc97db.swedencentral.azurecontainerapps.io/container-apps-vnet-link` | Microsoft.Network/privateDnsZones/virtualNetworkLinks | Links Container Apps DNS to the VNet; registration disabled. |
| LINK_SEARCH | `privatelink.search.windows.net/4xbf42xkdjliq` | Microsoft.Network/privateDnsZones/virtualNetworkLinks | Links Search DNS to the VNet; registration disabled. |

### Selected child resources and external dependencies

| Parent / source | Resource or dependency | Verified relationship |
| --- | --- | --- |
| Service Bus | `submission-intake`, `agent-results`, `human-review` | Three active queues. |
| Blob Storage | `submissions`, `intake-results` | Private application containers. |
| Blob Storage | `insights-logs-appserviceantivirusscanauditlogs`, `insights-logs-appserviceauditlogs`, `insights-logs-appserviceconsolelogs`, `insights-logs-appservicefileauditlogs`, `insights-logs-appservicehttplogs`, `insights-logs-appserviceplatformlogs`, `insights-metrics-pt1m` | Seven private diagnostic containers. |
| Cosmos DB | `atlas-dealdesk/treaty-reference-data` | NoSQL database/container; partition key `/partitionKey`. |
| Foundry account | `gpt-6.1-sol` | Model version `2026-09-29`; GlobalStandard; capacity 125. The deployment belongs to the account, not to the project. |
| Foundry account | `gpt-realtime-2.1` | Model version `2026-07-07`; DataZoneStandard; capacity 10; selected by the App Service Voice Live configuration. |
| Foundry account | `text-embedding-3-small` | Model version `1`; GlobalStandard; capacity 1000; API and intake worker generate 1536-dimensional embeddings. |
| AI Search | `atlas-submissions` | Configured application index; hybrid keyword/vector queries with semantic configuration `default`; submission-scoped source citations. |
| Search private endpoint | `default` DNS zone group | Config `privatelink-search-windows-net` links to the Search private DNS zone and manages the endpoint A record. |
| Storage Event Grid topic | `StorageAntimalwareSubscription` | Existing event subscription; provisioning state `Succeeded`; EventGridSchema. No Atlas intake delivery is implied. |
| VNet | `snet-pe`, `snet-appservice-outbound`, `snet-container-apps` | `10.0.0.0/27`, `10.0.0.32/27`, `10.0.0.64/27`, respectively. |
| App Service | `app-service-resource-logs` | Resource logs/metrics to Atlas Log Analytics and diagnostic Blob Storage. |
| Service Bus | `service-bus-resource-logs` | Resource logs/metrics to Atlas Log Analytics. |
| Service Bus | `setByPolicy-MCAPSGovernance` | Additional diagnostic export to `mcaps4caa9d50a91a2b6d9066-la`, in the external resource group `McapsGovernance`. |
| Email | Underwriter shared mailbox in Exchange Online | Receives the broker's email; the Logic App polls it using the Office 365 delegated connection. No mailbox contents or connector credentials were exported. |
| Delivery | GitHub Actions / Microsoft Entra ID | Main-branch OIDC federation; deployment targets are the web app, registry and two workers. |

## Identity and access relationships

These are verified grants, not a claim that every permission is used on every run.
The compute applications' system-assigned identities are distinct from the
user-assigned ACR pull identities.

| Identity | Data/service access | Scope |
| --- | --- | --- |
| App Service system identity | Storage Blob Data Contributor; Service Bus Data Sender; Cognitive Services User; Foundry User; Cosmos built-in Data Contributor | Blob storage account; `submission-intake` and `agent-results` queues; DI account; Foundry account; Cosmos account. |
| Intake system identity | Blob Data Reader on sources; Blob Data Contributor on results; Service Bus Receiver/Sender; Cognitive Services User; Foundry User | `submissions` / `intake-results`; receive `submission-intake`, send `agent-results`; DI and Foundry accounts. No Cosmos grant is shown. |
| Orchestrator system identity | Blob Data Contributor; Service Bus Receiver/Sender; Foundry User; Cosmos built-in Data Contributor | `intake-results`; receive `agent-results`, send `submission-intake` / `human-review`; Foundry account; Cosmos `atlas-dealdesk/treaty-reference-data` container. |
| GitHub deployment identity | AcrPush; Website Contributor; Container Apps Contributor | Registry, web app and each worker resource individually. |
| Two image-pull identities | AcrPull | Registry only. |
| Logic App / Outlook connection | System identity exists; mailbox authentication is delegated OAuth | The Bicep Atlas HTTP integration uses a secure shared-key parameter. No Entra-authenticated intake API is implied. |

## Notes and source references

- Solid arrows represent configured flows, associations or explicitly labelled
  role-granted access. Thick arrows highlight the primary submission path.
  Dashed arrows represent pending or conditional paths, as labelled.
- Private endpoints and DNS provide private access to the five PaaS targets;
  the PaaS accounts themselves are not deployed inside a subnet.
- The diagram does not invent an API gateway, Key Vault, Redis, AKS or additional
  agent services. Business workflow modules are not separate Azure resources
  unless listed in the inventory.
- The live HTTP route now reaches the Atlas intake API with the matching key.
  Chunked transfer remains enabled; Bicep sends a single JSON request and protects
  the key and HTTP history. The email-intake path passed a real five-document
  end-to-end test; this does not certify every other configured route.
  No Azure configuration changes or deployments were performed during that
  verification or this diagram update.
- The external policy diagnostic sink is outside the 50-resource group inventory.
- No shared-key values, tokens, connection strings or callback signatures are
  embedded. Only configuration names and non-secret resource metadata are shown.
- Source: live Azure Resource Graph, ARM resource/child-resource metadata,
  diagnostic settings and resource-scoped Azure/Cosmos role assignments.
- Search/voice refresh sources:
  [voice configuration](../server/voice-live.mjs),
  [voice relay](../server/voice-relay.mjs),
  [tool wiring](../server/voice-websocket.mjs),
  [voice tools](../server/voice-tools.mjs),
  [Search service](../server/search-service.mjs),
  [intake Search documentation](../services/submission-intake/README.md).
- Related infrastructure:
  [main Bicep](../infra/main.bicep),
  [new-tenant parameters](../infra/main.new-tenant.bicepparam),
  [email-intake module](../infra/modules/broker-email-intake.bicep),
  [GitHub deployment workflow](../.github/workflows/main_ama-dealdesk-adafc151.yml).
