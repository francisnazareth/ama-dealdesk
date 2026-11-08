# Technical Pricing Agent: seed data (Rheinland Mutual, Property Cat XoL 2027)

Sample data for the Atlas Technical Pricing Agent. All parties, figures, people and model names are fictitious.
All money is in full EUR. Rates are decimals (0.18 = 18% rate on line).

Put these files in the same seed folder as the Exposure Reconstruction files (00-90). The pricing engine also reads
21 (treaty terms), 22 (cat model results), 23 (loss history), 10 (prior bound terms) and 12 (prior cat model results).

## File map

| File | docType | What it is |
|---|---|---|
| 50_technical_pricing_request.json | TechnicalPricingRequest | Handoff from Exposure Reconstruction after the underwriter has actioned every escalation. Carries the adjustments to apply and the open issues. |
| 51_pricing_assumptions.json | PricingAssumptions | Approved, versioned pricing basis (2027.1): experience period, development, credibility, model blend, loads, recommendation bands, sensitivities. |
| 60_pricing_agent_config.json | AgentConfig | L2 autonomy, preconditions, mandatory flags, LLM usage rules (narrative only). |
| 95_expected_pricing_result.json | TestExpectations | Golden output: every intermediate and final number, flags and sensitivities. |
| reference_pricer.py | (code) | Python reference implementation that produced the golden file. Port it, do not call an LLM for numbers. |

## Method (per layer)
1. **Experience**: develop each event to ultimate with volume-weighted incurred chain ladder (age from valuation 2025-12-31), add imputed AY2019 (EUR 38.76m), apply the layer to each event, sum and divide by 10 years = burning cost.
2. **Exposure**: Vendor A and Vendor B layer expected loss. Vendor B is multiplied by 1.1072 (flood: replace the 12% broker load with Vendor A flood AAL) and 1.0051 (gross-up for 24,300 dropped locations). Blend 50/50, then add a 3% data-quality load for the unsplit agricultural book.
3. **Credibility**: Z = min(0.30, sqrt(events hitting layer / 60)). Expected loss = Z x burning cost + (1 - Z) x exposure EL.
4. **Risk load**: 10% cost of capital x 20% diversification factor x (layer loss at blended 1-in-200 OEP minus expected loss).
5. **Technical premium** = (EL + risk load) / (1 - 10% brokerage - 5% expenses) / (1 + EL / limit) (credit for 1 reinstatement at 100%).
6. **Adequacy** = proposed ROL / technical ROL. 1.00 or more: ACCEPT. 0.95 to 1.00: ACCEPT_WITH_NOTE. Below 0.95: COUNTER_OFFER at technical ROL rounded up to 0.25%.

## Headline expected result

| Layer | Credibility Z | Expected loss (EUR) | Technical ROL | Proposed ROL | Adequacy | Recommendation |
|---|---|---|---|---|---|---|
| L1 50 xs 50 | 0.30 | 11,833,568 | 23.97% | 18.0% | 0.751 | Counter at 24.00% |
| L2 100 xs 100 | 0.18 | 7,838,219 | 10.56% | 9.5% | 0.899 | Counter at 10.75% |
| L3 150 xs 200 | 0.13 | 3,660,014 | 5.04% | 5.0% | 0.992 | Accept with note |
| L4 250 xs 350 | 0.00 | 1,618,072 | 2.23% | 2.6% | 1.164 | Accept |
| Programme | | | technical EUR 35.69m | proposed EUR 32.50m | 0.911 | |

Story for the demo: the broker proposes rate cuts on every layer (-4.8% to -7.7%) while the modelled loss on line rises 10-15%,
so risk-adjusted rates fall 14-19%. The working layers (L1, L2) carry real loss experience (Flood Bernd 2021, June 2024 flood)
and are under-priced; the top layers are adequate. Sensitivities show L3 is the swing layer (flips with model choice and cost of capital).

## Moving to Cosmos DB later
Same convention as the Exposure Reconstruction seed: `id`, `docType`, `partitionKey` (`RMV-PROPCAT-XOL`, or `config` for assumptions and config).
Store `TechnicalPricingResult` documents in a `pricing` container, versioned, never overwritten.
