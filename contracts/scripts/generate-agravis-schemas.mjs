import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const version = "1.5.0";
const destination = path.join(root, "schemas", `v${version}`);
const clone = (value) => structuredClone(value);
const text = () => ({ type: "string", minLength: 1 });
const money = () => ({ type: "integer", minimum: 0 });
const count = () => ({ type: "integer", minimum: 0 });
const ratio = () => ({ type: "number", minimum: 0, maximum: 1 });
const strings = () => ({ type: "array", items: text() });
const object = (properties, required = Object.keys(properties)) => ({
  type: "object", additionalProperties: false, properties, required,
});
const array = (items) => ({ type: "array", items });
const changes = () => ({ ...strings(), minItems: 1 });
const schemaVersions = { enum: ["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", version] };
const schemas = new Map();
async function load(directory, name) {
  return JSON.parse(await readFile(path.join(root, "schemas", directory, `${name}.schema.json`), "utf8"));
}
async function extend(directory, name) {
  const schema = await load(directory, name);
  schema.properties.schemaVersion = clone(schemaVersions);
  schemas.set(name, schema);
  return schema;
}

for (const name of ["treaty-lineage", "bound-treaty-terms", "treaty-terms"]) {
  const schema = await extend("v1.1.0", name);
  schema.properties.cedent.properties.division = text();
}

const exposure = await extend("v1.1.0", "canonical-exposure");
exposure.properties.records.items.properties.lineOfBusinessLabel = text();
const region = { type: "string", pattern: "^[A-Z]{2}-[A-Z0-9-]+$" };
const site = object({
  siteId: text(), siteType: text(), regionCode: region, pdTiv: money(), biTiv: money(),
  floodZone: { type: "string", pattern: "^ZUERS [1-4]$" },
  geocodeQuality: { enum: ["street", "postcode_centroid"] },
  note: { anyOf: [text(), { type: "null" }] },
});
const keyAccount = object({
  accountId: { type: "string", pattern: "^KA-[A-Z0-9][A-Z0-9-]*$" },
  name: text(), description: text(), disclaimer: text(), tivTotal: money(),
  locationCount: count(),
  byRegion: array(object({ regionCode: region, tivTotal: money(), locationCount: count() })),
  priorPeriodTivTotal: money(), priorLocationCount: count(), ungeocodedLocations: count(),
  topSites: array(site), biTivAllSites: money(),
}, ["accountId", "name", "description", "disclaimer", "tivTotal", "locationCount", "byRegion"]);
exposure.properties.keyAccounts = array(keyAccount);
exposure.properties.totals.properties.biTivIncluded = money();
exposure.properties.dataQuality.properties.issues = array({
  anyOf: [
    text(),
    object({
      id: text(), severity: { enum: ["info", "warning", "error", "blocking"] },
      category: text(), message: text(), documentRefs: strings(),
    }),
  ],
});

const cat = await extend("v1.1.0", "cat-model-results");
Object.assign(cat.properties.runs.items.properties, {
  businessInterruptionModelled: { type: "boolean" },
  biTivExcluded: money(),
  stochasticCatalogueYears: { type: "integer", minimum: 1 },
  tivDropped: money(),
  droppedNote: text(),
});
cat.properties.runs.items.properties.locationsDropped = count();

const loss = await extend("v1.1.0", "loss-history");
const event = loss.properties.events.items;
event.required = event.required.filter((name) => name !== "grossIncurredNominal");
event.properties.grossIncurredNominal = {
  ...money(), description: "Reported nominal amount, when supplied. Omitted for indexed-only source records; never inferred from indexed amounts.",
};
event.properties.grossIncurredIndexed = money();
event.properties.keyAccountShareIndexed = {
  type: "object",
  propertyNames: { pattern: "^KA-[A-Z0-9][A-Z0-9-]*$" },
  additionalProperties: money(),
};

