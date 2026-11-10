import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const contractsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = path.resolve(contractsRoot, "..");
const seedRoot = path.join(repositoryRoot, "exposure-reconstruction-data-seed");
const schemaRoot = path.join(contractsRoot, "schemas", "v1.1.0");
const exampleRoot = path.join(contractsRoot, "examples", "v1.1.0");

const titles = {
  AgentConfig: "AgentConfig",
  BoundTreatyTerms: "BoundTreatyTerms",
  CanonicalExposureDataset: "CanonicalExposureDataset",
  CatModelResults: "CatModelResults",
  ExposureReconstructionRequest: "ExposureReconstructionRequest",
  LossHistory: "LossHistory",
  TestExpectations: "TestExpectations",
  TreatyLineage: "TreatyLineage",
  TreatyTerms: "TreatyTerms",
};

const modules = {
  AgentConfig: "agent-config",
  BoundTreatyTerms: "bound-treaty-terms",
  CanonicalExposureDataset: "canonical-exposure",
  CatModelResults: "cat-model-results",
  ExposureReconstructionRequest: "exposure-reconstruction-request",
  LossHistory: "loss-history",
  TestExpectations: "test-expectations",
  TreatyLineage: "treaty-lineage",
  TreatyTerms: "treaty-terms",
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function schemaFor(value) {
  if (value === null) return { type: "null" };
  if (Array.isArray(value)) {
    const itemSchemas = value.map(schemaFor);
    return {
      type: "array",
      items: itemSchemas.length ? mergeSchemas(itemSchemas) : {},
    };
  }
  if (typeof value === "object") {
    return {
      type: "object",
      additionalProperties: false,
      properties: Object.fromEntries(
        Object.entries(value).map(([key, child]) => [key, schemaFor(child)]),
      ),
      required: Object.keys(value),
    };
  }
  if (typeof value === "number") {
    return { type: Number.isInteger(value) ? "integer" : "number" };
  }
  return { type: typeof value };
}

function mergeSchemas(inputSchemas) {
  const schemas = inputSchemas.map(clone);
  const types = [...new Set(schemas.map((schema) => schema.type))];
  if (types.length > 1) {
    const numeric = new Set(types);
    if (numeric.size === 2 && numeric.has("integer") && numeric.has("number")) {
      return { type: "number" };
    }
    return { anyOf: schemas };
  }
  const type = types[0];
  if (type === "object") {
    const keys = [...new Set(schemas.flatMap((schema) => Object.keys(schema.properties ?? {})))];
    const required = keys.filter((key) =>
      schemas.every((schema) => schema.required?.includes(key)),
    );
    return {
      type: "object",
      additionalProperties: false,
      properties: Object.fromEntries(
        keys.map((key) => [
          key,
          mergeSchemas(
            schemas
              .map((schema) => schema.properties?.[key])
              .filter(Boolean),
          ),
        ]),
      ),
      ...(required.length ? { required } : {}),
    };
  }
  if (type === "array") {
    const itemSchemas = schemas.map((schema) => schema.items).filter(Boolean);
    return {
      type: "array",
      items: itemSchemas.length ? mergeSchemas(itemSchemas) : {},
    };
  }
  return schemas[0];
}

function contractSchema(docType, documents) {
  const schema = mergeSchemas(documents.map(schemaFor));
  schema.$schema = "https://json-schema.org/draft/2020-12/schema";
  schema.$id = `https://atlas.example/contracts/schemas/v1.1.0/${modules[docType]}.schema.json`;
  schema.title = titles[docType];
  schema.description = `Atlas ${docType} document contract.`;
  schema.properties.docType = { const: docType };
  if (schema.properties.schemaVersion) {
    schema.properties.schemaVersion = { enum: ["1.0.0", "1.1.0"] };
  }
  return schema;
}

function outputContracts() {
  const finding = {
    type: "object",
    additionalProperties: false,
    required: ["findingId", "rule", "category", "level", "severity", "title", "escalate", "status"],
    properties: {
      findingId: { type: "string", minLength: 1 },
      rule: { enum: ["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8", "R9"] },
      category: { type: "string", minLength: 1 },
      level: { type: "string", minLength: 1 },
      dimension: { type: ["string", "null"] },
      severity: { enum: ["critical", "warning", "info"] },
      title: { type: "string", minLength: 1 },
      detail: { type: ["string", "null"] },
      baseline: { anyOf: [{ type: "number" }, { type: "string" }, { type: "null" }] },
      current: { anyOf: [{ type: "number" }, { type: "string" }, { type: "null" }] },
      brokerStated: { type: ["number", "null"] },
      bound: { type: ["number", "null"] },
      deltaPct: { type: ["number", "null"] },
      thresholdPct: { type: ["number", "null"] },
      currency: { type: ["string", "null"] },
      escalate: { type: "boolean" },
      status: { enum: ["OPEN", "ACCEPTED", "QUERY_BROKER", "OVERRIDDEN", "INFORMATIONAL"] },
      sourceRefs: { type: "array", items: { type: "string" }, default: [] },
    },
  };
  const action = {
    type: "object",
    additionalProperties: false,
    required: ["actionId", "rule", "actionType", "description"],
    properties: {
      actionId: { type: "string", minLength: 1 },
      rule: { type: "string", pattern: "^R[1-9]$" },
      actionType: { enum: ["RESTATED", "IMPUTED", "RECONCILED", "COMPUTED"] },
      description: { type: "string", minLength: 1 },
      sourceRef: { type: ["string", "null"] },
      outputRef: { type: ["string", "null"] },
    },
  };
  const auditEvent = {
    type: "object",
    additionalProperties: false,
    required: ["eventId", "eventType", "occurredAt", "treatyId", "requestId", "agent"],
    properties: {
      eventId: { type: "string", minLength: 1 },
      eventType: {
        enum: [
          "er_request_received",
          "prior_resolved",
          "rule_evaluated",
          "action_taken",
          "escalation_created",
          "escalation_resolved",
          "result_saved",
          "pricing_handoff_published",
        ],
      },
      occurredAt: { type: "string", format: "date-time" },
      treatyId: { type: "string", minLength: 1 },
      requestId: { type: "string", minLength: 1 },
      findingId: { type: ["string", "null"] },
      agent: {
        type: "object",
        additionalProperties: false,
        required: ["name", "version"],
        properties: {
          name: { type: "string", minLength: 1 },
          version: { type: "string", minLength: 1 },
        },
      },
      details: { type: "object", additionalProperties: true },
    },
  };
  const result = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://atlas.example/contracts/schemas/v1.1.0/exposure-reconstruction-result.schema.json",
    title: "ExposureReconstructionResult",
    description: "Immutable result emitted by the Exposure Reconstruction Agent.",
    type: "object",
    additionalProperties: false,
    required: [
      "id", "docType", "partitionKey", "schemaVersion", "resultId", "resultVersion",
      "requestId", "treatyId", "underwritingYear", "status", "createdAt",
      "inputRefs", "summary", "findings", "actions", "auditEvents",
    ],
    properties: {
      id: { type: "string", minLength: 1 },
      docType: { const: "ExposureReconstructionResult" },
      partitionKey: { type: "string", minLength: 1 },
      schemaVersion: { const: "1.0.0" },
      resultId: { type: "string", minLength: 1 },
      resultVersion: { type: "integer", minimum: 1 },
      requestId: { type: "string", minLength: 1 },
      treatyId: { type: "string", minLength: 1 },
      underwritingYear: { type: "integer", minimum: 2000 },
      submissionId: { type: ["string", "null"] },
      intakeResultId: { type: ["string", "null"] },
      intakeResultVersion: { type: ["integer", "null"] },
      supersedesResultId: { type: ["string", "null"] },
      status: {
        enum: [
          "AWAITING_UNDERWRITER_REVIEW",
          "COMPLETED_NO_ESCALATIONS",
          "BLOCKED_MISSING_PRIOR_DATA",
          "BLOCKED",
          "READY_FOR_PRICING",
        ],
      },
      blockedReason: { type: ["string", "null"] },
      createdAt: { type: "string", format: "date-time" },
      completedAt: { type: ["string", "null"], format: "date-time" },
      inputRefs: {
        type: "object",
        additionalProperties: { type: "string" },
      },
      summary: {
        type: "object",
        additionalProperties: false,
        required: ["currentTiv", "priorBoundTiv", "deltaPct", "findingCount", "escalationCount", "openEscalationCount"],
        properties: {
          currency: { type: "string" },
          currentTiv: { type: "number" },
          priorBoundTiv: { type: "number" },
          brokerStatedPriorTiv: { type: ["number", "null"] },
          deltaPct: { type: "number" },
          findingCount: { type: "integer", minimum: 0 },
          escalationCount: { type: "integer", minimum: 0 },
          openEscalationCount: { type: "integer", minimum: 0 },
        },
      },
      findings: { type: "array", items: finding },
      actions: { type: "array", items: action },
      auditEvents: { type: "array", items: auditEvent },
      pricingHandoffRef: { type: ["string", "null"] },
    },
  };
  const resolution = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://atlas.example/contracts/schemas/v1.1.0/escalation-resolution.schema.json",
    title: "EscalationResolution",
    type: "object",
    additionalProperties: false,
    required: ["resolutionId", "resultId", "findingId", "action", "comment", "resolvedBy", "resolvedAt"],
    properties: {
      resolutionId: { type: "string", minLength: 1 },
      resultId: { type: "string", minLength: 1 },
      findingId: { type: "string", minLength: 1 },
      action: { enum: ["ACCEPTED", "QUERY_BROKER", "OVERRIDDEN"] },
      comment: { type: "string", minLength: 1 },
      resolvedBy: { type: "string", minLength: 1 },
      resolvedAt: { type: "string", format: "date-time" },
    },
  };
  const pricing = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://atlas.example/contracts/schemas/v1.1.0/technical-pricing-request.schema.json",
    title: "TechnicalPricingRequest",
    type: "object",
    additionalProperties: false,
    required: [
      "id", "docType", "partitionKey", "schemaVersion", "requestId", "treatyId",
      "exposureReconstructionResultRef", "createdAt", "status", "context",
    ],
    properties: {
      id: { type: "string", minLength: 1 },
      docType: { const: "TechnicalPricingRequest" },
      partitionKey: { type: "string", minLength: 1 },
      schemaVersion: { const: "1.0.0" },
      requestId: { type: "string", minLength: 1 },
      treatyId: { type: "string", minLength: 1 },
      exposureReconstructionResultRef: { type: "string", minLength: 1 },
      createdAt: { type: "string", format: "date-time" },
      status: { const: "PENDING_IMPLEMENTATION" },
      context: {
        type: "object",
        additionalProperties: false,
        required: ["currentTiv", "priorBoundTiv", "exposureDeltaPct", "layerChanges", "rateOnLineContext"],
        properties: {
          currentTiv: { type: "number" },
          priorBoundTiv: { type: "number" },
          exposureDeltaPct: { type: "number" },
          layerChanges: { type: "array", items: { type: "string" } },
          rateOnLineContext: { type: "array", items: { type: "object", additionalProperties: true } },
        },
      },
    },
  };
  return {
    "exposure-reconstruction-result": result,
    "escalation-resolution": resolution,
    "reconstruction-audit-event": {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      $id: "https://atlas.example/contracts/schemas/v1.1.0/reconstruction-audit-event.schema.json",
      title: "ReconstructionAuditEvent",
      ...auditEvent,
    },
    "technical-pricing-request": pricing,
  };
}

