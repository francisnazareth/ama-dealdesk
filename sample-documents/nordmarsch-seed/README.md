# Atlas seed data: Nordmarsch scenario (Weserstein Agri Property Cat XoL 2027)

Self-contained JSON seed set for all agents, matching the four Nordmarsch sample documents
(broker slip, exposure schedule, cat loss triangles, cat model outputs). Fictitious data.
All companies named (Nordmarsch Agrar eG, Weserstein Versicherung AG, Alpenkreuz Re AG,
Glaernisch Re AG, Wharfside Re Brokers Ltd) are fictitious.

## Cast
| Role | Party |
|---|---|
| End customer (largest account) | Nordmarsch Agrar eG (EUR 6,080m TIV, 9.3% of programme) |
| Cedent (insurer) | Weserstein Versicherung AG, Agricultural Division, Bremen |
| Broker | Wharfside Re Brokers Ltd, London |
| Reinsurer (proposed lead, us) | Alpenkreuz Re AG, Zurich |
| Expiring lead (2026) | Glaernisch Re AG (Alpenkreuz Re wrote 25%) |

IDs: lineage `WSV-AGRI-CAT-XOL`; treaties `TR-2026-WSV-AGR-001` (bound) and `TR-2027-WSV-AGR-001`
(in underwriting); UMR `B9999MRB2701401`; submission `SUB-20261110-7C3D90E2`; correlation `corr-5b81c4d7`.

## How to use
Same file names as the earlier seed sets (the original property set and the earlier agri set), so each scenario is one folder:
```
seed/property-rmv/       <- original property set (UMR ...1234)
seed/agri-agravis/       <- earlier agri set (UMR ...1301)
seed/agri-nordmarsch/    <- this folder (UMR ...1401)
```
Point the app's seed loader at a folder. Check the reference engines with `python run_golden_checks.py`.

The source Office documents and four-primary broker ZIP in `../nordmarsch-inputs`
use Wharfside Re Brokers Ltd, London. Upload the refreshed ZIP for new submissions;
this fixture rename does not migrate existing saved submissions. Treaty IDs, UMRs,
financial inputs and expected financial outputs are unchanged.

## Files
| File | Agent | What it is |
|---|---|---|
| 00 | Exposure Reconstruction | Treaty lineage 2026 -> 2027 |
| 10-13 | Exposure Reconstruction | Prior-year bound terms, bound exposure, pricing cat model, loss history at renewal |
| 20-23 | Intake output | Canonical exposure (incl. `keyAccounts`), slip terms, cat model, loss history |
| 30 / 40 / 90 | Exposure Reconstruction | Request, config v1.1, expected findings |
| 50 / 51 / 60 / 95 | Technical Pricing | Request, assumptions 2027.2, config, expected result |
| 70 / 71 / 72 / 80 / 97 | Terms Drafting | Request, clause library 2026.4, drafting rules 2026.5, config, expected draft (+ expected .docx) |
| 85 / 86 / 87 / 88 / 99 | Model Governance | Policies, approved register 2026.11b, event stream (32 events), config, expected result |

## What changed vs the original seed set (all backward compatible)
| Item | Change | Effect on original set |
|---|---|---|
| 40 exposure config 1.1.0 | Adds key-account thresholds (change > 10%, share > 8%) and a model coverage-gap rule | Same findings |
| reference_pricer.py (engine 1.1.0) | Optional Vendor B business-interruption gross-up, named imputed events, optional minimum ROL | Same results (adds field `minimumRateOnLineApplied`) |
| 51 assumptions 2027.2 | Adds minimum technical ROL 1.5% | Not used by original set |
| 72 drafting rules 2026.5 | Adds subjectivities for missing geocodes, outstanding survey, missing greenhouse hail class | Not used by original set |
| reference_drafter.py | Territory, perils, title, GNPI and claims threshold read from slip terms; comment on below-authority layers even when the rate is unchanged | Same TermsDraft (adds field `createdAt`) |
| reference_governor.py | Result ID and treaty ID taken from the event stream | Same result |
| 86 register 2026.11b | Adds the new versions; keeps all 2026.11 entries | Original set still passes |
| 71, 85, 88 | Unchanged copies | - |

