# Atlas Submission Intake Agent

The submission intake service is a private, queue-triggered Container App that uses the
existing Microsoft Foundry project and model. It performs deterministic file handling and
native Office parsing or Document Intelligence extraction before asking Foundry to classify
and assess the submission.

Readable AGRAVIS ZIP submissions contain only the original slip, exposure
schedule, loss triangles and catastrophe model workbook. Supporting evidence
is optional and is never a prerequisite for upload or normal intake.

From `src\submission_intake`, the public offline helper is:

```python
from supporting_evidence import normalize_supporting_evidence

evidence = normalize_supporting_evidence(
    documents, submission_id="agravis-evidence-import", as_of_date="2026-11-09",
)
```

`documents` contains `archive.InMemoryDocument` instances (the actual slip for
UMR plus the survey and CSVs). The helper returns `None` without supporting
sources; otherwise it returns a strict v1.6.0 artifact containing `schemaName`,
`schemaVersion`, `submissionId`, `umr`, `asOfDate`, `usage`, `reviewStatus`,
`sourceFiles`, `siteGeocodes`, `lossConfirmation`, `hailResistance`,
`riskSurveys`, and typed `issues`. Only supporting sources appear in
`sourceFiles`; byte-identical duplicates are excluded. Values with `_eur_m`
remain in source EUR millions, rather than silently changing units.
`normalize_documents` publishes this optional artifact under
`supportingEvidence`; the processor preserves its actual version/hash and
nonblocking review issues. Preloaded programme evidence is selected downstream
by exact confirmed programme identity, not substituted for uploaded primaries.

## Input contract

Send one `submission.intake.request` message to the session-enabled `submission-intake`
queue with `SessionId` set to the treaty ID. The message must contain either:

- `files`: one to ten Blob references, or
- `archive`: one ZIP Blob reference.

ZIP archives are limited to 100 MB compressed, 200 MB expanded, and ten files. Encrypted
entries, nested archives, symbolic links, path traversal, duplicate names, unsupported file
types, and suspicious compression ratios are rejected. File bytes never travel through
Service Bus or Foundry.

```json
{
  "message_type": "submission.intake.request",
  "contract_version": "1.0",
  "batch_id": "batch-2026-0001",
  "treaty_id": "treaty-2026-0042",
  "correlation_id": "submission-2026-0001",
  "files": [
    {
      "blob_url": "https://stamadealdeskfn01.blob.core.windows.net/submissions/treaty-2026-0042/slip.pdf",
      "file_name": "slip.pdf",
      "content_type": "application/pdf",
      "sha256": "optional-64-character-hex-digest"
    }
  ]
}
```

For a ZIP submission, omit `files` and provide `archive` with the same Blob-reference shape.

## Processing

1. Receive one treaty session from Service Bus.
2. Download the referenced files with managed identity.
3. Safely validate and expand ZIP archives in memory.
4. Extract content by file type:
   - `.docx`: read native OpenXML locally, preserving paragraph/table order,
     tabs/line breaks, headers/footers and notes (`openxml_document`).
   - `.xlsx`: read numeric/date cells with `openpyxl`; `.xls` uses `xlrd` and
     `.csv` is read directly (`spreadsheet_cached_values`).
   - PDFs and scanned images: use Document Intelligence `prebuilt-layout`.
     Other previously supported formats retain that service route.
5. Store extraction artifacts in the private `intake-results` container.
6. Ask `gpt-6.1-sol` to classify documents, identify missing information and contradictions,
   and produce a typed analysis.
7. Publish a compact `submission.intake.result` message to `agent-results`.

Rejected contracts and unsafe archives are dead-lettered. Transient Azure or model failures
are abandoned for the queue's bounded retry policy.

Native Word/spreadsheet parsing makes no Document Intelligence request. Excel formulas use saved
cached values; `openpyxl` does not recalculate formulas. Native Word has no
authoritative page count. Corrupt, encrypted or textless Word files are rejected
explicitly, not silently sent to the service; upload scans as PDF/images.
Extraction artifacts retain the actual method, original file hash and private
evidence reference. Classification and semantic review still use Foundry, so
removing Office service calls does not eliminate model-processing time.

## Azure AI Search pipeline

After concurrent document reading (up to four readers), two tasks run in parallel:
deterministic normalization and SubmissionBrief generation, and section-aware
chunking, embedding and Search ingestion. The worker writes the brief before
calling the existing Intake agent; the agent and downstream pipeline do not wait
for Search. The existing durable backend job scanner publishes `submission.ready`
before `submission.searchReady`, even when both results arrive between scans.
Search errors are logged and recorded as `searchStatus: failed` and a timeline
entry without failing intake. ZIP/email input contracts remain unchanged.