function outputExamples() {
  const now = "2027-01-02T10:00:00Z";
  const agent = { name: "Exposure Reconstruction Agent", version: "1.0.0" };
  return {
    "exposure-reconstruction-result": {
      id: "result-1",
      docType: "ExposureReconstructionResult",
      partitionKey: "TR-2027-001",
      schemaVersion: "1.0.0",
      resultId: "result-1",
      resultVersion: 1,
      requestId: "request-1",
      treatyId: "TR-2027-001",
      underwritingYear: 2027,
      submissionId: "submission-1",
      intakeResultId: "intake-1",
      intakeResultVersion: 1,
      supersedesResultId: null,
      status: "AWAITING_UNDERWRITER_REVIEW",
      blockedReason: null,
      createdAt: now,
      completedAt: now,
      inputRefs: { exposure: "exposure-1" },
      summary: {
        currency: "EUR",
        currentTiv: 110,
        priorBoundTiv: 100,
        brokerStatedPriorTiv: 101,
        deltaPct: 0.1,
        findingCount: 1,
        escalationCount: 1,
        openEscalationCount: 1,
      },
      findings: [{
        findingId: "finding-1",
        rule: "R2",
        category: "exposure_delta",
        level: "programme",
        dimension: "programme",
        severity: "warning",
        title: "Exposure increased",
        detail: "Current exposure is above the configured threshold.",
        baseline: 100,
        current: 110,
        brokerStated: null,
        bound: null,
        deltaPct: 0.1,
        thresholdPct: 0.1,
        currency: "EUR",
        escalate: true,
        status: "OPEN",
        sourceRefs: ["exposure-1"],
      }],
      actions: [],
      auditEvents: [{
        eventId: "event-1",
        eventType: "result_saved",
        occurredAt: now,
        treatyId: "TR-2027-001",
        requestId: "request-1",
        findingId: null,
        agent,
        details: {},
      }],
      pricingHandoffRef: null,
    },
    "escalation-resolution": {
      resolutionId: "resolution-1",
      resultId: "result-1",
      findingId: "finding-1",
      action: "ACCEPTED",
      comment: "Reviewed against the broker schedule.",
      resolvedBy: "underwriter@alpenkreuz.ch",
      resolvedAt: now,
    },
    "reconstruction-audit-event": {
      eventId: "event-1",
      eventType: "er_request_received",
      occurredAt: now,
      treatyId: "TR-2027-001",
      requestId: "request-1",
      findingId: null,
      agent,
      details: {},
    },
    "technical-pricing-request": {
      id: "pricing-request-1",
      docType: "TechnicalPricingRequest",
      partitionKey: "TR-2027-001",
      schemaVersion: "1.0.0",
      requestId: "pricing-request-1",
      treatyId: "TR-2027-001",
      exposureReconstructionResultRef: "result-1",
      createdAt: now,
      status: "PENDING_IMPLEMENTATION",
      context: {
        currentTiv: 110,
        priorBoundTiv: 100,
        exposureDeltaPct: 0.1,
        layerChanges: [],
        rateOnLineContext: [],
      },
    },
  };
}

