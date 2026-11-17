import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = async path => JSON.parse(await readFile(join(root, path), "utf8"));
const string = { type: "string", minLength: 1 };
const nullable = schema => ({ anyOf: [schema, { type: "null" }] });
const array = items => ({ type: "array", items });
const object = (properties, required = Object.keys(properties)) => ({ type: "object", additionalProperties: false, properties, required });
const identity = object({ userId: string, upn: string, displayName: string, roles: array(string) });
const timestamp = { type: "string", format: "date-time" };
const participation = object({
  ourLinePct: { type: "number", exclusiveMinimum: 0, maximum: 1 },
  placementRole: { enum: ["Lead", "Follow"] }, decidedBy: identity, decidedAt: timestamp,
});
function stripped(schema) {
  const expand = value => {
    if (Array.isArray(value)) return value.map(expand);
    if (!value || typeof value !== "object") return value;
    if (typeof value.$ref === "string" && value.$ref.startsWith("#/")) {
      return expand(value.$ref.slice(2).split("/").reduce((target, key) => target[key], schema));
    }
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "$defs").map(([key, item]) => [key, expand(item)]));
  };
  return expand(Object.fromEntries(Object.entries(schema).filter(([key]) =>
    !["$schema", "$id", "title", "description"].includes(key))));
}
const draft = await read("schemas/v1.11.0/terms-draft.schema.json");
draft.properties.referralResolutions = array(object({
  key: string, clauseId: string, status: { const: "RESOLVED_BY_STANDARD_CLAUSE" },
  resolvedBy: identity, resolvedAt: timestamp,
  fromClauseId: string, toClauseId: string, toVersion: string,
}));
const pricing = await read("schemas/v1.10.0/technical-pricing-result.schema.json");
function extendPricing(value) {
  if (!value || typeof value !== "object") return;
  if (value.properties?.docType?.const === "TechnicalPricingResult") {
    value.properties.programmeParticipation = participation;
    if (value.properties.schemaVersion?.enum) value.properties.schemaVersion.enum.push("1.12.0");
  }
  if (value.properties?.eventType && value.properties?.details?.properties) {
    value.properties.details.properties.programmeParticipation = participation;
  }
  Object.values(value).forEach(item => Array.isArray(item) ? item.forEach(extendPricing) : extendPricing(item));
}
extendPricing(pricing);
const metrics = object({
  ourLinePct: { type: "number", exclusiveMinimum: 0, maximum: 1 },
  exposureEur: { type: "number", minimum: 0 }, premiumShareEur: { type: "number", minimum: 0 },
  layers: array(object({ layer: string, limit: { type: "number", exclusiveMinimum: 0 },
    quotedRol: { type: "number", exclusiveMinimum: 0 }, technicalRol: { type: "number", exclusiveMinimum: 0 },
    quotedPremium: { type: "number", exclusiveMinimum: 0 }, adequacy: { type: "number", exclusiveMinimum: 0 } })),
});
const snapshot = object({
  draft: stripped(draft), preview: { type: "object", additionalProperties: true },
  pricingResultId: string, participation, metrics, authorityVersion: string,
  treaty: object({ treatyId: string, umr: string, cedent: { type: "string" }, broker: { type: "string" }, programmeName: string }),
  openLegalReferrals: array(object({ key: string, clauseId: string, rule: string, status: { const: "OPEN" } })),
});
const decision = object({
  action: { enum: ["APPROVE", "REJECT"] }, decidedBy: identity, decidedAt: timestamp, comment: string,
});
const breach = object({
  type: { enum: ["LINE_EXPOSURE", "PRICING_ADEQUACY"] }, layer: string,
  actual: { type: "number" }, limit: { type: "number" }, message: string,
}, ["type", "actual", "limit", "message"]);
const audit = stripped(await read("schemas/v1.4.0/audit-event.schema.json"));
const state = object({
  id: string, docType: { const: "TreatyBindState" }, schemaVersion: { const: "1.12.0" },
  partitionKey: string, treatyId: string, requestId: string,
  revision: { type: "integer", minimum: 0 }, approvalSequence: { type: "integer", minimum: 0 },
  status: { enum: ["UNDERWRITING", "PENDING_FOUR_EYES", "BOUND"] }, currentDraft: stripped(draft),
  currentApprovalId: nullable(string), requestedBy: nullable(identity), requestedAt: nullable(timestamp),
  decision: nullable(decision), boundSnapshot: nullable(snapshot), auditEvents: array(audit),
});
const approval = object({
  id: string, docType: { const: "BindApproval" }, schemaVersion: { const: "1.12.0" },
  partitionKey: string, treatyId: string, requestId: string, stateId: string,
  snapshot, termsHash: { type: "string", pattern: "^sha256:[a-f0-9]{64}$" },
  breaches: array(breach), requestedBy: identity, requestedAt: timestamp,
  assignedApprover: object({ role: { const: "SeniorUnderwriter" }, displayName: string, upn: string, normalizedUpn: string }),
  status: { enum: ["PENDING", "APPROVED", "REJECTED", "VOID"] },
  decision: nullable(decision), voidReason: string,
}, ["id", "docType", "schemaVersion", "partitionKey", "treatyId", "requestId", "stateId", "snapshot", "termsHash",
  "breaches", "requestedBy", "requestedAt", "assignedApprover", "status", "decision"]);
const matrix = object({
  id: string, docType: { const: "DelegatedAuthorityMatrix" }, schemaVersion: { const: "1.12.0" },
  version: string, effectiveFrom: { type: "string", format: "date" },
  authorities: array(object({ role: { const: "Underwriter" }, upn: string,
    maxLinePerProgrammeEur: { type: "number", exclusiveMinimum: 0 },
    minAdequacyRatio: { type: "number", exclusiveMinimum: 0, maximum: 1 } }, ["role", "maxLinePerProgrammeEur", "minAdequacyRatio"])),
  approvers: array(object({ role: { const: "SeniorUnderwriter" }, displayName: string, upn: string })),
  profiles: array(object({ upn: string, profileId: string, governanceUserId: string })),
  demoResetAdministratorUpns: array(string), demoTreatyIds: array(string),
  participationDefaults: object({ ourLinePct: { type: "number", exclusiveMinimum: 0, maximum: 1 }, placementRole: { enum: ["Lead", "Follow"] } }),
});
const directory = join(root, "schemas", "v1.12.0");
await mkdir(directory, { recursive: true });
for (const [name, title, schema] of [
  ["terms-draft", "TermsDraft", draft], ["technical-pricing-result", "TechnicalPricingResult", pricing],
  ["treaty-bind-state", "TreatyBindState", state], ["bind-approval", "BindApproval", approval],
  ["delegated-authority-matrix", "DelegatedAuthorityMatrix", matrix],
]) {
  const generated = { ...schema, $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: `https://atlas.example/contracts/schemas/v1.12.0/${name}.schema.json`, title };
  await writeFile(join(directory, `${name}.schema.json`), `${JSON.stringify(generated, null, 2)}\n`);
}
