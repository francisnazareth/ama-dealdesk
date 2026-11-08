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
repository-root defaults. `DATA_PROVIDER=cosmos` selects the interface-compatible
Cosmos repository placeholder; it deliberately raises `NotImplementedError`
until the production adapter is supplied.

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
Only after all layers are actioned does Atlas emit a typed
`TermsDraftingRequest`.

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

Use any valid `@atlas.ch` email address with any non-empty password. Unlisted addresses receive a synthetic Treaty Underwriter profile. The predefined accounts below retain their role-specific access:

| Email | Role |
|---|---|
| `maya.chen@atlas.ch` | Treaty Underwriter |
| `elena.rossi@atlas.ch` | Underwriting Manager |
| `noah.williams@atlas.ch` | Pricing Actuary |
| `aisha.rahman@atlas.ch` | Model Risk Reviewer |
| `lucas.meyer@atlas.ch` | Compliance Reviewer |
| `sofia.andersson@atlas.ch` | Platform Administrator |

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

ZIP children are classified as one bundle. The intake worker extracts PDF and Word content
with Azure Document Intelligence, reads XLSX/XLS/CSV values directly (including cached
formula results), and then makes one Foundry call that first classifies each document and
then performs cross-document reconciliation. Findings retain severity, evidence references,
agent/version, model deployment, extraction method, and file hash provenance.
Treaty fields show one compact extraction summary plus field-level source, verbatim evidence,
confidence, conflict, and user-edit states; manually entered and system-default values are not
presented as AI output.

Drafts are auto-saved and scoped to their creating user. Meaningful auto-saved drafts and
drafts explicitly saved with **Save and close** appear in the submission queue with a Draft
status. Opening a Draft row restores its treaty details, uploaded document metadata,
classification results, and any processing that still needs to resume.

ZIP uploads are expanded in an isolated operating-system temporary directory. The API rejects
encrypted entries, symbolic links, path traversal, nested archives, unsupported types, more
than ten files, expanded content above 200 MB, and suspicious compression ratios. The
temporary directory is removed in a `finally` block. Each accepted entry receives its own
file ID and Blob metadata record before it is sent to Document Intelligence and the Azure
OpenAI-backed intake agent for classification.

## Security and governance

This prototype includes UI and domain guardrails but does not provide production authentication, authorization, immutable persistence, malware scanning, encryption, or tenant isolation. Those integration boundaries and abuse cases are documented in [Security and governance](docs/security.md).

## Demo reset

Use the profile menu to sign out. Fixture data is immutable and no decisions are persisted across reloads.

## Limitations

- No real insurer or broker data; synthetic examples only.
- Authentication is a local `@atlas.ch` dummy-login simulation and is not a security boundary or Entra ID integration.
- The audit export is generated locally and is not cryptographically signed.
- Pricing calculations are deterministic demonstration fixtures, not actuarial advice.
- Regulatory mappings are review aids only, not legal advice or compliance certification.
- No business outcome, loss-ratio improvement, or regulatory compliance claim is made.
