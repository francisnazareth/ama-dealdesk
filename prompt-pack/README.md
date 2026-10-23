# Agentic Treaty Underwriting Workbench

A GitHub Copilot prompt pack for prototyping a supervised multi-agent underwriting workbench for a Swiss global reinsurer.

## Source scenario

The workbench supports property-catastrophe and specialty treaty submissions across Switzerland, Germany, the United Kingdom, and Bermuda-fronted EU business. It ingests broker bundles, reconstructs exposure and loss data, runs technical pricing, drafts terms, routes exceptions to human underwriters, and retains an auditable decision trail.

## Target outcomes

- Reduce renewal cycle time by 40%.
- Reduce pricing-consistency variance across hubs by 50%.
- Increase submissions quoted per underwriter by 25%.
- Maintain an auditable trail suitable for FINMA and Solvency II model-risk review.
- Ensure the human underwriter owns the final bind decision.

## How to use

1. Start with `00-master-build-prompt.md` in GitHub Copilot Chat or Copilot coding agent.
2. Run prompts 01–04 to establish requirements, architecture, domain model, and repository scaffolding.
3. Run prompts 05–10 to implement the orchestrator and specialist agents.
4. Run prompts 11–14 for the user experience, governance, testing, and demo assets.
5. Require Copilot to show its plan and proposed file changes before editing the repository.

## Suggested stack

The source does not prescribe a technology stack. This pack suggests a pragmatic Microsoft-oriented prototype stack: TypeScript, React/Next.js, Node.js, PostgreSQL, object storage, Microsoft Entra ID, Azure OpenAI or Microsoft Foundry models, Azure AI Document Intelligence, Application Insights, and an append-only audit store. Treat these as implementation suggestions, not source requirements.

## Guardrails

- Never bind a treaty automatically.
- Never invent missing submission data.
- Separate extracted facts, calculated values, model recommendations, and human decisions.
- Record provenance, model/version, prompt/configuration version, confidence, timestamps, and human overrides.
- Use synthetic data only for the prototype and label it clearly.
- Do not represent the prototype as production-ready or legally compliant without formal review.