## Planted issues and expected outcomes

### Exposure Reconstruction (18 escalations)
- **Broker vs bound:** the broker states expiring TIV EUR 61,500m, but the bound records show EUR 61,000m (+0.82%).
  The gap is in North Rhine-Westphalia (broker 12,400 vs bound 11,900), from EUR 500m of mid-term additions.
- **Hidden growth:** North Rhine-Westphalia grows +8.9% against the broker's figure (looks fine), but +13.4% against the bound records (escalate).
- **LoB and cell growth:**
  - greenhouses +18.9%;
  - agri-processing +10.4%;
  - Lower Saxony greenhouses +37.1%;
  - North Rhine-Westphalia agribusiness +23.8%;
  - North Rhine-Westphalia agri-processing +27.6%.
- **Key account Nordmarsch:** TIV +22.8% and 9.3% share of programme TIV.
  Largest site NMA-001 (EUR 560m property + EUR 180m business interruption) is in ZUERS 3 and geocoded to postcode centroid only.
- **Models:**
  - Vendor B models 1.26% less TIV (1,950 dropped locations) and does not model business interruption (EUR 1,450m).
  - 1-in-100 OEP +13.1% and AAL +12.7% (hail-driven), against TIV growth of +6.9%.
  - Both vendor model versions changed.
- **Structure:** Layer 4 limit increases from 70 to 90 (+28.6%).
- **Loss development:** Flood June 2024 is +17.5% against the prior-year view.
- **Backfill, no escalation:** AY2020 is missing. It is backfilled from prior-year records as Storm Sabine, EUR 17.34m after restating, which hits Layer 1.

### Technical Pricing (engine 1.1.0, assumptions 2027.2)
Vendor B is grossed up x1.0127 for dropped locations and x1.0230 for business interruption. A 2% data-quality load applies for missing geocodes.

| Layer | Proposed ROL | Technical ROL | Adequacy | Recommendation |
|---|---|---|---|---|
| Layer 1 (15 xs 15) | 30.00% | 31.65% | 0.948 | Counter at 31.75% |
| Layer 2 (30 xs 30) | 13.00% | 12.54% | 1.036 | Accept |
| Layer 3 (60 xs 60) | 6.00% | 3.97% | 1.511 | Accept |
| Layer 4 (90 xs 120) | 2.80% | 1.50% (minimum ROL) | 1.867 | Accept |

Programme adequacy 1.186.

Flags:
- rate cut against risk on all four layers;
- imputed year (AY2020) used in the experience;
- minimum ROL applied on Layer 4;
- several sensitivities flip the Layer 1 and Layer 2 recommendations.

**Story:** the broker's rate cut on Layer 1 is not supported by the experience (8.7m per year burning cost). The upper layers carry the margin.

### Terms Drafting
**Underwriter decisions:**
- Layer 1 EDIT, kept at 30.00% (0.948 of technical), which escalates for senior underwriter referral.
- Layers 2 to 4 accepted.
- Deposit premium EUR 14.52m; minimum and deposit premium EUR 13.07m.

**Automatic actions:**
- replace CL-EXC-019 with CL-EXC-023;
- add CL-GEN-001 and CL-GEN-007;
- add 4 subjectivities: geocodes, NMA-007 survey, greenhouse hail class, AY2020 confirmation.

**Escalations:** Layer 1 rate below authority, and non-standard terrorism clause CL-EXC-021.

### Model Governance (final status GREEN)
1. ICT incident: document-intelligence throttling, 3 retries, 140 s. Logged as INFO (DORA register).
2. AMBER x2: exposure confidence 0.86 and loss-history confidence 0.89, both acknowledged by Anna Keller.
3. RED: the draft comments were generated with unapproved prompt `drafting-comments-v2`. A hold is placed.
4. Layer 1 referral approved correctly by Markus Brunner (SeniorUnderwriter); CL-EXC-021 approved by Sofia Meier (Group Legal).
5. The first release request is BLOCKED by the open RED.
6. The comments are regenerated with `drafting-comments-v1`. This clears the hold, and the new draft version v1.1 enters the hash chain.
7. The second release request is ALLOWED, and the draft is released (marked approved for the broker, not sent).
