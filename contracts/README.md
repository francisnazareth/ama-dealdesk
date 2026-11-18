# Atlas contracts

The versioned JSON Schemas under `schemas` are the source of truth for agent
and service boundaries. They use JSON Schema 2020-12, reject unknown object
fields, and keep facts, calculated values, confidence, and provenance explicit.
The `v1.1.0` package adds the Exposure Reconstruction data, result, escalation,
audit, and Technical Pricing handoff contracts while preserving `v1.0.0`.

`versions.json` maps every public contract to its current and supported
versions. `config/blocking-issues.v1.0.0.json` contains the versioned,
deterministic stop/escalation rules consumed by orchestration.

Run `npm run contracts:generate:reconstruction` after changing reconstruction
fixtures or schemas, or `npm run contracts:generate` after changing another
schema. Generated TypeScript and Pydantic models are checked in for consumers
that do not run the generator. CI runs `npm run contracts:check` and
`npm run test:contracts`.

The v1.12.0 contracts add programme participation to pricing, independent Legal
referral resolutions to TermsDraft, and `DelegatedAuthorityMatrix`,
`TreatyBindState` and `BindApproval`. Regenerate with
`npm run contracts:generate:bind`. Bind state and approval snapshots are committed
together in the treaty partition with optimistic concurrency; prior approval
documents remain available as immutable decision history after completion.
The canonical bind state owns the current draft once created. An edit voids a
pending approval rather than changing the approved snapshot.

Breaking changes require a new schema directory and contract version. Do not
silently change the meaning of an existing version.

The v1.13.0 `TreatyBindState` and `BindApproval` separate quote approval from
release, firm order and underwriter binding. Approved and firm-order snapshots,
hashes, Outlook reservations and distinct human identities are persisted in the
same conditional journal/batch. Regenerate with `npm run contracts:generate:quote`.
The repository migrates v1.12.0 state atomically on access, preserves historical
approval documents, and records the legacy-demo bind correction in the audit outbox.

The v1.14.0 `review-evidence` contract defines value-level provenance, trusted
review actors, per-run identity, decision events and server chain verification.
It distinguishes captured, partial and uncaptured evidence and actual model
execution from deterministic processing. Provenance IDs bind the artifact
snapshot and JSON pointer; audit records retain their immutable append sequence
even when the timeline displays historical imports by event time. JSON exports
contain verification and run metadata; CSV contains every event field plus chain
verification columns. Regenerate with `npm run contracts:generate`.

The v1.11.0 `TermsDraft` adds optional, allowlisted `contractFields` for audited
manual document details, plus field-change audit entries. Pricing, signatures
and approval records are not editable contract fields. Existing source document
schema revisions remain accepted. After changing the document-field definitions,
run `npm run contracts:generate:contract-details`, `npm run contracts:check` and
`npm run test:contracts`.

Cosmos storage does not replace these schemas. The backward-compatible v1.0
envelope also supports `technical.pricing.requested` and
`terms.drafting.requested`; consumers enforce the matching `nextAgent`.
Reconstruction requests may include a strict `referenceContext` identifying
the scenario, lineage and treaty selected by confirmed UMR. Raw reference-data
envelopes are not proof that their embedded documents satisfy runtime contracts.

## AGRAVIS compatibility: v1.5.0

`versions.json` selects the strict v1.5.0 domain contracts for the agricultural
renewal inputs. Historical domain schemas remain available. A contract release
version is not the source document's `schemaVersion`: the new contracts accept
the original seed revisions, including `1.0.0`, without rewriting any source.

The v1.5.0 package adds typed optional cedent division, key-account/site and BI
exposure metadata, model BI/catalogue/drop metadata, indexed key-account losses,
slip terms, pricing BI adjustments and minimum ROL, drafting timestamps, and
configuration change logs. Indexed loss is required; nominal loss is optional
when the source contains indexed-only history. Do not infer or default nominal
amounts from indexed values.

`AgentConfig` uses four mutually exclusive, strict variants selected by
`agentName`: exposure reconstruction (L3), technical pricing (L2), terms drafting
(L3), and model governance (L4). Each variant retains its own required fields;
fields from another variant are rejected. `GovernancePolicies`, `ApprovedRegister`,
and `PricingAssumptions` are now registered explicitly.

