# Security and governance

This document is a prototype threat-model aid, not legal advice or a compliance certification.

## Production control boundaries

- Authenticate with Microsoft Entra ID and authorize every API action by role, treaty assignment, tenant, and environment.
- Keep underwriter, manager, pricing actuary, model-risk reviewer, compliance reviewer, and administrator permissions separate.
- Store secrets in a managed secret store; never send credentials or document bodies to telemetry.
- Encrypt documents and structured records in transit and at rest.
- Validate strict, versioned schemas and reject unknown fields at every trust boundary.
- Restrict uploads by size and type, quarantine unsupported files, and require malware-scan clearance before extraction.
- Treat all submission text as untrusted data. Document content cannot alter system prompts, tools, policies, model versions, clause sources, or workflow state.
- Encode generated output before display and keep treaty-scoped authorization on every object read.
- Use immutable or append-only audit storage with integrity checks and separate retention policy.

## Abuse cases

| Threat | Required mitigation |
|---|---|
| Manipulated submission | Malware scanning, schema validation, provenance, content hashing, and reconciliation |
| Forged provenance | Server-generated references, artifact hashes, and audit-chain verification |
| Unauthorized bind | Entra authentication, role checks, assignment checks, human-only transition, and four-eyes policy |
| Clause injection | Versioned allow-listed library and rejection of uncited wording |
| Model substitution | Approved deployment registry and version check before invocation |
| Audit deletion | Append-only ledger, integrity monitoring, and segregated administrative duties |
| Cross-treaty leakage | Treaty-scoped authorization, storage partitioning, and negative isolation tests |
| Prompt injection | Untrusted-document delimiters, no document-driven tool selection, strict outputs, and adversarial tests |

## Logging

Log identifiers, policy outcomes, hashes, model/configuration versions, latency, confidence, actor, and timestamps. Do not log source document bodies, extracted sensitive fields, access tokens, secrets, or complete model prompts containing submission data.

## Regulatory review aids

Evidence can be mapped for specialist review against Solvency II model governance, DORA operational resilience, FINMA outsourcing/model-risk expectations, and applicable EU AI Act considerations. Each mapping must name an owner, evidence source, validation date, and open limitation. Mapping does not establish applicability or compliance.
