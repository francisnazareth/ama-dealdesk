# Atlas contracts

The versioned JSON Schemas under `schemas` are the source of truth for agent
and service boundaries. They use JSON Schema 2020-12, reject unknown object
fields, and keep facts, calculated values, confidence, and provenance explicit.
The `v1.1.0` package adds the Exposure Reconstruction data, result, escalation,
audit, and Technical Pricing handoff contracts while preserving `v1.0.0`.

`versions.json` maps every public contract to its current and supported
versions. `config/blocking-issues.v1.0.0.json` contains the versioned,
deterministic stop/escalation rules consumed by orchestration.

Run `npm run contracts:generate:reconstruction` after changing reconstruction
fixtures or schemas, or `npm run contracts:generate` after changing another
schema. Generated TypeScript and Pydantic models are checked in for consumers
that do not run the generator. CI runs `npm run contracts:check` and
`npm run test:contracts`.

Breaking changes require a new schema directory and contract version. Do not
silently change the meaning of an existing version.
