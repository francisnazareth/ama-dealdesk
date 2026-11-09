# Atlas Submission Intake Agent

The submission intake service is a private, queue-triggered Container App that uses the
existing Microsoft Foundry project and model. It performs deterministic file handling and
Document Intelligence extraction before asking Foundry to classify and assess the submission.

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
4. Run `prebuilt-layout` through Document Intelligence.
5. Store extraction artifacts in the private `intake-results` container.
6. Ask `gpt-6.1-sol` to classify documents, identify missing information and contradictions,
   and produce a typed analysis.
7. Publish a compact `submission.intake.result` message to `agent-results`.

Rejected contracts and unsafe archives are dead-lettered. Transient Azure or model failures
are abandoned for the queue's bounded retry policy.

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
