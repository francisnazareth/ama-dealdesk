# Prompt 02: Solution Architecture

Design the target architecture for the workbench. Produce Mermaid diagrams for system context, containers, agent orchestration, and the submission-to-bind sequence.

Show:
- Web application, API, workflow/orchestration service, specialist-agent services, authoritative pricing engine adapters, document extraction, relational store, object store, clause library, audit ledger, identity, secrets, monitoring, and human approval tasks.
- Trust boundaries and data flows.
- Typed agent handoffs with confidence and provenance.
- Retry, timeout, idempotency, dead-letter, and human-escalation behavior.
- Clear separation between deterministic calculations and generative recommendations.
- Deployment environments and synthetic-data-only prototype controls.

Create `docs/architecture.md` and Architecture Decision Records for major choices. Identify assumptions rather than presenting them as source facts.
