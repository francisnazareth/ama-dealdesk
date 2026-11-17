import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { CosmosClient } from "@azure/cosmos";
import { AzureCliCredential, DefaultAzureCredential } from "@azure/identity";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

export const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const MAX_ITEM_BYTES = 2 * 1024 * 1024 - 1024;
export const MAX_VALIDATION_ERRORS = 50;
export const RETIRED_WESERSTEIN_SEED = "SUB-20261110-7C3D90E2";
export const SCENARIO_SOURCES = Object.freeze({
  "property-rmv": Object.freeze([
    "exposure-reconstruction-data-seed",
    "technical-pricing-seed",
    "terms-drafting-seed",
    "model-governance-seed",
  ]),
  "agri-agravis": Object.freeze([
    join("sample-documents", "agravis", "agravis-seed-data"),
  ]),
  "agri-nordmarsch": Object.freeze([
    join("sample-documents", "nordmarsch-inputs", "nordmarsch-seed-data"),
  ]),
});
const OUTPUT_TYPES = new Set([
  "TestExpectations", "ExposureReconstructionResult", "TechnicalPricingResult",
  "TermsDraft", "GovernanceResult", "ModelGovernanceResult", "AuditEvent",
  "ReconstructionAuditEvent", "OrchestrationEvent", "AgentMessageEnvelope",
  "EscalationResolution", "GovernanceRecord", "PortfolioAlert", "DoraIncident",
]);
const SYSTEM_FIELDS = new Set(["_rid", "_self", "_etag", "_attachments", "_ts"]);
let validatorsPromise;
let definitionsPromise;
let singletonClient;
let singletonConfiguration;

