import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const contractsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = path.resolve(contractsRoot, "..");
const exposureSeedRoot = path.join(repositoryRoot, "exposure-reconstruction-data-seed");
const pricingSeedRoot = path.join(repositoryRoot, "technical-pricing-seed");
const sourceSchemaRoot = path.join(contractsRoot, "schemas", "v1.1.0");
const schemaRoot = path.join(contractsRoot, "schemas", "v1.2.0");
const exampleRoot = path.join(contractsRoot, "examples", "v1.2.0");
const pricingResultPath = path.join(
  repositoryRoot,
  "data",
  "runs",
  "pricing-result-TR-2027-RMV-001-v1.json",
);

const modules = {
  AgentConfig: "agent-config",
  PricingAssumptions: "pricing-assumptions",
  TechnicalPricingRequest: "technical-pricing-request",
  TechnicalPricingResult: "technical-pricing-result",
  TermsDraftingRequest: "terms-drafting-request",
  TestExpectations: "test-expectations",
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function schemaFor(value) {
  if (value === null) return { type: "null" };
  if (Array.isArray(value)) {
    return {
      type: "array",
      items: value.length ? mergeSchemas(value.map(schemaFor)) : {},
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
    if (
      types.length === 2 &&
      types.includes("integer") &&
      types.includes("number")
    ) {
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
            schemas.map((schema) => schema.properties?.[key]).filter(Boolean),
          ),
        ]),
      ),
      ...(required.length ? { required } : {}),
    };
  }
  if (type === "array") {
    const items = schemas.map((schema) => schema.items).filter(
      (item) => item && Object.keys(item).length > 0,
    );
    return {
      type: "array",
      items: items.length ? mergeSchemas(items) : {},
    };
  }
  return schemas[0];
}

function contractSchema(docType, documents) {
  const schema = mergeSchemas(documents.map(schemaFor));
  schema.$schema = "https://json-schema.org/draft/2020-12/schema";
  schema.$id = `https://atlas.example/contracts/schemas/v1.2.0/${modules[docType]}.schema.json`;
  schema.title = docType;
  schema.description = `Atlas ${docType} contract for deterministic technical pricing.`;
  schema.properties.docType = { const: docType };
  if (schema.properties.schemaVersion) {
    schema.properties.schemaVersion = { enum: ["1.0.0", "1.1.0", "1.2.0"] };
  }
  return schema;
}

