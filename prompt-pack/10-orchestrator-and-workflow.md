# Prompt 10: Treaty Orchestrator and Workflow

Implement the per-treaty orchestrator as a state machine.

Suggested states:
RECEIVED, INTAKE_PROCESSING, INTAKE_EXCEPTION, RECONCILING, RECONCILIATION_EXCEPTION, PRICING_READY, PRICING_REVIEW, TERMS_DRAFTING, TERMS_REVIEW, AUTHORITY_REVIEW, READY_FOR_BIND_DECISION, BOUND_BY_HUMAN, DECLINED_BY_HUMAN, FAILED.

Requirements:
- Typed inputs and outputs for every transition.
- Confidence- and policy-based routing.
- Idempotency keys, retries, timeouts, compensation, and dead-letter handling.
- Human tasks that pause automation.
- No transition to BOUND_BY_HUMAN without authenticated human action and required co-approval.
- State-transition and audit events.
- Trace view of agent handoffs.

Add invariant and end-to-end workflow tests.
