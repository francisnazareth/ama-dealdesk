# Exposure Reconstruction Agent: seed data (Rheinland Mutual, Property Cat XoL)

Sample data for the Atlas Exposure Reconstruction Agent. All parties, figures and model names are fictitious.
All monetary values are in full EUR (no millions), so `434000000000` = EUR 434,000m.

## File map

| File | docType | What it is |
|---|---|---|
| 00_treaty_lineage.json | TreatyLineage | Links the 2027 treaty to the 2026 treaty (`priorTreatyId`). Start here to find "last year". |
| 10_prior_2026_bound_treaty_terms.json | BoundTreatyTerms | 2026 terms as bound: layers, rates, GNPI, pricing basis references. |
| 11_prior_2026_bound_exposure.json | CanonicalExposureDataset | 2026 exposure as held in the reinsurer's records (the baseline). |
| 12_prior_2026_cat_model_results.json | CatModelResults | 2026 model results used for pricing, with model versions. |
| 13_prior_2026_loss_history_at_renewal.json | LossHistory | Loss history as known at the 2026 renewal (valuation 31 Dec 2024, 2026 index basis). |
| 20_current_2027_exposure_from_intake.json | CanonicalExposureDataset | 2027 exposure from the Intake Agent, including broker-stated expiring values. |
| 21_current_2027_treaty_terms_from_slip.json | TreatyTerms | 2027 terms from the broker slip. |
| 22_current_2027_cat_model_results_from_intake.json | CatModelResults | 2027 model results from the submission. |
| 23_current_2027_loss_history_from_intake.json | LossHistory | 2027 loss history (valuation 31 Dec 2025, 2027 index basis). AY 2019 missing. |
| 30_exposure_reconstruction_request.json | ExposureReconstructionRequest | The handoff from Intake that triggers the agent. |
| 40_agent_config.json | AgentConfig | Thresholds, baseline rule, allowed actions and mandatory escalations (L3). |
| 90_expected_findings.json | TestExpectations | What the agent should find. Use for automated tests and demo checks. |

## Processing order for the agent
1. Read `30_exposure_reconstruction_request.json`.
2. Resolve the prior treaty via `00_treaty_lineage.json` (`TR-2027-RMV-001` -> `TR-2026-RMV-001`).
3. Load prior-year documents (10-13) and current-year documents (20-23) by `id`.
4. Apply `40_agent_config.json`: compare against bound records first, report broker-stated deltas alongside.
5. Act within L3 (restate, backfill flagged as imputed, reconcile) and escalate everything listed in `mustEscalate`.
6. Compare output with `90_expected_findings.json`.

## Planted findings (headline)
- Broker-stated 2026 TIV (EUR 409,400m) is 0.86% above the bound record (EUR 405,900m), driven by NRW and Bavaria.
- Bavaria TIV +17.5% against bound records (+14.3% against broker-stated). Escalate.
- Agricultural TIV +40.9%; Bavaria agricultural +132.7% (acquired book). Escalate.
- Vendor model B models EUR 2,200m (0.5%) less TIV than the schedule. Escalate.
- Blended 1-in-100 OEP +14.8% and AAL +11.5% while TIV is +6.9%. Escalate, both model versions changed.
- Layer 4 limit raised from EUR 200m to EUR 250m (programme top EUR 550m -> EUR 600m). Escalate.
- June 2024 flood incurred +20.6% since last renewal (restated). Escalate. Flood Bernd +6.3% (no escalation).
- AY 2019 missing in the 2027 submission, but present in prior-year records (EUR 38.0m): backfill as imputed (x1.02).

## Moving to Cosmos DB later
Each document already has `id`, `docType` and `partitionKey` (`RMV-PROPCAT-XOL`, the treaty lineage).
Suggested containers: `treaties` (lineage, terms), `exposure`, `catModelResults`, `lossHistory`, `handoffs`, `config` (partition key `config`).
A single container partitioned by `/partitionKey` with `docType` as a discriminator also works for the demo.
Keep the JSON loader behind a repository interface so the switch to Cosmos DB changes only the data access layer.
