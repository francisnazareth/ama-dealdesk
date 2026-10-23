# Prompt 09: Model Governance Agent

Implement a continuously operating Model Governance Agent and policy engine.

Define configurable checks for:
- Required provenance and model/version metadata.
- Approved models, prompts, pricing adapters, and clause-library versions.
- Confidence thresholds and human escalation.
- Segregation of duties and four-eyes approval above delegated authority.
- Missing or altered audit events.
- Data-retention and third-party-register evidence placeholders.
- Override reason and reviewer identity.

The agent may detect, block, alert, and create review tasks. It must not make legal conclusions. Produce a control-to-evidence matrix explicitly labelled for specialist validation.
