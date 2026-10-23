# Architecture

## Current vertical slice

```mermaid
flowchart LR
  U[Underwriter] --> W[React workbench]
  W --> D[Typed synthetic fixtures]
  W --> O[Deterministic workflow policy]
  O --> G[Missing-data and authority guardrails]
  W --> A[Local audit export]
```

The prototype is intentionally local and deterministic. `src/domain.ts` separates source facts, pricing scenarios, exceptions, audit events, and human decisions. `src/orchestration.ts` contains workflow routing and bind invariants. `src/data.ts` provides synthetic golden scenarios. The React workbench renders those contracts without embedding control decisions in visual components.

## Target production shape

```mermaid
flowchart TB
  subgraph Client
    W[Underwriter web app]
  end
  subgraph Application
    API[Authorized API]
    WF[Durable treaty orchestrator]
    AG[Specialist agent services]
    PE[Approved pricing adapters]
    GOV[Governance policy engine]
  end
  subgraph Data
    DB[(Relational store)]
    OS[(Encrypted object store)]
    CL[(Versioned clause library)]
    AL[(Append-only audit ledger)]
  end
  subgraph External trust boundary
    ID[Microsoft Entra ID]
    DI[Document extraction]
    FM[Approved model endpoint]
  end

  W --> ID
  W --> API
  API --> WF
  WF --> AG
  AG --> DI
  AG --> FM
  AG --> PE
  AG --> CL
  WF --> GOV
  API --> DB
  AG --> OS
  WF --> AL
  GOV --> AL
```

Every handoff should be a strict versioned contract with an idempotency key, source provenance, confidence, approved model/configuration versions, timestamp, and actor. Deterministic calculations remain in approved adapters; generative output is recommendation or draft content only.

## Workflow invariants

- Missing required values generate an exception and are never inferred.
- A reconciliation delta above the configured 10% threshold pauses for review.
- Pricing cannot run on missing or unapproved inputs.
- Draft terms cite approved clause IDs and block on missing variables or conflicts.
- Authority breaches require a separate co-approver.
- Only an authenticated human action can enter a bound or declined terminal state.
- Retries reuse idempotency keys; exhausted work enters a dead-letter queue and creates a human task.

## Architecture decisions

1. **TypeScript across contracts and UI** reduces drift at handoff boundaries.
2. **Deterministic local fixtures** make demo and test outcomes reproducible.
3. **Control policy outside components** keeps human-approval rules reusable by a future API.
4. **Append-only audit target** preserves decision history; corrections add events rather than rewriting history.
5. **Approved adapter interfaces** separate authoritative calculations from generated narrative.