const terms = schemas.get("treaty-terms");
for (const name of ["programmeName", "interest", "territory", "perils", "expiringStructureNote"]) {
  terms.properties[name] = text();
}
Object.assign(terms.properties, {
  gnpiPriorActual: money(), minimumAndDepositPct: ratio(),
  claimsAgreementThreshold: money(), brokeragePct: ratio(),
});

const pricing = await extend("v1.2.0", "technical-pricing-request");
pricing.properties.blockingIssues = strings();
const adjustments = pricing.properties.adjustmentsFromExposureReconstruction.properties;
adjustments.vendorBTivGrossUp.properties.basis = text();
adjustments.vendorBBiGrossUp = object({
  apply: { type: "boolean" },
  modelledTiv: { type: "integer", minimum: 1 },
  biTivExcluded: money(),
});
adjustments.lossHistoryBackfills.items.properties.event = text();
pricing.properties.exposureSummary.properties.keyAccount = object({
  name: text(), tivTotal: money(), shareOfTiv: ratio(),
});

const assumptions = await extend("v1.2.0", "pricing-assumptions");
assumptions.properties.loadings.properties.minimumRateOnLine = ratio();
assumptions.properties.changeLog = changes();

const drafting = await extend("v1.3.0", "terms-drafting-request");
drafting.properties.draftCreatedAt = { type: "string", format: "date-time" };
const rules = await extend("v1.3.0", "drafting-rules");
rules.properties.changeLog = changes();

// Historical handoffs and full domain requests share docType, but not required fields.
for (const [name, oldVersion, documentName, handoffName] of [
  ["technical-pricing-request", "v1.1.0", "TechnicalPricingDocumentRequest", "TechnicalPricingHandoffRequest"],
  ["terms-drafting-request", "v1.2.0", "TermsDraftingDocumentRequest", "TermsDraftingHandoffRequest"],
]) {
  const document = schemas.get(name);
  const handoff = await load(oldVersion, name);
  if (name === "technical-pricing-request") {
    handoff.properties.context.properties.rateOnLineContext.items = object({
      layer: text(), proposedRateOnLine: ratio(), priorRateOnLine: ratio(), rateChangePct: { type: "number" },
    });
  }
  for (const variant of [document, handoff]) {
    for (const metadata of ["$schema", "$id", "title", "description"]) delete variant[metadata];
  }
  const properties = Object.fromEntries(
    ["id", "docType", "partitionKey", "schemaVersion"].map((key) => [key, clone(document.properties[key])]),
  );
  schemas.set(name, {
    title: name === "technical-pricing-request" ? "TechnicalPricingRequest" : "TermsDraftingRequest",
    type: "object", properties, required: Object.keys(properties), unevaluatedProperties: false,
    oneOf: [documentName, handoffName].map((definition) => ({ $ref: `#/$defs/${definition}` })),
    $defs: { [documentName]: document, [handoffName]: handoff },
  });
}

// Keep the normalized intake request and its registry entry unchanged.
const domainRequest = await extend("v1.1.0", "exposure-reconstruction-request");
domainRequest.$defs.ExposureReconstructionRequestPriorYear.properties.treatyId = { type: ["string", "null"] };
domainRequest.$defs.ExposureReconstructionRequestPriorYear.properties.exposureDatasetId = { type: ["string", "null"] };
schemas.delete("exposure-reconstruction-request");
schemas.set("exposure-reconstruction-document-request", domainRequest);