await mkdir(schemaRoot, { recursive: true });
await mkdir(exampleRoot, { recursive: true });

const fileNames = (await readdir(seedRoot)).filter((name) => name.endsWith(".json")).sort();
const documents = await Promise.all(
  fileNames.map(async (name) => JSON.parse(await readFile(path.join(seedRoot, name), "utf8"))),
);
const byDocType = new Map();
for (const document of documents) {
  const values = byDocType.get(document.docType) ?? [];
  values.push(document);
  byDocType.set(document.docType, values);
}

for (const [docType, values] of byDocType) {
  const moduleName = modules[docType];
  if (!moduleName) throw new Error(`No module mapping for docType ${docType}`);
  await writeFile(
    path.join(schemaRoot, `${moduleName}.schema.json`),
    `${JSON.stringify(contractSchema(docType, values), null, 2)}\n`,
    "utf8",
  );
  await writeFile(
    path.join(exampleRoot, `${moduleName}.json`),
    `${JSON.stringify(values[0], null, 2)}\n`,
    "utf8",
  );
}

for (const [name, schema] of Object.entries(outputContracts())) {
  await writeFile(
    path.join(schemaRoot, `${name}.schema.json`),
    `${JSON.stringify(schema, null, 2)}\n`,
    "utf8",
  );
}
for (const [name, example] of Object.entries(outputExamples())) {
  await writeFile(
    path.join(exampleRoot, `${name}.json`),
    `${JSON.stringify(example, null, 2)}\n`,
    "utf8",
  );
}

console.log(`Generated ${byDocType.size + 4} reconstruction schemas and examples.`);