async function loadContractDefinitions() {
  const contractsRoot = join(REPOSITORY_ROOT, "contracts");
  const schemaRoot = join(contractsRoot, "schemas");
  const registryBytes = await readFile(join(contractsRoot, "versions.json"));
  const registry = JSON.parse(registryBytes.toString("utf8"));
  const schemaFiles = new Set(
    Object.values(registry.contracts).map((entry) => join(contractsRoot, entry.schema)),
  );
  const versions = (await readdir(schemaRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && /^v\d+\.\d+\.\d+$/.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  for (const version of versions) {
    for (const name of (await readdir(join(schemaRoot, version))).sort()) {
      if (!name.endsWith(".schema.json")) continue;
      schemaFiles.add(join(schemaRoot, version, name));
    }
  }
  const schemas = [];
  const digest = createHash("sha256").update(registryBytes);
  for (const path of [...schemaFiles].sort((a, b) => a.localeCompare(b, "en", { numeric: true }))) {
    const bytes = await readFile(path);
    digest.update(relative(contractsRoot, path).replaceAll("\\", "/")).update("\0").update(bytes).update("\0");
    schemas.push({ path, schema: JSON.parse(bytes.toString("utf8")) });
  }
  return { registry, schemas, contractSetSha256: digest.digest("hex") };
}

async function contractDefinitions() {
  definitionsPromise ??= loadContractDefinitions();
  return definitionsPromise;
}

async function contractValidators() {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  const latest = new Map();
  const { registry, schemas } = await contractDefinitions();
  for (const { schema } of schemas) {
    ajv.addSchema(schema);
    const docType = schema.properties?.docType?.const;
    if (docType) latest.set(docType, schema.$id);
  }
  for (const entry of Object.values(registry.contracts)) {
    const path = join(REPOSITORY_ROOT, "contracts", entry.schema);
    const schema = schemas.find((item) => item.path === path)?.schema;
    if (!schema) throw new Error(`Missing registered canonical schema: ${entry.schema}`);
    const docType = schema.properties?.docType?.const;
    if (docType) latest.set(docType, schema.$id);
  }
  return new Map([...latest].map(([docType, id]) => [docType, ajv.getSchema(id)]));
}

export async function assessCompatibility(document) {
  validatorsPromise ??= contractValidators();
  const validator = (await validatorsPromise).get(document.docType);
  if (!validator) {
    return {
      status: "unregistered",
      errors: [{
        instancePath: "/docType",
        message: `No registered contract for docType ${document.docType}`,
      }],
    };
  }
  if (validator(document)) return { status: "compatible", errors: [] };
  return {
    status: "incompatible",
    errors: structuredClone((validator.errors ?? []).slice(0, MAX_VALIDATION_ERRORS)),
  };
}

function requireString(value, name) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${name} must be a non-empty string`);
  }
}

function requireScenario(scenarioId) {
  if (!Object.hasOwn(SCENARIO_SOURCES, scenarioId)) {
    throw new Error(`Unknown scenario: ${scenarioId}`);
  }
}

function validateSource(document) {
  if (!document || typeof document !== "object" || Array.isArray(document)) {
    throw new Error("Source must be a JSON object");
  }
  for (const field of ["id", "docType", "partitionKey"]) {
    requireString(document[field], `Source ${field}`);
  }
  if (/[/\\?#\u0000-\u001f]/.test(document.id) ||
      Buffer.byteLength(document.id, "utf8") > 1023) {
    throw new Error(`Invalid Cosmos source id: ${document.id}`);
  }
  if (Buffer.byteLength(document.partitionKey, "utf8") > 2048) {
    throw new Error("Source partitionKey exceeds 2048 bytes");
  }
}

function freezeDeep(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freezeDeep(child);
    Object.freeze(value);
  }
  return value;
}

export async function createReferenceEnvelope({ scenarioId, fileName, bytes }) {
  requireScenario(scenarioId);
  requireString(fileName, "Source fileName");
  const document = parseSource(bytes, fileName);
  validateSource(document);
  const envelope = {
    id: document.id,
    partitionKey: scenarioId,
    docType: "TreatyReferenceData",
    schemaVersion: "1.0.0",
    source: { fileName, sha256: createHash("sha256").update(bytes).digest("hex") },
    document,
    validation: await assessCompatibility(document),
  };
  validateEnvelope(envelope);
  return freezeDeep(envelope);
}

function parseSource(bytes, fileName) {
  if (!Buffer.isBuffer(bytes)) throw new Error("Source bytes must be a Buffer");
  if (bytes.length > MAX_ITEM_BYTES) throw new Error(`Source too large: ${fileName}`);
  let document;
  try {
    document = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    if (!(error instanceof SyntaxError) && !(error instanceof TypeError)) throw error;
    throw new Error(`Invalid source JSON: ${fileName}`, { cause: error });
  }
  return document;
}

function validateEnvelope(envelope) {
  requireScenario(envelope.partitionKey);
  validateSource(envelope.document);
  if (envelope.id !== envelope.document.id ||
      envelope.docType !== "TreatyReferenceData" || envelope.schemaVersion !== "1.0.0") {
    throw new Error("Invalid reference envelope identity or schemaVersion");
  }
  requireString(envelope.source?.fileName, "Source fileName");
  if (!/^[a-f0-9]{64}$/.test(envelope.source?.sha256 ?? "")) {
    throw new Error("Invalid source sha256");
  }
  if (!["compatible", "incompatible", "unregistered"].includes(envelope.validation?.status) ||
      !Array.isArray(envelope.validation.errors) ||
      envelope.validation.errors.length > MAX_VALIDATION_ERRORS ||
      (envelope.validation.status === "compatible") !== (envelope.validation.errors.length === 0)) {
    throw new Error("Invalid compatibility report");
  }
  if (Buffer.byteLength(JSON.stringify(envelope), "utf8") > MAX_ITEM_BYTES) {
    throw new Error(`Reference item too large: ${envelope.id}`);
  }
}

export function preflightEnvelopes(envelopes) {
  const unique = new Map();
  let duplicates = 0;
  for (const envelope of envelopes) {
    validateEnvelope(envelope);
    const key = JSON.stringify([envelope.partitionKey, envelope.id]);
    const prior = unique.get(key);
    if (prior) {
      if (prior.source.sha256 !== envelope.source.sha256 ||
          !isDeepStrictEqual(prior.document, envelope.document)) {
        throw new Error(`Conflicting source id: ${envelope.partitionKey}/${envelope.id}`);
      }
      duplicates++;
    } else {
      unique.set(key, envelope);
    }
  }
  return { envelopes: [...unique.values()], duplicates };
}

export async function collectReferenceData({
  root = REPOSITORY_ROOT,
  scenarios = Object.keys(SCENARIO_SOURCES),
  fileSystem = { readdir, readFile },
} = {}) {
  const candidates = [];
  const sources = {};
  for (const scenarioId of [...new Set(scenarios)]) {
    requireScenario(scenarioId);
    sources[scenarioId] = {};
    for (const directory of SCENARIO_SOURCES[scenarioId]) {
      let included = 0;
      for (const entry of (await fileSystem.readdir(join(root, directory), { withFileTypes: true }))
        .sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isFile() || !/^(?:[0-7]\d|8[0-8])_.+\.json$/i.test(entry.name) ||
            /(?:expected|golden|output)/i.test(entry.name)) continue;
        const path = join(root, directory, entry.name);
        const bytes = await fileSystem.readFile(path);
        if (OUTPUT_TYPES.has(parseSource(bytes, entry.name)?.docType)) continue;
        const envelope = await createReferenceEnvelope({
          scenarioId,
          fileName: relative(root, path).replaceAll("\\", "/"),
          bytes,
        });
        candidates.push(envelope);
        included++;
      }
      sources[scenarioId][directory] = included;
    }
  }
  const result = preflightEnvelopes(candidates);
  const collection = { ...result, sources };
  return { ...collection, report: summarizeReferenceData(collection) };
}

function withoutSystemFields(resource) {
  return Object.fromEntries(Object.entries(resource).filter(([key]) => !SYSTEM_FIELDS.has(key)));
}

function assertExact(existing, expected) {
  if (!existing || !isDeepStrictEqual(withoutSystemFields(existing), expected)) {
    throw new Error(`Immutable reference conflict: ${expected.partitionKey}/${expected.id}`);
  }
}

export async function createReferenceValidation(envelope) {
  validateEnvelope(envelope);
  const validation = await assessCompatibility(envelope.document);
  if (validation.status !== "compatible") {
    throw new Error(`Canonical validation failed for ${envelope.partitionKey}/${envelope.id}: ${JSON.stringify(validation.errors)}`);
  }
  const { registry, contractSetSha256 } = await contractDefinitions();
  return freezeDeep({
    id: `validation-${envelope.source.sha256}-${contractSetSha256}`,
    partitionKey: envelope.partitionKey,
    docType: "TreatyReferenceValidation",
    schemaVersion: "1.0.0",
    sourceRef: { id: envelope.id, sha256: envelope.source.sha256 },
    contractRegistryVersion: registry.registryVersion,
    contractSetSha256,
    validation,
  });
}

function assertSourceUnchanged(existing, expected) {
  if (!existing) throw new Error(`Missing original source: ${expected.partitionKey}/${expected.id}`);
  const original = withoutSystemFields(existing);
  const candidate = { ...expected };
  delete original.validation;
  delete candidate.validation;
  if (!isDeepStrictEqual(original, candidate)) {
    throw new Error(`Immutable source conflict: ${expected.partitionKey}/${expected.id}`);
  }
}

export function referenceDocumentSha256(document) {
  const canonical = value => Array.isArray(value) ? value.map(canonical) :
    value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort()
      .map(key => [key, canonical(value[key])])) : value;
  return createHash("sha256").update(JSON.stringify(canonical(document))).digest("hex");
}

function prepareSeedMigration(existing, expected, migration, clientId) {
  const matches = migration?.records?.filter(record =>
    record.scenarioId === expected.partitionKey && record.id === expected.id &&
    record.fileName === expected.source.fileName &&
    record.fromSourceSha256 === existing.source?.sha256 &&
    record.fromDocumentSha256 === referenceDocumentSha256(existing.document) &&
    record.toSourceSha256 === expected.source.sha256);
  if (matches?.length !== 1) assertExact(existing, expected);
  assertExact({
    ...withoutSystemFields(existing),
    source: expected.source, document: expected.document, validation: expected.validation,
  }, expected);
  if (!isDeepStrictEqual(existing.source, {
    fileName: expected.source.fileName, sha256: matches[0].fromSourceSha256,
  })) throw new Error(`Immutable source conflict: ${expected.partitionKey}/${expected.id}`);
  requireString(migration.id, "Seed migration id");
  requireString(migration.version, "Seed migration version");
  requireString(clientId, "Seed migration identity client id");
  if (!existing._etag) throw new Error(`Missing concurrency token for ${expected.id}`);
  const audit = {
    id: `seed-migration-${migration.id}-${existing.source.sha256}`,
    partitionKey: expected.partitionKey,
    docType: "TreatyReferenceMigration",
    schemaVersion: "1.0.0",
    migrationId: migration.id,
    migrationVersion: migration.version,
    migratedAt: new Date().toISOString(),
    performedBy: { clientId },
    target: { id: expected.id, sourceSha256: expected.source.sha256 },
    previous: withoutSystemFields(existing),
  };
  if (Buffer.byteLength(JSON.stringify(audit), "utf8") > MAX_ITEM_BYTES) {
    throw new Error(`Seed migration audit too large: ${expected.id}`);
  }
  return { envelope: expected, etag: existing._etag, audit };
}

export class TreatyReferenceRepository {
  constructor(container) {
    this.container = container;
  }

  async readById(scenarioId, id) {
    requireScenario(scenarioId);
    requireString(id, "id");
    try {
      const { resource } = await this.container.item(id, scenarioId).read();
      return resource ?? null;
    } catch (error) {
      if (error.code === 404 || error.statusCode === 404) return null;
      throw error;
    }
  }

  async findByOriginalPartition(scenarioId, originalPartitionKey, sourceDocType) {
    requireScenario(scenarioId);
    requireString(originalPartitionKey, "originalPartitionKey");
    requireString(sourceDocType, "sourceDocType");
    const { resources } = await this.container.items.query({
      query: "SELECT * FROM c WHERE c.partitionKey = @scenario AND c.docType = @envelopeType AND c.document.partitionKey = @originalPartition AND c.document.docType = @sourceType",
      parameters: [
        { name: "@scenario", value: scenarioId },
        { name: "@envelopeType", value: "TreatyReferenceData" },
        { name: "@originalPartition", value: originalPartitionKey },
        { name: "@sourceType", value: sourceDocType },
      ],
    }, { partitionKey: scenarioId }).fetchAll();
    return resources;
  }

  async findBySourceType(scenarioId, sourceDocType) {
    requireScenario(scenarioId);
    requireString(sourceDocType, "sourceDocType");
    const { resources } = await this.container.items.query({
      query: "SELECT * FROM c WHERE c.docType = @envelopeType AND c.document.docType = @sourceType",
      parameters: [
        { name: "@envelopeType", value: "TreatyReferenceData" },
        { name: "@sourceType", value: sourceDocType },
      ],
    }, { partitionKey: scenarioId }).fetchAll();
    return resources;
  }

  async import(envelopes, { verify = false, migration, migrationClientId } = {}) {
    const batch = preflightEnvelopes(envelopes);
    const pending = [];
    const migrations = [];
    const counts = {};
    for (const envelope of batch.envelopes) {
      const count = counts[envelope.partitionKey] ??= { created: 0, skipped: 0, verified: 0 };
      const existing = await this.readById(envelope.partitionKey, envelope.id);
      if (existing) {
        if (isDeepStrictEqual(withoutSystemFields(existing), envelope)) count.skipped++;
        else migrations.push(prepareSeedMigration(existing, envelope, migration, migrationClientId));
      } else {
        pending.push(envelope);
      }
    }
    // Every existing item is checked before the first write; Cosmos has no cross-partition transaction.
    for (const envelope of pending) {
      const count = counts[envelope.partitionKey];
      try {
        await this.container.items.create(envelope);
        count.created++;
      } catch (error) {
        if (error.code !== 409 && error.statusCode !== 409) throw error;
        assertExact(await this.readById(envelope.partitionKey, envelope.id), envelope);
        count.skipped++;
      }
    }
    for (const { envelope, etag, audit } of migrations) {
      const response = await this.container.items.batch([
        { operationType: "Create", resourceBody: audit },
        { operationType: "Replace", id: envelope.id, resourceBody: envelope, ifMatch: etag },
      ], envelope.partitionKey);
      if (!(response.code >= 200 && response.code < 300) || response.result?.length !== 2 ||
          response.result.some(item => !(item.statusCode >= 200 && item.statusCode < 300))) {
        const status = response.result?.find(item => item.statusCode >= 400 && item.statusCode !== 424)?.statusCode ?? response.code;
        throw new Error(`Atomic seed migration failed for ${envelope.partitionKey}/${envelope.id} (HTTP ${status}).`);
      }
      const count = counts[envelope.partitionKey];
      count.migrated = (count.migrated ?? 0) + 1;
    }
    if (verify) {
      for (const envelope of batch.envelopes) {
        assertExact(await this.readById(envelope.partitionKey, envelope.id), envelope);
        counts[envelope.partitionKey].verified++;
      }
    }
    return { scenarios: counts, duplicates: batch.duplicates };
  }

  async refreshDemo(envelopes, { dryRun = false, verify = false } = {}) {
    const scenarioId = "agri-nordmarsch";
    const batch = preflightEnvelopes(envelopes);
    const canonical = await collectReferenceData({ scenarios: [scenarioId] });
    if (!isDeepStrictEqual(batch.envelopes, canonical.envelopes)) {
      throw new Error("Demo refresh requires the complete, unchanged canonical Nordmarsch input catalog.");
    }
    const request = batch.envelopes.find(item => item.document.docType === "ExposureReconstructionRequest")?.document;
    if (!request?.submissionId || request.submissionId === RETIRED_WESERSTEIN_SEED || !request.correlationId || !request.treatyId) {
      throw new Error("The canonical demo request must identify the rebased submission, treaty and correlation.");
    }
    const byName = new Map(batch.envelopes.map(item => [basename(item.source.fileName), item]));
    const pending = [], retired = [];
    const counts = { created: 0, updated: 0, skipped: 0, deleted: 0, verified: 0 };
    const ownedSource = item => item?.docType === "TreatyReferenceData" &&
      item.partitionKey === scenarioId && item.schemaVersion === "1.0.0" &&
      item.id === item.document?.id && byName.get(basename(item.source?.fileName ?? ""))?.document.docType === item.document.docType;
    for (const envelope of batch.envelopes) {
      const existing = await this.readById(scenarioId, envelope.id);
      if (existing && (!ownedSource(existing) ||
          basename(existing.source.fileName) !== basename(envelope.source.fileName))) {
        throw new Error(`Refusing to overwrite a non-seed record: ${scenarioId}/${envelope.id}`);
      }
      if (existing && isDeepStrictEqual(withoutSystemFields(existing), envelope)) counts.skipped++;
      else {
        if (existing && !existing._etag) throw new Error(`Missing concurrency token for ${envelope.id}`);
        pending.push({ envelope, existing });
        counts[existing ? "updated" : "created"]++;
      }
    }
    const partitions = [...new Set([scenarioId, request.partitionKey, request.treatyId])];
    for (const partitionKey of partitions) {
      const { resources } = await this.container.items.query({
        query: "SELECT * FROM c WHERE c.partitionKey = @partition AND (c.submissionId = @retired OR c.document.submissionId = @retired)",
        parameters: [{ name: "@partition", value: partitionKey }, { name: "@retired", value: RETIRED_WESERSTEIN_SEED }],
      }, { partitionKey }).fetchAll();
      for (const item of resources) {
        if (partitionKey === scenarioId && batch.envelopes.some(current => current.id === item.id)) continue;
        const seed = partitionKey === scenarioId && ownedSource(item) && item.document.submissionId === RETIRED_WESERSTEIN_SEED;
        const runtime = partitionKey !== scenarioId && item.partitionKey === partitionKey &&
          item.submissionId === RETIRED_WESERSTEIN_SEED && item.treatyId === request.treatyId && item.correlationId === request.correlationId;
        if ((!seed && !runtime) || !item._etag) throw new Error(`Cannot prove retired demo ownership: ${partitionKey}/${item.id}`);
        retired.push(item);
      }
    }
    counts.deleted = retired.length;
    if (!dryRun) {
      // Check every source and retirement before any write. ETags reject concurrent changes.
      for (const { envelope, existing } of pending) {
        if (existing) await this.container.item(envelope.id, scenarioId).replace(envelope, {
          accessCondition: { type: "IfMatch", condition: existing._etag },
        });
        else await this.import([envelope], { verify });
      }
      for (const item of retired) {
        await this.container.item(item.id, item.partitionKey).delete({
          accessCondition: { type: "IfMatch", condition: item._etag },
        });
      }
      if (verify) {
        for (const envelope of batch.envelopes) {
          assertExact(await this.readById(scenarioId, envelope.id), envelope);
          counts.verified++;
        }
      }
    }
    return { mode: dryRun ? "read-only refresh plan" : "canonical demo refresh", scenarioId, counts, duplicates: batch.duplicates };
  }

  async revalidate(envelopes, { verify = false } = {}) {
    const batch = preflightEnvelopes(envelopes);
    const pending = [];
    const counts = {};
    for (const source of batch.envelopes) {
      const report = await createReferenceValidation(source);
      assertSourceUnchanged(await this.readById(source.partitionKey, source.id), source);
      const count = counts[source.partitionKey] ??= { created: 0, skipped: 0, verified: 0 };
      const existing = await this.readById(report.partitionKey, report.id);
      if (existing) {
        assertExact(existing, report);
        count.skipped++;
      } else {
        pending.push(report);
      }
    }
    for (const report of pending) {
      const count = counts[report.partitionKey];
      try {
        await this.container.items.create(report);
        count.created++;
      } catch (error) {
        if (error.code !== 409 && error.statusCode !== 409) throw error;
        assertExact(await this.readById(report.partitionKey, report.id), report);
        count.skipped++;
      }
    }
    if (verify) {
      for (const source of batch.envelopes) {
        assertSourceUnchanged(await this.readById(source.partitionKey, source.id), source);
        const report = await createReferenceValidation(source);
        assertExact(await this.readById(report.partitionKey, report.id), report);
        counts[report.partitionKey].verified++;
      }
    }
    return { scenarios: counts, duplicates: batch.duplicates };
  }
}

export async function getReferenceRepository({ credential = "default", env = process.env } = {}) {
  if (!["default", "azure-cli"].includes(credential)) throw new Error("Unknown credential mode");
  requireString(env.COSMOS_ENDPOINT, "COSMOS_ENDPOINT");
  const configuration = JSON.stringify([env.COSMOS_ENDPOINT, credential]);
  if (singletonClient && singletonConfiguration !== configuration) {
    throw new Error("Cosmos singleton already initialized with different endpoint/credential");
  }
  if (!singletonClient) {
    singletonClient = new CosmosClient({
      endpoint: env.COSMOS_ENDPOINT,
      aadCredentials: credential === "azure-cli"
        ? new AzureCliCredential() : new DefaultAzureCredential(),
    });
    singletonConfiguration = configuration;
  }
  const container = singletonClient
    .database(env.COSMOS_DATABASE_NAME || "atlas-dealdesk")
    .container(env.COSMOS_REFERENCE_CONTAINER_NAME || "treaty-reference-data");
  const { resource } = await container.read();
  if (!isDeepStrictEqual(resource?.partitionKey?.paths, ["/partitionKey"])) {
    throw new Error("Reference container must already exist with partition key /partitionKey");
  }
  return new TreatyReferenceRepository(container);
}

export function summarizeReferenceData({ envelopes, duplicates, sources }) {
  const scenarios = {};
  for (const envelope of envelopes) {
    const summary = scenarios[envelope.partitionKey] ??= {
      items: 0, validation: { compatible: 0, incompatible: 0, unregistered: 0 },
      originalPartitions: Object.create(null), lineageIds: [], sources: sources[envelope.partitionKey],
    };
    summary.items++;
    summary.validation[envelope.validation.status]++;
    const original = envelope.document.partitionKey;
    summary.originalPartitions[original] = (summary.originalPartitions[original] ?? 0) + 1;
    const lineage = envelope.document.treatyLineageId;
    if (lineage && !summary.lineageIds.includes(lineage)) summary.lineageIds.push(lineage);
  }
  return { totalItems: envelopes.length, duplicates, scenarios };
}