const reconstruction = await load("v1.1.0", "agent-config");
const technical = await load("v1.2.0", "agent-config");
const draftingAgent = await load("v1.3.0", "agent-config");
const shared = Object.fromEntries(
  ["id", "docType", "partitionKey", "schemaVersion", "agentName", "autonomyLevel"]
    .map((key) => [key, clone(reconstruction.properties[key])]),
);
shared.schemaVersion = clone(schemaVersions);
const variant = (schema, name, autonomy, required) => {
  const result = object(clone(schema.properties), required ?? schema.required);
  result.properties.agentName = { const: name };
  result.properties.autonomyLevel = { const: autonomy };
  result.properties.schemaVersion = clone(schemaVersions);
  return result;
};
const er = variant(reconstruction, "exposure-reconstruction", "L3");
er.properties.thresholds.properties.keyAccountDeltaPct = ratio();
er.properties.thresholds.properties.keyAccountShareOfTivMax = ratio();
er.properties.changeLog = changes();
const tp = variant(technical, "technical-pricing", "L2", [
  ...Object.keys(shared), "autonomyMeaning", "engine", "llm", "preconditions", "mustFlag", "neverDo",
]);
for (const key of ["thresholds", "levelsCompared", "baseline", "indexing", "allowedActions", "mustEscalate"]) {
  delete tp.properties[key];
}
tp.properties.engine.properties.changeLog = changes();
const td = variant(draftingAgent, "terms-drafting", "L3");
const governance = object({
  ...clone(shared),
  agentName: { const: "model-governance" }, autonomyLevel: { const: "L4" },
  autonomyMeaning: text(), mode: object({ stream: text(), scheduled: text() }),
  llm: object({
    use: { const: "governance_record_summary_only" }, deployment: text(), rules: strings(),
  }),
  portfolioMonitoring: array({
    oneOf: [
      object({
        metric: { enum: ["underwriter_override_rate", "agreed_below_technical_rate", "low_confidence_rate"] },
        alertAbove: ratio(),
      }),
      object({ metric: { const: "ict_incidents_per_week" }, alertAbove: count() }),
    ],
  }),
  neverDo: strings(),
});
schemas.set("agent-config", {
  title: "AgentConfig", type: "object", properties: shared,
  required: Object.keys(shared), unevaluatedProperties: false,
  oneOf: ["ExposureReconstructionAgentConfig", "TechnicalPricingAgentConfig", "TermsDraftingAgentConfig", "ModelGovernanceAgentConfig"]
    .map((name) => ({ $ref: `#/$defs/${name}` })),
  $defs: {
    ExposureReconstructionAgentConfig: er, TechnicalPricingAgentConfig: tp,
    TermsDraftingAgentConfig: td, ModelGovernanceAgentConfig: governance,
  },
});

const config = (docType, properties, required) => ({
  title: docType,
  ...object({
    id: text(), docType: { const: docType }, partitionKey: { const: "config" },
    schemaVersion: clone(schemaVersions), version: text(), ...properties,
  }, ["id", "docType", "partitionKey", "schemaVersion", "version", ...(required ?? Object.keys(properties))]),
});
const severity = { enum: ["RED", "AMBER", "INFO"] };
schemas.set("governance-policies", config("GovernancePolicies", {
  severityToStatus: object({ RED: { const: "HOLD" }, AMBER: { const: "ATTENTION" }, INFO: { const: "OK" } }),
  policies: {
    ...array(object({
      policyId: { type: "string", pattern: "^GOV-[0-9]{3}$" }, title: text(),
      severity, appliesTo: text(), regulatoryBasis: strings(),
      threshold: ratio(), escalatedSeverity: severity,
    }, ["policyId", "title", "severity", "appliesTo"])),
    minItems: 1,
  },
  holdRules: object({ RED: text(), AMBER: text(), INFO: text() }),
  statusRules: object({ GREEN: text(), AMBER: text(), RED: text() }),
}));

