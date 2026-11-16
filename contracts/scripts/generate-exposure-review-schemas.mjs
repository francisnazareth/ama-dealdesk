import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const version = "1.9.0";
const object = properties => ({ type: "object", additionalProperties: false, properties, required: Object.keys(properties) });
const text = { type: "string", minLength: 1 };
const percentage = { type: "number", minimum: 0, maximum: 100 };
const actor = {
  ...object({ userId: text, email: text }),
  properties: { userId: text, email: text, displayName: { type: "string" } },
};
const weights = object({ modelA: percentage, modelB: percentage });
const basis = object({
  baseline: { enum: ["BOUND_RECORDS", "BROKER_STATED_EXPIRING"] },
  baselineTiv: { type: "number", exclusiveMinimum: 0 },
  currentTiv: { type: "number", minimum: 0 },
  modelWeights: weights,
  loadings: { type: "array", items: object({
    findingId: text, percentage: { anyOf: [percentage, { type: "null" }] },
  }) },
  reason: { type: "string", minLength: 10 },
  actor, confirmedAt: { type: "string", format: "date-time" },
});
const statuses = ["OPEN", "NOTED", "LOAD_IN_PRICING", "ASK_BROKER", "SUBJECTIVITY"];
const events = ["FindingStatusChanged", "ExposureBasisConfirmed"];
async function load(version, name) {
  return JSON.parse(await readFile(path.join(root, "schemas", `v${version}`, `${name}.schema.json`), "utf8"));
}
async function save(name, schema) {
  schema.$id = `https://atlas.example/contracts/schemas/v${version}/${name}.schema.json`;
  await writeFile(path.join(root, "schemas", `v${version}`, `${name}.schema.json`), `${JSON.stringify(schema, null, 2)}\n`);
}
await mkdir(path.join(root, "schemas", `v${version}`), { recursive: true });
const result = await load("1.1.0", "exposure-reconstruction-result");
result.properties.schemaVersion = { enum: ["1.0.0", version] };
result.properties.exposureBasis = basis;
result.properties.reviewConfig = object({
  bulkNoteMaxGrowthPct: { type: "number", minimum: 0 },
  modelWeights: weights,
});
result.properties.reviewConfig.properties.pricingUsesConfirmedBasis = { type: "boolean" };
const finding = result.properties.findings.items.properties;
finding.status.enum = [...new Set([...finding.status.enum, ...statuses])];
for (const name of ["region", "regionCode", "lineOfBusiness", "metric", "accountName"]) {
  finding[name] = { type: ["string", "null"] };
}
result.properties.auditEvents.items.properties.eventType.enum.push(...events);
await save("exposure-reconstruction-result", result);
const audit = await load("1.1.0", "reconstruction-audit-event");
audit.properties.eventType.enum.push(...events);
await save("reconstruction-audit-event", audit);
const resolution = await load("1.1.0", "escalation-resolution");
resolution.properties.action.enum.push(...statuses);
resolution.properties.comment.minLength = 0;
resolution.properties.oldStatus = { enum: statuses };
resolution.properties.actor = actor;
await save("escalation-resolution", resolution);
const request = await load("1.5.0", "technical-pricing-request");
request.$defs.TechnicalPricingDocumentRequest.properties.exposureBasis = basis;
await save("technical-pricing-request", request);
