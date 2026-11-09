import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { validateContract } from "./contract-validator.mjs";
import { MAX_ITEM_BYTES } from "./treaty-reference-data.mjs";

const SYSTEM_FIELDS = new Set(["_rid", "_self", "_etag", "_attachments", "_ts"]);
const normalizeUmr = (value) => String(value ?? "").replace(/\s/g, "").toUpperCase();

export function createSupportingEvidenceRecord(artifact, context) {
  if (artifact.schemaName !== "supporting-evidence") {
    throw new Error("Expected a normalized supporting-evidence artifact.");
  }
  if (!normalizeUmr(context.umr) || normalizeUmr(artifact.umr) !== normalizeUmr(context.umr)) {
    throw new Error("Supporting evidence UMR does not match the selected programme.");
  }
  const evidence = structuredClone(artifact);
  delete evidence.schemaName;
  delete evidence.submissionId;
  const digest = createHash("sha256").update([
    context.treatyId,
    artifact.schemaVersion,
    artifact.asOfDate,
    ...artifact.sourceFiles.map((source) => source.sha256).sort(),
  ].join("|")).digest("hex");
  const record = {
    ...evidence,
    id: `supporting-evidence-${digest}`,
    docType: "SupportingEvidence",
    partitionKey: context.treatyLineageId,
    treatyLineageId: context.treatyLineageId,
    treatyId: context.treatyId,
    scenarioId: context.scenarioId,
    underwritingYear: context.underwritingYear,
  };
  validateContract("supporting-evidence", record);
  if (Buffer.byteLength(JSON.stringify(record), "utf8") > MAX_ITEM_BYTES) {
    throw new Error("Supporting evidence exceeds the Cosmos item-size limit.");
  }
  return record;
}

function assertExact(existing, record) {
  const clean = existing && Object.fromEntries(
    Object.entries(existing).filter(([key]) => !SYSTEM_FIELDS.has(key)),
  );
  if (!isDeepStrictEqual(clean, record)) {
    throw new Error(`Immutable supporting-evidence conflict: ${record.id}`);
  }
}

export async function importSupportingEvidence(container, record, { verify = false } = {}) {
  validateContract("supporting-evidence", record);
  const item = container.item(record.id, record.partitionKey);
  let existing;
  try {
    existing = (await item.read()).resource;
  } catch (error) {
    if (error.code !== 404 && error.statusCode !== 404) throw error;
  }
  let created = 0;
  if (existing) {
    assertExact(existing, record);
  } else {
    try {
      await container.items.create(record);
      created = 1;
    } catch (error) {
      if (error.code !== 409 && error.statusCode !== 409) throw error;
      assertExact((await item.read()).resource, record);
    }
  }
  if (verify) assertExact((await item.read()).resource, record);
  return {
    id: record.id,
    partitionKey: record.partitionKey,
    created,
    skipped: 1 - created,
    verified: Number(verify),
    sourceFiles: record.sourceFiles.length,
    siteGeocodes: record.siteGeocodes.length,
    hailResistance: record.hailResistance.length,
    confirmedEvents: record.lossConfirmation?.events.length ?? 0,
    developmentPoints: record.lossConfirmation?.development.length ?? 0,
    riskSurveys: record.riskSurveys.length,
    reviewStatus: record.reviewStatus,
    usage: record.usage,
  };
}
