# Prompt 06: Exposure Reconstruction Agent

Implement the L3 Exposure Reconstruction Agent.

It must:
- Reconcile current exposure and loss records against supplied prior-year synthetic records and cat-model runs.
- Produce field-level and aggregate differences with source references.
- Use transparent deterministic reconciliation rules.
- Escalate any configured material delta, with 10% as the initial threshold.
- Explain which records produced each delta.
- Never silently overwrite source facts.
- Emit reconciled records, unresolved items, confidence, and a recommended next action.

Create tests for exact match, acceptable variance, >10% delta, missing prior-year data, incompatible units, and duplicated records.
