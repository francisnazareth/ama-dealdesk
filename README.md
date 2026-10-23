# Atlas Underwriting Workbench

A synthetic-data-only prototype for supervised treaty underwriting. Atlas demonstrates how submission intake, exposure reconciliation, deterministic pricing, approved-clause drafting, human approvals, audit evidence, and model-governance controls can appear in one responsive workbench.

The prototype never binds a treaty automatically. Missing facts remain missing, model output is labelled as recommendation-only, and authority exceptions pause for an authenticated human decision.

## Run locally

Requirements: Node.js 22 or later and npm 10 or later.

```powershell
npm install
npm run dev
```

Open the local URL printed by Vite. Useful validation commands:

```powershell
npm run lint
npm test
npm run build
```

## Demo sign-in

Use any valid `@atlas.ch` email address with any non-empty password. Unlisted addresses receive a synthetic Treaty Underwriter profile. The predefined accounts below retain their role-specific access:

| Email | Role |
|---|---|
| `maya.chen@atlas.ch` | Treaty Underwriter |
| `elena.rossi@atlas.ch` | Underwriting Manager |
| `noah.williams@atlas.ch` | Pricing Actuary |
| `aisha.rahman@atlas.ch` | Model Risk Reviewer |
| `lucas.meyer@atlas.ch` | Compliance Reviewer |
| `sofia.andersson@atlas.ch` | Platform Administrator |

The selected demo identity is stored in browser local storage so refreshes preserve the session. Use the profile menu to sign out or switch roles. Only the Treaty Underwriter role can record the final bind decision.

## Prototype roles

- Treaty underwriter: reviews facts, pricing, wording, exceptions, and records the final decision.
- Underwriting manager: supplies four-eyes approval above delegated authority.
- Pricing actuary: reviews approved pricing inputs and adapter outputs.
- Model-risk reviewer: inspects versions, confidence, controls, and overrides.
- Compliance reviewer: uses the evidence mapping as a review aid.
- Platform administrator: configures approved versions and access policy.

## Included scenarios

1. **Alpine Mutual** — standard submission progressing through pricing review.
2. **Nordstern Industrie** — missing attachment and subject premium; automation stops at intake.
3. **Meridian Coastal** — material exposure delta and delegated-authority exception.
4. **Bermuda Arc Re** — bind-ready scenario requiring a rationale and four-eyes approval.

All cedants, brokers, documents, people, and values are fictional.

## Workbench areas

- Submission queue with search and status filtering
- Source-document and provenance-linked extracted facts
- Prior/current exposure reconciliation with a configurable 10% threshold
- Deterministic scenario pricing with assumptions separated from recommendations
- Approved clause sources, unresolved variables, and prior-year redlines
- Human exception and approval inbox
- Exportable JSON decision trail
- Continuous model-governance dashboard
- Human-only bind confirmation with delegated-authority guardrails

## Architecture

The current vertical slice is an in-browser TypeScript prototype. Domain contracts and deterministic workflow policy are kept outside the UI so API, durable workflow, object store, database, identity, document extraction, and approved model adapters can replace fixtures without changing control semantics. See [Architecture](docs/architecture.md).

## Security and governance

This prototype includes UI and domain guardrails but does not provide production authentication, authorization, immutable persistence, malware scanning, encryption, or tenant isolation. Those integration boundaries and abuse cases are documented in [Security and governance](docs/security.md).

## Demo reset

Use the profile menu to sign out. Fixture data is immutable and no decisions are persisted across reloads.

## Limitations

- No real insurer or broker data; synthetic examples only.
- No backend, durable workflow engine, object storage, or production model call.
- Authentication is a local `@atlas.ch` dummy-login simulation and is not a security boundary or Entra ID integration.
- The audit export is generated locally and is not cryptographically signed.
- Pricing calculations are deterministic demonstration fixtures, not actuarial advice.
- Regulatory mappings are review aids only, not legal advice or compliance certification.
- No business outcome, loss-ratio improvement, or regulatory compliance claim is made.
