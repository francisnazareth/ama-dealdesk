# Prompt 04: Repository Scaffold

Create a production-shaped prototype repository using TypeScript. Prefer a monorepo with apps for web and API, packages for domain contracts, orchestration, agent interfaces, governance, audit, UI components, and test fixtures.

Include:
- Formatting, linting, type checking, tests, environment validation, and pre-commit checks.
- Local container setup for required stores.
- Deterministic fake model and document-extraction providers.
- Seed scripts for three synthetic treaty scenarios.
- `.env.example`, setup guide, architecture guide, security notes, and limitations.
- CI workflow that runs lint, type checks, tests, dependency scanning, and build.

Do not place secrets or real insurer data in the repository.
