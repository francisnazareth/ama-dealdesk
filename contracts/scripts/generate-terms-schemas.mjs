import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const contractsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = path.resolve(contractsRoot, "..");
const seedRoot = path.join(repositoryRoot, "terms-drafting-seed");
const sourceSchemaRoot = path.join(contractsRoot, "schemas", "v1.2.0");
const sourceExampleRoot = path.join(contractsRoot, "examples", "v1.2.0");
const schemaRoot = path.join(contractsRoot, "schemas", "v1.3.0");
const exampleRoot = path.join(contractsRoot, "examples", "v1.3.0");
const generatedDraftPath = path.join(
  repositoryRoot,
  "data",
  "runs",
  "td-TR-2027-RMV-001-v1.json",
);

const modules = {
  AgentConfig: "agent-config",
  ClauseLibrary: "clause-library",
  DraftingRules: "drafting-rules",
  TermsDraftingRequest: "terms-drafting-request",
  TermsDraft: "terms-draft",
  ModelGovernanceRequest: "model-governance-request",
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
  schema.$id = `https://atlas.example/contracts/schemas/v1.3.0/${modules[docType]}.schema.json`;
  schema.title = docType;
  schema.description = `Atlas ${docType} contract for deterministic terms drafting.`;
  schema.properties.docType = { const: docType };
  if (schema.properties.schemaVersion) {
    schema.properties.schemaVersion = { enum: ["1.0.0", "1.1.0", "1.2.0", "1.3.0"] };
  }
  if (docType === "TermsDraftingRequest") {
    schema.properties.slipClauseParameters = {
      type: "object",
      additionalProperties: {
        type: "object",
        additionalProperties: {
          anyOf: [
            { type: "string" },
            { type: "number" },
            { type: "boolean" },
          ],
        },
      },
    };
  }
  return schema;
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

async function jsonDocuments(directory) {
  const names = (await readdir(directory))
    .filter((name) => name.endsWith(".json"))
    .sort();
  return Promise.all(names.map((name) => readJson(path.join(directory, name))));
}

async function loadTermsDraft() {
  try {
    return await readJson(generatedDraftPath);
  } catch {
    return readJson(path.join(exampleRoot, "terms-draft.json"));
  }
}

function approval(escalation, index, action, actorRole) {
  return {
    approvalId: `terms-approval-example-${index}`,
    kind: "ESCALATION",
    escalationKey: [
      escalation.rule,
      escalation.layer ?? "",
      escalation.clauseId ?? "",
      escalation.parameter ?? "",
    ].join(":"),
    action,
    reason: "Synthetic contract lifecycle example.",
    alternativeClauseId:
      action === "REJECT" ? escalation.standardAlternative ?? null : null,
    rateOnLine: null,
    decidedBy: "elena.rossi@alpenkreuz.ch",
    actorRole,
    decidedAt: "2026-11-08T12:00:00Z",
  };
}

function auditEvent(draft, eventType, details) {
  return {
    eventId: `terms-event-example-${eventType}`,
    eventType,
    occurredAt: "2026-11-08T12:00:00Z",
    correlationId: draft.correlationId,
    treatyId: draft.treatyId,
    requestId: draft.requestId,
    draftId: draft.id,
    agentVersion: draft.provenance.agentVersion,
    clauseLibraryVersion: draft.clauseLibraryVersion,
    draftingRulesVersion: draft.draftingRulesVersion,
    details,
  };
}

function lifecycleDrafts(initial, library) {
  const rateApproval = approval(
    initial.escalations[0],
    1,
    "APPROVE",
    "SeniorUnderwriter",
  );
  const partiallyApproved = {
    ...initial,
    approvals: [rateApproval],
    auditEvents: [
      auditEvent(initial, "TermsEscalationResolved", {
        escalationKey: rateApproval.escalationKey,
        action: "APPROVE",
        decidedBy: rateApproval.decidedBy,
        reason: rateApproval.reason,
      }),
    ],
  };
  const clauseEscalation = initial.escalations[1];
  const clauseApproval = approval(
    clauseEscalation,
    2,
    "REJECT",
    "TreatyUnderwriter",
  );
  const alternative = library.clauses.find(
    (clause) => clause.clauseId === clauseEscalation.standardAlternative,
  );
  const revised = {
    ...initial,
    id: `${initial.id}-v0-2`,
    draftVersion: "0.2",
    supersedesDraftId: initial.id,
    status: "AWAITING_UNDERWRITER_APPROVAL",
    approvals: [rateApproval, clauseApproval],
    clauses: initial.clauses
      .filter((clause) => clause.clauseId !== clauseEscalation.clauseId)
      .concat({
        clauseId: alternative.clauseId,
        version: alternative.version,
        source: "replacement",
        replaces: clauseEscalation.clauseId,
        title: alternative.title,
        text: alternative.text,
      }),
    escalations: [initial.escalations[0]],
    documentId: null,
    documentHash: null,
    auditEvents: [
      ...partiallyApproved.auditEvents,
      auditEvent(initial, "TermsDraftRevised", {
        escalationKey: clauseApproval.escalationKey,
        action: "REJECT",
        decidedBy: clauseApproval.decidedBy,
        reason: clauseApproval.reason,
      }),
    ],
  };
  const ready = {
    ...partiallyApproved,
    status: "READY_FOR_RELEASE",
    approvals: [
      rateApproval,
      approval(initial.escalations[1], 2, "APPROVE", "TreatyUnderwriter"),
    ],
  };
  const released = {
    ...ready,
    status: "RELEASED",
    releasedAt: "2026-11-08T12:30:00Z",
    modelGovernanceRequestRef:
      `model-governance-${initial.treatyId}-${ready.draftVersion}`,
    approvals: [
      ...ready.approvals,
      {
        approvalId: "terms-release-example",
        kind: "RELEASE",
        action: "APPROVE",
        reason: "Approved for release.",
        decidedBy: "maya.chen@alpenkreuz.ch",
        actorRole: "TreatyUnderwriter",
        decidedAt: "2026-11-08T12:30:00Z",
      },
    ],
    auditEvents: [
      ...ready.auditEvents,
      auditEvent(initial, "TermsReleased", {
        releasedBy: "maya.chen@alpenkreuz.ch",
      }),
      auditEvent(initial, "ModelGovernanceRequested", {
        modelGovernanceRequestId:
          `model-governance-${initial.treatyId}-${ready.draftVersion}`,
        nextAgent: "model-governance",
      }),
    ],
  };
  return { partiallyApproved, revised, ready, released };
}

function governanceRequest(draft) {
  return {
    id: `model-governance-${draft.treatyId}-${draft.draftVersion}`,
    docType: "ModelGovernanceRequest",
    partitionKey: draft.partitionKey,
    schemaVersion: "1.0.0",
    treatyId: draft.treatyId,
    correlationId: draft.correlationId,
    createdAt: draft.releasedAt,
    status: "PENDING",
    results: [
      {
        agent: "submission-intake",
        resultId: "intake-result-example",
        version: "1.0.0",
        hash: "sha256:example-intake",
        documentId: null,
        documentHash: null,
      },
      {
        agent: "terms-drafting",
        resultId: draft.id,
        version: draft.draftVersion,
        hash: "sha256:example-terms",
        documentId: draft.documentId,
        documentHash: draft.documentHash,
      },
    ],
  };
}

const initialDraft = await loadTermsDraft();
const seedDocuments = await jsonDocuments(seedRoot);
const library = seedDocuments.find((document) => document.docType === "ClauseLibrary");
const lifecycle = lifecycleDrafts(initialDraft, library);
const governance = governanceRequest(lifecycle.released);
const documents = [
  ...seedDocuments,
  initialDraft,
  ...Object.values(lifecycle),
  governance,
];

await rm(schemaRoot, { recursive: true, force: true });
await rm(exampleRoot, { recursive: true, force: true });
await cp(sourceSchemaRoot, schemaRoot, { recursive: true });
await cp(sourceExampleRoot, exampleRoot, { recursive: true });
await mkdir(exampleRoot, { recursive: true });

for (const name of await readdir(schemaRoot)) {
  if (!name.endsWith(".schema.json")) continue;
  const filePath = path.join(schemaRoot, name);
  const schema = await readJson(filePath);
  schema.$id = schema.$id.replace("/v1.2.0/", "/v1.3.0/");
  await writeFile(filePath, `${JSON.stringify(schema, null, 2)}\n`, "utf8");
}

for (const [docType, moduleName] of Object.entries(modules)) {
  const matching = documents.filter((document) => document.docType === docType);
  if (!matching.length) throw new Error(`No fixture found for ${docType}`);
  await writeFile(
    path.join(schemaRoot, `${moduleName}.schema.json`),
    `${JSON.stringify(contractSchema(docType, matching), null, 2)}\n`,
    "utf8",
  );
  const example =
    docType === "TermsDraft"
      ? initialDraft
      : docType === "ModelGovernanceRequest"
        ? governance
        : matching.find((document) =>
          document.id?.startsWith("config-terms") ||
          ["ClauseLibrary", "DraftingRules", "TermsDraftingRequest"].includes(document.docType),
        ) ?? matching[0];
  await writeFile(
    path.join(exampleRoot, `${moduleName}.json`),
    `${JSON.stringify(example, null, 2)}\n`,
    "utf8",
  );
}

console.log("Generated v1.3.0 terms-drafting schemas.");
