import {
  collectReferenceData, getReferenceRepository, SCENARIO_SOURCES,
} from "./treaty-reference-data.mjs";
import { createHash } from "node:crypto";

const normaliseUmr = (value) => String(value ?? "").replace(/\s/g, "").toUpperCase();

export class InputVisualisationError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 409;
  }
}

export async function readExtractedSlip({ reference, results, submissionId, metadata }) {
  const invalid = (message) => new InputVisualisationError(message);
  if (!reference?.uri) throw invalid("Slip extraction is not yet available. Retry once intake has finished.");
  const base = `${results.url}/`;
  if (!reference.uri.startsWith(base)) throw invalid("The extracted terms source is outside the intake results container.");
  const name = decodeURIComponent(reference.uri.slice(base.length));
  if (!name.startsWith(`submission-intake/${submissionId}/`) || name.includes("..")) {
    throw invalid("The extracted terms do not belong to this submission.");
  }
  const bytes = await results.getBlobClient(name).downloadToBuffer();
  if (!reference.sha256 || createHash("sha256").update(bytes).digest("hex") !== reference.sha256.replace(/^sha256:/, "")) {
    throw invalid("The extracted terms hash does not match the intake record.");
  }
  const currentTerms = JSON.parse(bytes.toString("utf8"));
  if (!currentTerms.sourceRefs?.some(source => source.fileName === metadata.fileName && source.sha256 === metadata.sha256)) {
    throw invalid("The extracted terms source does not match the uploaded slip.");
  }
  return currentTerms;
}

export function selectInputReferences(envelopes, details) {
  const umr = normaliseUmr(details?.umr);
  if (!umr) return {};
  const matches = envelopes.filter(item => item.document.docType === "TreatyLineage")
    .flatMap(item => (item.document.treaties ?? [])
      .filter(treaty => normaliseUmr(treaty.umr) === umr)
      .map(treaty => ({ treaty, scenarioId: item.partitionKey })));
  if (matches.length > 1) throw new Error("Ambiguous reference programme for this submission.");
  if (!matches.length) return {};
  const { treaty, scenarioId } = matches[0];
  const prior = envelopes.filter(item => item.partitionKey === scenarioId &&
    item.document.docType === "BoundTreatyTerms" && item.document.treatyId === treaty.priorTreatyId);
  if (prior.length > 1) throw new Error("Ambiguous expiring terms for this submission.");
  const libraries = envelopes.filter(item => item.partitionKey === scenarioId && item.document.docType === "ClauseLibrary");
  if (libraries.length > 1) throw new Error("Ambiguous clause library for this submission.");
  return { priorTerms: prior[0]?.document, ...(libraries[0] ? { clauseLibrary: libraries[0].document } : {}) };
}

export async function loadInputVisualisationReferences(details) {
  if (!normaliseUmr(details?.umr)) return {};
  if (process.env.DATA_PROVIDER !== "cosmos") {
    const { envelopes } = await collectReferenceData();
    return selectInputReferences(envelopes, details);
  }
  const repository = await getReferenceRepository();
  const groups = await Promise.all(Object.keys(SCENARIO_SOURCES).map(async scenario =>
    repository.findBySourceType(scenario, "TreatyLineage")));
  const lineages = groups.flat();
  const matching = lineages.filter(item => item.document.treaties?.some(treaty =>
    normaliseUmr(treaty.umr) === normaliseUmr(details.umr)));
  const references = await Promise.all([...new Set(matching.map(item => item.partitionKey))]
    .flatMap(scenario => ["BoundTreatyTerms", "ClauseLibrary"].map(type => repository.findBySourceType(scenario, type))));
  return selectInputReferences([...lineages, ...references.flat()], details);
}
