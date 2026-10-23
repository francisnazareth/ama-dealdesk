# Prompt 07: Technical Pricing Agent

Implement the L2 Technical Pricing Agent as recommendation-only.

Requirements:
- Call an `ApprovedPricingEngine` interface; use a deterministic mock implementation for the prototype.
- Accept validated exposure, loss, cat-model, layer, and assumption inputs.
- Produce scenario outputs, technical price, recommended rate-on-line, proposed layer structure, assumptions, sensitivities, confidence, model/version, and provenance.
- Prevent operation when required inputs are missing or unapproved.
- Never present generated narrative as a calculated result.
- Require a human decision before any downstream commit.

Add tests for happy path, missing inputs, stale model version, out-of-range assumptions, engine failure, and reproducibility.