const date = () => ({ type: "string", format: "date" });
const approved = { approvedRef: text(), approvedFrom: date() };
schemas.set("approved-register", config("ApprovedRegister", {
  owner: text(), note: text(), allowedRegions: { ...strings(), minItems: 1, uniqueItems: true },
  llmDeployments: array(object({
    deployment: text(), model: text(), region: text(), ...approved, uses: strings(),
  })),
  knownUnapprovedDeployments: array(object({ deployment: text(), region: text(), note: text() })),
  promptVersions: array(object({ agent: text(), promptVersion: text(), approvedRef: text() })),
  agentVersions: array(object({
    agent: text(), version: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" },
    autonomyLevel: { enum: ["L1", "L2", "L3", "L4"] },
  })),
  rulesetsAndAssumptions: array(object({
    kind: { enum: ["ExposureRules", "PricingEngine", "PricingAssumptions", "ClauseLibrary", "DraftingRules"] },
    version: text(), approvedRef: text(), effectiveFrom: date(),
  })),
  catModels: array(object({
    vendor: text(), version: text(), ...approved, retiredFrom: date(),
  }, ["vendor", "version", "approvedRef", "approvedFrom"])),
  users: array(object({
    userId: text(), name: text(),
    roles: { ...array({ enum: ["Underwriter", "SeniorUnderwriter", "GroupLegal", "ModelRiskOfficer"] }), minItems: 1 },
  })),
  knownUnapprovedPromptVersions: array(object({ agent: text(), promptVersion: text(), note: text() })),
  changeLog: changes(),
}, ["owner", "note", "allowedRegions", "llmDeployments", "knownUnapprovedDeployments", "promptVersions", "agentVersions", "rulesetsAndAssumptions", "catModels", "users"]));

// Named nested objects keep generated Python boundaries as strict models, not dict[str, Any].
function nameObjects(schema) {
  const definitions = {};
  const pascal = (name) => name.replace(/(^|[^a-zA-Z0-9])([a-zA-Z0-9])/g, (_, _separator, letter) => letter.toUpperCase());
  function visit(value, name, rootNode = false) {
    if (!value || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map((entry, index) => visit(entry, `${name}Variant${index + 1}`));
    const result = { ...value };
    if (value.properties) result.properties = Object.fromEntries(
      Object.entries(value.properties).map(([key, child]) => [key, visit(child, `${name}${pascal(key)}`)]),
    );
    if (value.items) result.items = visit(value.items, `${name}Item`);
    for (const key of ["anyOf", "oneOf"]) {
      if (value[key]) result[key] = value[key].map((child, index) => visit(child, `${name}Variant${index + 1}`));
    }
    if (value.additionalProperties && typeof value.additionalProperties === "object") {
      result.additionalProperties = visit(value.additionalProperties, `${name}Value`);
    }
    if (!rootNode && value.type === "object" && value.properties) {
      definitions[name] = result;
      return { $ref: `#/$defs/${name}` };
    }
    return result;
  }
  const existing = schema.$defs ?? {};
  delete schema.$defs;
  const result = visit(schema, schema.title, true);
  for (const [name, definition] of Object.entries(existing)) {
    definitions[name] = visit(definition, name, true);
  }
  if (Object.keys(definitions).length) result.$defs = definitions;
  return result;
}

await mkdir(destination, { recursive: true });
const registry = JSON.parse(await readFile(path.join(root, "versions.json"), "utf8"));
registry.registryVersion = version;
for (const [name, original] of schemas) {
  const schema = nameObjects(original);
  schema.$schema = "https://json-schema.org/draft/2020-12/schema";
  schema.$id = `https://atlas.example/contracts/schemas/v${version}/${name}.schema.json`;
  schema.description = `Atlas ${schema.title} v${version}; additive AGRAVIS metadata and strict domain validation.`;
  await writeFile(path.join(destination, `${name}.schema.json`), `${JSON.stringify(schema, null, 2)}\n`);
  const previous = registry.contracts[name];
  registry.contracts[name] = {
    current: version, supported: [...new Set([...(previous?.supported ?? []), version])],
    schema: `schemas/v${version}/${name}.schema.json`,
  };
}
await writeFile(path.join(root, "versions.json"), `${JSON.stringify(registry, null, 2)}\n`);