Email text is indexed immediately by a separately leased, durable backend job,
without waiting for document reading. It is preserved when attachment chunks are
reprocessed. Native Office extraction and numeric normalized artifacts remain
authoritative; search text is not used to compute financial answers.

The worker validates these settings before opening any Azure connections:

| App setting | Required/default |
| --- | --- |
| `AZURE_SEARCH_ENDPOINT` | Required absolute HTTPS Search endpoint |
| `AZURE_SEARCH_INDEX` | `atlas-submissions` |
| `AZURE_OPENAI_ENDPOINT` | Required absolute HTTPS Azure OpenAI endpoint |
| `AZURE_OPENAI_EMBEDDING_DEPLOYMENT` | Required embedding deployment name |
| `EMBEDDING_DIMENSIONS` | Positive integer, default `1536`; must match the embedding deployment |

These settings must be supplied to the intake Container App as well as to the
App Service. The main GitHub Actions
workflow now reads only these settings from App Service, validates them with
the shared configuration parser, and explicitly passes them during the worker
image update. Missing required settings fail CI before deployment. Valid OpenAI
resource-root, `/openai` or `/openai/v1` URLs normalize to the resource root so
the Azure SDK does not append a duplicate API path. No API keys are accepted by the
Search/embedding factories. Both use the existing `DefaultAzureCredential`
principal (managed identity in Azure, Azure CLI credentials via `az login`
locally). The embedding client uses the Cognitive Services Entra token scope.
The worker identity needs **Search Service Contributor** for bootstrap and
**Search Index Data Contributor** for document ingestion. The API
identity uses **Search Index Data Contributor** (query plus immediate email indexing), and identities calling embeddings
need **Cognitive Services OpenAI User** on the OpenAI resource. Semantic ranking
must be available/enabled on the provisioned Search service.

`infra/main.bicep` and `searchIntegration` in the new-tenant parameter file
reproduce these resource-scoped grants and the five settings on both runtime
identities in a fresh environment. The existing public Search service and
embedding account are referenced, not redeployed: networking, SKU, capacity
and authentication remain unchanged. The application GitHub workflow does not
deploy Bicep or alter RBAC. Existing manually assigned roles are not overwritten.

On 14 November 2026, the live `atlas-submissions` index on
`ai-search-ama-vectordb` was initialized using Entra credentials. A second
initializer run returned `unchanged`; a read-back verified all 12 fields,
1536 dimensions, semantic configuration `default`, HNSW cosine, and no
vectorizers. This historical check proves index bootstrap only; document
ingestion and relevance must be checked separately after application deployment.

`SearchIndexService.EnsureIndex()` creates the requested fields, semantic
configuration `default`, and HNSW cosine vector profile `hnsw-cosine`, using the
configured dimension count. There is no index vectorizer. It runs at startup;
an unchanged index causes no update. Updates preserve unmanaged fields and
configurations and use an ETag. Incompatible changes are rejected explicitly;
Atlas never deletes/rebuilds an existing index. Transient Search connectivity or
service failures are logged without disabling existing intake. Invalid settings,
authorization failures and incompatible schemas fail startup explicitly.

Bootstrap independently from the repository root (after syncing the worker's
environment and supplying settings via its `.env` or environment):

```powershell
uv run --project .\services\submission-intake\src\submission_intake --no-sync python .\scripts\ensure-search-index.py
```

`SearchService.index_submission` embeds batches of 32 inputs and uses
`mergeOrUpload` batches of at most 100. HTTP/document 429 and 503 failures retry
at most five times with exponential backoff, jitter and `Retry-After`. Stable
SHA-1 IDs replace existing chunks; only obsolete IDs in the same submission
partition are deleted after successful uploads. Partial single-file processing
does not delete other files, and attachment cleanup never deletes mail.

The deterministic brief is stored as JSON and plain text beside the worker
artifacts; the draft holds its active batch pointer for retrieval. Superseded
batches cannot replace current readiness. Unknown facts
remain explicit gaps. JSON amounts use currency base units, not display millions.
Duration/count timeline entries cover document reading, brief readiness and
index readiness. No document content or vectors are logged.

Backend endpoints require the existing server-only `x-atlas-intake-key`:

- `GET /api/submissions/{id}/brief`: JSON brief, or HTTP 202 while processing.
- `POST /api/search`: `{submissionId, query, top:5, includeReference:false, docRoles?}`;
  returns `[{content,fileName,section,locator,docRole,score,rerankerScore}]`.
  Keyword, locally computed query vector, pre-filtered partition and semantic
  `default` ranking are combined. References are included only on explicit request.

