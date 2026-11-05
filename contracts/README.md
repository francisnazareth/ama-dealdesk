# Atlas contracts

The JSON Schemas in `schemas/v1.0.0` are the source of truth for agent and
service boundaries. They use JSON Schema 2020-12, reject unknown object fields,
and keep facts, calculated values, confidence, and provenance explicit.

`versions.json` maps every public contract to its current and supported
versions. `config/blocking-issues.v1.0.0.json` contains the versioned,
deterministic stop/escalation rules consumed by orchestration.

Run `npm run contracts:generate` after changing a schema. Generated TypeScript
and Pydantic models are checked in for consumers that do not run the generator.
CI should run `npm run contracts:check` and `npm run test:contracts`.

Breaking changes require a new schema directory and contract version. Do not
silently change the meaning of an existing version.
