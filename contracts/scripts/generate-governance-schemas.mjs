import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const contractsRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const repositoryRoot = path.resolve(contractsRoot, "..");
const schemaRoot = path.join(contractsRoot, "schemas", "v1.4.0");
const exampleRoot = path.join(contractsRoot, "examples", "v1.4.0");
const versionsPath = path.join(contractsRoot, "versions.json");

const auditEventSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://atlas.example/contracts/schemas/v1.4.0/audit-event.schema.json",
  title: "AuditEvent",
  description: "Canonical append-only Atlas audit event consumed by Model Governance.",
  type: "object",
  additionalProperties: false,
  required: [
    "eventId",
    "seq",
    "timestamp",
    "treatyId",
    "correlationId",
    "type",
    "actor",
    "agent",
    "payload",
  ],
  properties: {
    eventId: { type: "string", minLength: 1 },
    seq: { type: "integer", minimum: 0 },
    timestamp: { type: "string", format: "date-time" },
    treatyId: { type: "string", minLength: 1 },
    correlationId: { type: "string", minLength: 1 },
    type: { type: "string", minLength: 1 },
    actor: {
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["type", "agent", "version", "autonomyLevel"],
          properties: {
            type: { const: "agent" },
            agent: { type: "string" },
            version: { type: "string" },
            autonomyLevel: { enum: ["L2", "L3", "L4"] },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["type", "userId"],
          properties: {
            type: { const: "user" },
            userId: { type: "string" },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["type", "name"],
          properties: {
            type: { const: "system" },
            name: { type: "string" },
          },
        },
      ],
    },
    agent: { type: ["string", "null"] },
    payload: { type: "object", additionalProperties: true },
    llm: {
      type: "object",
      additionalProperties: false,
      required: ["deployment", "region", "promptVersion"],
      properties: {
        deployment: { type: "string" },
        region: { type: "string" },
        promptVersion: { type: "string" },
      },
    },
    versions: {
      type: "object",
      additionalProperties: { type: "string" },
    },
    catModels: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["vendor", "version"],
        properties: {
          vendor: { type: "string" },
          version: { type: "string" },
        },
      },
    },
    inputs: { $ref: "#/$defs/references" },
    outputs: { $ref: "#/$defs/references" },
  },
  $defs: {
    references: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["ref", "hash"],
        properties: {
          ref: { type: "string" },
          hash: { type: "string", pattern: "^sha256:" },
        },
      },
    },
  },
};

async function main() {
  await Promise.all([
    rm(schemaRoot, { recursive: true, force: true }),
    rm(exampleRoot, { recursive: true, force: true }),
  ]);
  await Promise.all([
    mkdir(schemaRoot, { recursive: true }),
    mkdir(exampleRoot, { recursive: true }),
  ]);
  const firstEvent = JSON.parse(
    (await readFile(
      path.join(repositoryRoot, "model-governance-seed", "87_event_stream.jsonl"),
      "utf8",
    )).split(/\r?\n/)[0],
  );
  await Promise.all([
    writeFile(
      path.join(schemaRoot, "audit-event.schema.json"),
      `${JSON.stringify(auditEventSchema, null, 2)}\n`,
    ),
    writeFile(
      path.join(exampleRoot, "audit-event.json"),
      `${JSON.stringify(firstEvent, null, 2)}\n`,
    ),
  ]);

  const registry = JSON.parse(await readFile(versionsPath, "utf8"));
  registry.registryVersion = "1.4.0";
  registry.contracts["audit-event"] = {
    current: "1.0.0",
    supported: ["1.0.0"],
    schema: "schemas/v1.4.0/audit-event.schema.json",
  };
  await writeFile(versionsPath, `${JSON.stringify(registry, null, 2)}\n`);
}

await main();