The Node `SearchService.SearchSubmission` is reusable by a later voice tool.
No voice or realtime functionality is included in this change.

Optional reference ingestion uses the same Python chunker and ingestion service:

```powershell
uv run --project .\services\submission-intake\src\submission_intake --no-sync python .\scripts\index-reference-docs.py --dry-run
# An alternative, explicitly supplied Office/PDF corpus:
uv run --project .\services\submission-intake\src\submission_intake --no-sync python .\scripts\index-reference-docs.py --directory .\samples\reference
```

The default corpus allowlists canonical Nordmarsch prior bound terms, clause
library and drafting rules JSON, never expected/golden output files. It replaces
only those reference filenames, preserving other reference corpora.
See the root README's December demo rebase section for guarded Cosmos refresh,
old seed cleanup and the shared `ATLAS_DEMO_TODAY` business clock.

Use filenames/subdirectories containing `clause` or `guideline` to select those
roles; other reference files use `prior_treaty`. PDFs need Document Intelligence.
`--dry-run` reads documents and prints role counts without embedding or uploading.

Verification (from the repository root):

```powershell
uv run --project .\services\submission-intake\src\submission_intake --no-sync python .\scripts\search-smoke.py
uv run --project .\services\submission-intake\src\submission_intake --no-sync python .\scripts\search-smoke.py --live
npx vitest run server\search-service.test.mjs server\search-workflow.test.mjs server\submission-intake.test.mjs
```

Offline smoke verifies the real five-file brief and role counts. Live smoke uses
only `SUB-SEARCH-*` fixture IDs, then checks actual semantic top results, partition
isolation and unchanged reprocess counts. The local Azure CLI identity needs
Search Index Data Contributor and embedding access; worker identity assignments
do not grant permissions to that local caller. No application is deployed by
these commands. After GitHub Actions deployment, post the five documents with
`scripts/send-test-submission.ps1` and verify the brief/search endpoints and
readiness events for that returned submission ID.

The CLI returns `created`, `updated` or `unchanged` and exits unsuccessfully on
any failure; it requires no Blob/Service Bus/Foundry settings.

`Chunker.chunk(extraction, submission_id=..., doc_role=..., umr=...)` consumes
the **saved extraction representation**, not original files:

- Native DOCX preserves heading hierarchy, paragraphs, table rows and their
  locators in an additive `blocks` property; existing plain-text agent input is
  unchanged. Slip/clause/prior-treaty tables become individual key/value, clause
  or layer-row chunks with heading context. Survey/supporting/guideline tables
  remain Markdown.
- Workbooks retain cached numeric text for the agent and formatted values for
  search, including percentages. Each sheet contributes title/notes/headers
  plus up to **200 data-row sentences**, with original sheet/row citations.
  Search text is not the source of authoritative numeric answers.
- PDF/scan Document Intelligence Markdown is split by headings; page markers
  and Markdown/HTML tables retain citation context. Inline images are omitted.
- `Chunker.chunk_email(...)` consumes receipt text directly, strips HTML,
  common signature/disclaimer tails, scripts/styles and images, and emits the
  subject/body under role `email`. It is not yet connected to mailbox receipt.
- Keys are URL-safe SHA-1 of `submissionId|fileName|chunkIndex`. Reference chunks
  require `submission_id="reference"` and `is_reference=True`.

Prose split sizes target **150-500 actual `cl100k_base` tokens**, including
heading context, with approximately 10% body overlap only when a unit is split.
Atomic clause/table rows and short sections/emails may be shorter than 150
tokens: they are not padded or merged with unrelated facts. No chunk exceeds
500 tokens. Long emails are split rather than silently truncated. The tokenizer
vocabulary is fetched/cached once locally and baked into the Docker image at
build time, so deployed chunking makes no tokenizer network call.

Focused checkpoint validation:

```powershell
Set-Location .\services\submission-intake\src\submission_intake
uv run --no-sync python -m pytest tests\test_settings.py tests\test_search_index.py tests\test_chunker.py tests\test_document_intelligence.py tests\test_processor.py -q
```

## Local validation

Copy `.env.example` to `.env`, authenticate with `az login`, and ensure your identity has the
same data-plane roles as the deployed service.

```powershell
Set-Location .\services\submission-intake\src\submission_intake
uv sync --frozen --no-install-project
uv run --frozen python -m unittest discover -s tests -v
uv run --frozen python main.py
```

`GET /live` is available on port 8089. Local calls require network access to the private
Storage, Document Intelligence, and Foundry endpoints.