The domain `ExposureReconstructionRequest` is registered separately as
`exposure-reconstruction-document-request`; the normalized intake request and its
original registry entry are not changed. Pricing and terms request contracts
also retain explicit, strict historical handoff variants. The old pricing
handoff's previously open rate context is now typed; published older schemas
remain available for legacy placeholder data.

`contracts/tests/agravis.test.ts` validates all 21 unchanged AGRAVIS input JSON
documents and all 21 property reference inputs directly from their source
directories. Expected/golden documents and event streams are excluded. It also
checks historical examples, required variant fields, closed object boundaries,
invalid AGR metadata and financial bounds, and generated TypeScript compilation.
No golden outputs are copied into contracts.

Regenerate v1.5.0 schemas and both model languages:

```shell
node contracts/scripts/generate-agravis-schemas.mjs
npm run contracts:generate
npm run contracts:check
npm run test:contracts -- --maxWorkers=2
```

With Pydantic 2 installed, additionally run
`python -m unittest discover -s contracts/tests -p test_generated_models.py`
to check all 42 sources against the generated Python models and exercise strict
nested validation. JSON Schema remains the authoritative boundary validator;
it does not assert that absent intake metadata was extracted or manufacture it.

## Readable intake and programme evidence: v1.6.0

The four original OOXML primaries remain sufficient for ZIP intake. Normalized
v1.6.0 contracts preserve actual slip premium/GNPI, loss index/threshold and model
metadata for strict v1.5.0 domain materialization. Normalized v1.0.0 remains
accepted. Artifact references retain the producer's version; the optional
`inputs.supportingEvidence` is not a fifth required primary.

`supporting-evidence-intake` validates the normalized artifact with
`schemaName: supporting-evidence`; `supporting-evidence` validates the separate
canonical `docType: SupportingEvidence`. Both are v1.6.0, closed and typed.
CSV column names preserve original units; each row retains its file hash and
row locator. Surveys retain source paragraphs, dates and recommendations.
Duplicate files are excluded by byte hash, not filename.

Canonical evidence excludes submission identity and uses
`supporting-evidence-` plus SHA256 of UTF-8
`[treatyId, schemaVersion, asOfDate, ...sortedSourceHashes].join("|")`.
Without an uploaded optional artifact, reconstruction may use one preloaded
record matching the confirmed UMR, treaty, lineage, scenario and year exactly.
Conflicting applicable evidence versions require explicit selection.
Evidence is always demonstration/pending_review: original and revised flood
zones coexist, unknown hail classes remain unknown, and future survey dates
and R1/R2 subjectivities remain ordinary downstream human-review issues.
Evidence receipt is neither risk approval nor authority to bind.

Regenerate v1.6 schemas with
`node contracts/scripts/generate-intake-evidence-schemas.mjs`, then
`npm run contracts:generate`. After regenerating older schema packages, run the
v1.6 generator last to retain the latest registry version.

## Pricing result states: v1.7.0

The current pricing-result contract is a closed union of `PRICED`,
`BLOCKED_PRECONDITION`, and `ERROR`. Successful results retain every required
financial section. Blocked and failed results instead require nonempty
`blockedReasons`, empty layers and no underwriter decision; no zero-valued or
fabricated calculations are used. Existing engine diagnostic fields and
typed failure audit details are retained. The UI displays the actual reasons,
and blocked results cannot progress to terms.

Generate this schema with
`node contracts/scripts/generate-pricing-result-schema.mjs`, then run
`npm run contracts:generate`, `npm run contracts:check`, and
`npm run test:contracts`. Keep the registry's pricing-result entry at v1.7.0
after regenerating older schema packages. Historical v1.2.0/v1.3.0 schemas
are unchanged; source documents retain their original `schemaVersion`.

Revised programme evidence is create-only. An operator can explicitly select a
replacement using the strict `SupportingEvidenceSelection` contract in v1.7.0.
The selection identifies the exact programme and immutable evidence ID, operator,
timestamp and correction reason. Later selections supersede the previous selection
ID; missing predecessors, forks, missing records and cross-programme targets fail
closed. Without an explicit selection, conflicting evidence versions still block.
Selecting corrected demonstration evidence is not an underwriting approval.
