# Prompt 13: Testing and Agent Evaluation

Create a comprehensive test and evaluation suite.

Include:
- Unit and schema-contract tests.
- Golden datasets for extraction, normalization, reconciliation, pricing-adapter, and clause selection.
- Agent evaluations for factual grounding, provenance coverage, missing-data behavior, unsupported-clause rate, escalation precision/recall, reproducibility, and human-approval enforcement.
- Adversarial tests for prompt injection in documents, malformed spreadsheets, conflicting units, hidden instructions, manipulated prior-year data, and authority bypass.
- End-to-end scenarios for standard, missing-data, >10% delta, low confidence, pricing-engine failure, and delegated-authority breach.
- Performance tests for renewal-window bursts.
- An evaluation report template with pass/fail thresholds and known limitations.

Do not manufacture successful results. Execute available tests and report actual outcomes.