async function jsonDocuments(directory) {
  const names = (await readdir(directory))
    .filter((name) => name.endsWith(".json"))
    .sort();
  return Promise.all(
    names.map(async (name) =>
      JSON.parse(await readFile(path.join(directory, name), "utf8")),
    ),
  );
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

async function loadPricingResult() {
  try {
    return await readJson(pricingResultPath);
  } catch {
    return readJson(path.join(exampleRoot, "technical-pricing-result.json"));
  }
}

function decidedPricingResult(result, decisionCount) {
  const decidedAt = result.provenance.timestamps.completedAt;
  const layers = result.layers.slice(0, decisionCount).map((layer, index) => ({
    decisionId: `pricing-decision-example-${index + 1}`,
    layer: layer.layer,
    action: "ACCEPT_RECOMMENDATION",
    agreedRateOnLine:
      layer.recommendation === "COUNTER_OFFER"
        ? layer.counterOfferRateOnLine
        : layer.proposedRateOnLine,
    reason: "Synthetic contract example.",
    decidedBy: "maya.chen@alpenkreuz.ch",
    decidedAt,
  }));
  const complete = layers.length === result.layers.length;
  const resultVersion = decisionCount + 1;
  const resultId = `${result.resultId}-decision-v${resultVersion}`;
  const decisionEvents = layers.map((decision, index) => ({
    eventId: `pricing-event-decision-example-${index + 1}`,
    eventType: "LayerDecisionRecorded",
    occurredAt: decidedAt,
    correlationId: result.correlationId,
    treatyId: result.treatyId,
    requestId: result.requestId,
    resultId,
    agentVersion: result.provenance.agentVersion,
    engineVersion: result.engineVersion,
    assumptionsVersion: result.assumptionsVersion,
    details: {
      layer: decision.layer,
      action: decision.action,
      agreedRateOnLine: decision.agreedRateOnLine,
      decidedBy: decision.decidedBy,
      reason: decision.reason,
    },
  }));
  const termsRequestId = `terms-drafting-${result.treatyId}-pricing-v${resultVersion}`;
  const termsEvent = {
    eventId: "pricing-event-terms-example",
    eventType: "TermsDraftingRequested",
    occurredAt: decidedAt,
    correlationId: result.correlationId,
    treatyId: result.treatyId,
    requestId: result.requestId,
    resultId,
    agentVersion: result.provenance.agentVersion,
    engineVersion: result.engineVersion,
    assumptionsVersion: result.assumptionsVersion,
    details: {
      termsDraftingRequestId: termsRequestId,
      nextAgent: "terms-drafting",
    },
  };
  return {
    ...result,
    id: resultId,
    resultId,
    resultVersion,
    supersedesResultId: result.resultId,
    underwriterDecision: {
      status: complete ? "COMPLETE" : "IN_PROGRESS",
      layers,
      completedAt: complete ? decidedAt : null,
    },
    ...(complete
      ? { termsDraftingRequestRef: `terms-drafting/${result.treatyId}/${termsRequestId}.json` }
      : {}),
    auditEvents: [
      ...result.auditEvents,
      ...decisionEvents,
      ...(complete ? [termsEvent] : []),
    ],
  };
}

function termsDraftingRequest(result) {
  const createdAt = result.provenance.timestamps.completedAt;
  const decisions = result.underwriterDecision.layers;
  const requestId = `terms-drafting-${result.treatyId}-pricing-v${result.resultVersion}`;
  return {
    id: requestId,
    docType: "TermsDraftingRequest",
    partitionKey: result.partitionKey,
    schemaVersion: "1.0.0",
    requestId,
    treatyId: result.treatyId,
    correlationId: result.correlationId,
    technicalPricingResultRef: result.resultId,
    createdAt,
    status: "PENDING_IMPLEMENTATION",
    layers: result.layers.map((layer) => {
      const decision = decisions.find((item) => item.layer === layer.layer);
      return {
        layer: layer.layer,
        action: decision.action,
        agreedRateOnLine: decision.agreedRateOnLine,
        technicalRateOnLine: layer.technicalRateOnLine,
        proposedRateOnLine: layer.proposedRateOnLine,
        deviationFromTechnical:
          decision.agreedRateOnLine / layer.technicalRateOnLine - 1,
        reason: decision.reason,
        decidedBy: decision.decidedBy,
        decidedAt: decision.decidedAt,
      };
    }),
    provenance: {
      agentName: "technical-pricing",
      agentVersion: result.provenance.agentVersion,
      engineVersion: result.engineVersion,
      assumptionsVersion: result.assumptionsVersion,
    },
  };
}

const initialPricingResult = await loadPricingResult();
const partialPricingResult = decidedPricingResult(initialPricingResult, 1);
const completedPricingResult = decidedPricingResult(
  initialPricingResult,
  initialPricingResult.layers.length,
);
const termsRequest = termsDraftingRequest(completedPricingResult);

await rm(schemaRoot, { recursive: true, force: true });
await rm(exampleRoot, { recursive: true, force: true });
await cp(sourceSchemaRoot, schemaRoot, { recursive: true });
await mkdir(exampleRoot, { recursive: true });

for (const name of await readdir(schemaRoot)) {
  if (!name.endsWith(".schema.json")) continue;
  const filePath = path.join(schemaRoot, name);
  const schema = JSON.parse(await readFile(filePath, "utf8"));
  schema.$id = schema.$id.replace("/v1.1.0/", "/v1.2.0/");
  await writeFile(filePath, `${JSON.stringify(schema, null, 2)}\n`, "utf8");
}

const documents = [
  ...(await jsonDocuments(exposureSeedRoot)),
  ...(await jsonDocuments(pricingSeedRoot)),
  initialPricingResult,
  partialPricingResult,
  completedPricingResult,
  termsRequest,
];
for (const [docType, moduleName] of Object.entries(modules)) {
  const matching = documents.filter((document) => document.docType === docType);
  if (!matching.length) throw new Error(`No fixture found for ${docType}`);
  await writeFile(
    path.join(schemaRoot, `${moduleName}.schema.json`),
    `${JSON.stringify(contractSchema(docType, matching), null, 2)}\n`,
    "utf8",
  );
  const pricingExample =
    docType === "TechnicalPricingResult"
      ? initialPricingResult
      : docType === "TermsDraftingRequest"
        ? termsRequest
        : matching.find((document) =>
      ["PricingAssumptions", "TechnicalPricingRequest"].includes(document.docType) ||
      document.id?.startsWith("config-technical") ||
      document.id?.startsWith("expected-pricing"),
    ) ?? matching[0];
  await writeFile(
    path.join(exampleRoot, `${moduleName}.json`),
    `${JSON.stringify(pricingExample, null, 2)}\n`,
    "utf8",
  );
}

console.log("Generated v1.2.0 technical-pricing seed schemas.");
