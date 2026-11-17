# Terms Drafting Agent: seed data (Rheinland Mutual, Property Cat XoL 2027)

Sample data for the Atlas Terms Drafting Agent. All parties, figures, people and clause wordings are fictitious.
The clause texts are simplified demo wordings, not market model clauses and not legal advice. Money in full EUR, rates as decimals.

Put these files in the same seed folder as the Exposure Reconstruction (00-90) and Technical Pricing (50-95) files.
The agent also reads 21_current_2027_treaty_terms_from_slip.json.

## File map

| File | docType | What it is |
|---|---|---|
| 70_terms_drafting_request.json | TermsDraftingRequest | Handoff from Technical Pricing after the underwriter decided every layer. Slip clause references and parameters, open issues, imputed years, output file name. |
| 71_clause_library.json | ClauseLibrary | 16 clauses (v2026.4): id, version, status, mandatory, standard, variantOf, replacedBy, parameters, wording. |
| 72_drafting_rules.json | DraftingRules | Mandatory clauses, automatic actions, escalation and notify rules, subjectivity rules, premium rules, never-do list. |
| 80_terms_drafting_agent_config.json | AgentConfig | L3 autonomy, LLM limits (comments and cover note only), document settings, release gate. |
| 97_expected_terms_draft.json | TermsDraft | Golden output for automated tests. |
| Rheinland Mutual 2027 - Draft Contract Wording (expected).docx | (Word) | What the generated Word file should look like: tracked changes and comments against the slip. |
| reference_drafter.py | (code) | Python reference (python-docx 1.2). `python reference_drafter.py <seed_dir> <out_dir>` writes terms_draft.json and the .docx. |

## Underwriter decisions in the request
| Layer | Slip ROL | Technical ROL | Decision | Agreed ROL | Agreed / technical |
|---|---|---|---|---|---|
| L1 | 18.00% | 23.97% | EDIT (negotiated) | 22.50% | 0.9387 -> escalation |
| L2 | 9.50% | 10.56% | Accept counter-offer | 10.75% | 1.0180 |
| L3 | 5.00% | 5.04% | Accept with note | 5.00% | 0.9921 -> note |
| L4 | 2.60% | 2.23% | Accept | 2.60% | 1.1659 |

Deposit premium rises from EUR 32.50m to EUR 36.00m (+10.77%); minimum and deposit premium EUR 32.40m.

## Planted findings (expected)
Escalations (status AWAITING_UNDERWRITER_APPROVAL):
1. Layer 1 agreed ROL is below 95% of technical: senior underwriter referral.
2. CL-EXC-021 terrorism exclusion (non-certified acts only) is a non-standard broker variant of the house standard CL-EXC-020: underwriter approval and Group Legal sign-off.

Automatic actions (done and commented in the Word file):
- CL-EXC-019 communicable disease exclusion is withdrawn: replaced with CL-EXC-023.
- Mandatory clauses missing from the slip added: CL-GEN-001 Several liability, CL-GEN-007 Access to records.
- Subjectivities added: location split of the acquired Bavarian agricultural book by 15 Dec 2026; confirmation of AY2019 losses.
- Rates, deposit premiums, adjustment rates and minimum and deposit premium updated as tracked changes.

Notification only: Layer 3 agreed at 99.2% of technical (within authority).
Not added: CL-EXC-020, because its variant CL-EXC-021 is present (the variant is escalated instead of adding a conflicting clause).

## House-standard mapping

The existing 2026.4 libraries contain approved CL-EXC-020 v2.1. CL-EXC-021
is non-standard (`standard: false`) and identifies it through `variantOf`.
The server loader exposes these existing fields as `isHouseStandard` and
`houseStandardEquivalent`; it does not rewrite source libraries, wording,
versions or pinned hashes. Clause identity is the pair of clause ID and version;
identical duplicates collapse and conflicting duplicates are rejected.

Replacement uses the library mapping and approved wording, removes the matching
Legal escalation and records the deviation in `changesVsSlip`. It does not
require an alternative ID copied into the escalation.

`71_clause_library_audit.jsonl` is a sample `ClauseLibraryUpdated` audit fixture
for this metadata projection, attributed to the system loader. It explicitly
records that source libraries are unchanged. It is not a new wording approval
or a production event, and reads do not emit update events. Existing create-only
reference imports remain idempotent and preserve their source hashes.
