import { createHash } from "node:crypto";
import { canonicalJson } from "./governance-workflow.mjs";

export const uncapturedModel = () => ({ kind: "NOT_CAPTURED", deployment: null, version: null, promptVersion: null });
export const deterministicModel = () => ({ kind: "DETERMINISTIC", deployment: null, version: null, promptVersion: null });
const hash = value => createHash("sha256").update(canonicalJson(value)).digest("hex");
const text = value => typeof value === "string" && value.trim() ? value : null;
const escape = value => String(value).replaceAll("~", "~0").replaceAll("/", "~1");

export function capturedActor(identity, type = "Human") {
  return { type, name: text(identity?.displayName ?? identity?.name), userId: text(identity?.userId),
    upn: text(identity?.upn ?? identity?.email), roles: Array.isArray(identity?.roles) ? identity.roles : [] };
}

export function pointerValue(document, path) {
  if (!path) return document;
  if (!path.startsWith("/")) return undefined;
  let current = document;
  for (const component of path.slice(1).split("/")) {
    const name = component.replaceAll("~1", "/").replaceAll("~0", "~");
    if (!current || typeof current !== "object" || !Object.hasOwn(current, name)) return undefined;
    current = current[name];
  }
  return current;
}

export function valueIdentity(artifactId, path, artifactHash) {
  return `value-${hash({ artifactId, path, artifactHash })}`;
}

function documentSource(reference, files, submissionId) {
  if (!reference || typeof reference !== "object") return {};
  const source = {};
  const fileName = text(reference.fileName ?? reference.sourceFile);
  const matches = files.filter(file => (file.fileName === fileName || file.fileId === reference.fileId) &&
    (!reference.sha256 || file.sha256?.replace(/^sha256:/, "") === reference.sha256.replace(/^sha256:/, "")));
  const file = matches.length === 1 ? matches[0] : null;
  const documentId = text(file?.fileId ?? reference.documentId ?? reference.fileId);
  if (documentId) source.documentId = documentId;
  if (fileName ?? file?.fileName) source.fileName = fileName ?? file.fileName;
  const location = text(reference.location ?? reference.sourceLocator ?? reference.locator ?? reference.section)
    ?? [reference.page ? `Page ${reference.page}` : null, reference.sheet, reference.cellRange ?? reference.rowRange,
      reference.paragraph ? `Paragraph ${reference.paragraph}` : null].filter(Boolean).join(" ");
  if (location) source.location = location;
  const excerpt = text(reference.excerpt ?? reference.extractedText ??
    (reference.originalValues ? canonicalJson(reference.originalValues).slice(0, 500) : null));
  if (excerpt) source.excerpt = excerpt;
  const contentHash = text(reference.sha256 ?? reference.contentHash ?? file?.sha256);
  if (contentHash) source.contentHash = contentHash;
  if (file && submissionId) {
    source.documentUrl = `/api/submissions/${encodeURIComponent(submissionId)}/files/${encodeURIComponent(file.fileId)}/review-source`;
  }
  return source;
}

function ownSource(document, files, submissionId) {
  return documentSource(document.sourceRef ?? document.sourceRefs?.find(ref => ref && typeof ref === "object")
    ?? document.sourceFiles?.[0], files, submissionId);
}

function humanChange(actor, before, after, reason) {
  return { actor: capturedActor(actor), before: before ?? null, after, reason: text(reason) };
}

export function captureArtifactValues({ artifact, treatyId, runId, submissionId = null, files = [], sources = {}, identity = null, eventIds = [] }) {
  const artifactId = artifact.resultId ?? artifact.intakeResultId ?? artifact.id;
  if (!artifactId) throw new TypeError("An immutable artifact ID is required for value provenance.");
  const { auditEvents: capturedEvents, termsDraftingRequestRef, technicalPricingRequestRef, ...valueSnapshot } = artifact;
  void capturedEvents; void termsDraftingRequestRef; void technicalPricingRequestRef;
  const artifactHash = hash(valueSnapshot);
  const values = new Map();
  const sourceRows = new Map();
  const agent = artifact.docType === "TechnicalPricingResult" ? "technical-pricing"
    : artifact.docType === "ExposureReconstructionResult" ? "exposure-reconstruction"
      : artifact.docType === "TermsDraft" ? "terms-drafting" : artifact.intakeResultId ? "submission-intake" : null;
  const baseModel = agent && agent !== "submission-intake" ? deterministicModel() : uncapturedModel();
  const producedAt = artifact.provenance?.timestamps?.completedAt ?? artifact.completedAt ?? artifact.createdAt ?? null;
  const id = path => valueIdentity(artifactId, path, artifactHash);
  function add(path, label, options = {}) {
    const value = options.value !== undefined ? options.value : pointerValue(artifact, path);
    if (value === undefined) return null;
    const source = options.source ?? {};
    const sourceType = options.sourceType ?? null;
    const status = options.sourceStatus ?? (sourceType === "DOCUMENT"
      ? source.fileName && source.location && source.excerpt ? "CAPTURED" : Object.keys(source).length ? "PARTIAL" : "NOT_CAPTURED"
      : sourceType ? "CAPTURED" : "NOT_CAPTURED");
    const record = {
      schemaVersion: "1.14.0", valueId: id(path), treatyId, runId, artifactId, path, label, value,
      unit: options.unit ?? null, sourceType, sourceStatus: status, source,
      producedBy: options.producedBy ?? { name: agent, autonomyLevel: agent === "submission-intake" ? "L4" : agent === "technical-pricing" ? "L2" : agent ? "L3" : null },
      model: options.model ?? baseModel,
      confidence: typeof options.confidence === "number" ? options.confidence : null,
      producedAt: options.producedAt === null ? null : options.producedAt ?? producedAt, human: options.human ?? null,
    };
    values.set(path, record);
    return record.valueId;
  }
  function input(name, document) {
    if (!document) return null;
    const path = `/inputs/${escape(name)}`;
    if (values.has(path)) return id(path);
    const source = ownSource(document, files, submissionId);
    const prior = /prior|bound/i.test(name) || document.docType === "BoundTreatyTerms";
    const config = /assumption|library|rules|config/i.test(document.docType ?? name);
    const rows = [];
    for (const [index, row] of (document.docType === "CanonicalExposureDataset" ? document.records ?? [] : []).entries()) {
      for (const field of ["tivTotal", "priorPeriodTivTotal"]) {
        if (typeof row[field] !== "number") continue;
        const evidence = documentSource(row.sourceRef, files, submissionId);
        const valueId = add(`${path}/records/${index}/${field}`, `${name}: ${row.recordId ?? index} ${field}`, {
          value: row[field], unit: document.currency, source: { ...evidence, recordId: document.id },
          sourceType: prior ? "PRIOR_YEAR_RECORD" : Object.keys(evidence).length ? "DOCUMENT" : null,
          sourceStatus: prior ? "PARTIAL" : undefined, confidence: row.confidence,
          producedBy: { name: null, autonomyLevel: null }, model: uncapturedModel(),
          producedAt: document.createdAt ?? null,
        });
        rows.push({ row, field, valueId });
      }
    }
    sourceRows.set(name, rows);
    return add(path, name, { value: document.id ?? name,
      sourceType: prior ? "PRIOR_YEAR_RECORD" : config ? "CONFIG" : Object.keys(source).length ? "DOCUMENT" : null,
      sourceStatus: prior || config ? "PARTIAL" : undefined,
      source: { ...source, ...(document.id ? { recordId: document.id } : {}),
        ...(document.approvalRef ? { approvalRef: document.approvalRef } : {}),
        ...(document.approvedBy ? { approvedBy: document.approvedBy } : {}),
        ...(rows.length ? { inputs: rows.map(row => row.valueId) } : {}) },
      confidence: document.confidence, model: uncapturedModel(),
      producedBy: { name: null, autonomyLevel: null }, producedAt: document.createdAt ?? null });
  }
  const rootInputs = Object.entries(sources).map(([name, document]) => input(name, document)).filter(Boolean);
  function engine(path, label, description, inputs = rootInputs, unit = null) {
    const version = artifact.engineVersion ?? artifact.provenance?.engineVersion;
    return add(path, label, { sourceType: "ENGINE", sourceStatus: version && inputs.length ? "CAPTURED" : "PARTIAL",
      source: { engine: agent, ...(version ? { engineVersion: version } : {}),
        ...(artifact.assumptionsVersion ? { assumptionsVersion: artifact.assumptionsVersion } : {}),
        description, inputs }, unit });
  }

  if (agent === "submission-intake") {
    const intakeModel = artifact.processing?.modelDeployment
      ? { kind: "MODEL", deployment: artifact.processing.modelDeployment,
        version: artifact.processing.modelVersion ?? null, promptVersion: artifact.processing.promptVersion ?? null } : uncapturedModel();
    for (const [field, value] of Object.entries(artifact.treatyDetails ?? {})) {
      const extraction = artifact.fieldExtractions?.[field];
      const change = artifact.fieldChanges?.[field] ?? (["edited", "manual"].includes(extraction?.state)
        ? { before: extraction.originalValue ?? null, actor: null, reason: null } : null);
      add(`/treatyDetails/${escape(field)}`, field, {
        value, sourceType: change ? "UNDERWRITER_INPUT" : extraction ? "DOCUMENT" : null,
        source: change ? {} : documentSource(extraction, files, submissionId),
        sourceStatus: change && !change.actor ? "PARTIAL" : undefined,
        human: change ? humanChange(change.actor, change.before, value, change.reason) : null,
        confidence: change || extraction?.confidenceCaptured === false ? null : extraction?.confidence,
        model: change ? uncapturedModel() : intakeModel, producedAt: change?.at,
      });
    }
    for (const [index, layer] of (artifact.layers ?? []).entries()) {
      add(`/layers/${index}`, layer.name ?? `Layer ${index + 1}`, { sourceType: "DOCUMENT",
        source: documentSource(layer.sourceRefs?.[0], files, submissionId), confidence: layer.confidence, model: deterministicModel() });
    }
    if (artifact.tiv !== undefined) add("/tiv", "Total insured value", { sourceType: "ENGINE", sourceStatus: "PARTIAL",
      source: { engine: "submission-intake", description: "Total from the normalized exposure schedule.", inputs: rootInputs }, model: deterministicModel() });
  }

  if (artifact.docType === "TechnicalPricingResult") {
    const currency = sources.terms?.currency ?? null;
    artifact.layers.forEach((layer, index) => {
      const p = `/layers/${index}`;
      const termLayer = sources.terms?.layers?.find(item => item.name === layer.layer);
      const layerSource = termLayer?.sourceRefs?.[0]
        ? documentSource(termLayer.sourceRefs[0], files, submissionId) : ownSource(sources.terms ?? {}, files, submissionId);
      const limit = add(`${p}/limit`, `${layer.layer} limit`, { sourceType: sources.terms ? "DOCUMENT" : null,
        source: layerSource, unit: currency });
      const broker = add(`${p}/proposedRateOnLine`, `${layer.layer} broker ROL`, { unit: "ratio",
        sourceType: sources.terms ? "DOCUMENT" : null, source: layerSource });
      void broker;
      const z = engine(`${p}/credibilityZ`, `${layer.layer} credibility`, "Credibility weight from the approved pricing assumptions.", rootInputs, "ratio");
      const burning = engine(`${p}/experience/burningCost`, `${layer.layer} burning cost`, "Developed and indexed historical layer recoveries.", rootInputs, currency);
      const exposure = engine(`${p}/exposure/elBlendedAdjusted`, `${layer.layer} exposure loss`, "Blended model losses with approved exposure adjustments.", rootInputs, currency);
      const expected = engine(`${p}/expectedLoss`, `${layer.layer} expected loss`,
        "Expected loss = credibility * burning cost + (1 - credibility) * adjusted exposure loss.", [z, burning, exposure].filter(Boolean), currency);
      const risk = engine(`${p}/riskLoad`, `${layer.layer} risk load`, "Allocated capital * cost of capital.", rootInputs, currency);
      const premium = engine(`${p}/technicalPremium`, `${layer.layer} technical premium`,
        "Maximum of the approved minimum ROL times limit and (expected loss + risk load) / (1 - brokerage - internal expense) / reinstatement credit factor.",
        [expected, risk, ...rootInputs].filter(Boolean), currency);
      const technical = engine(`${p}/technicalRateOnLine`, `${layer.layer} technical ROL`,
        "Technical premium / layer limit.", [premium, limit].filter(Boolean), "ratio");
      engine(`${p}/adequacyRatio`, `${layer.layer} broker adequacy`, "Broker ROL / technical ROL.",
        [id(`${p}/proposedRateOnLine`), technical].filter(Boolean), "ratio");
    });
    artifact.underwriterDecision?.layers.forEach((decision, index) => {
      const p = `/underwriterDecision/layers/${index}`;
      const layerIndex = artifact.layers.findIndex(layer => layer.layer === decision.layer);
      const event = artifact.auditEvents?.findLast(event => event.eventType === "PricingDecisionRecorded" &&
        event.details.layer === decision.layer && event.occurredAt === decision.decidedAt);
      const author = eventIds.includes(event?.eventId) && identity ? identity : event?.details.actor ?? { upn: decision.decidedBy };
      const quoted = add(`${p}/quotedRol`, `${decision.layer} quoted ROL`, {
        sourceType: "UNDERWRITER_INPUT", sourceStatus: author.userId ? "CAPTURED" : "PARTIAL", unit: "ratio",
        human: humanChange(author, event?.details.beforeQuotedRol, decision.quotedRol, decision.reason),
        model: uncapturedModel(), producedAt: decision.decidedAt,
      });
      if (decision.quotedRol === undefined) add(`${p}/agreedRateOnLine`, `${decision.layer} quoted ROL`, {
        sourceType: "UNDERWRITER_INPUT", sourceStatus: "PARTIAL", unit: "ratio",
        human: humanChange(author, event?.details.beforeQuotedRol, decision.agreedRateOnLine, decision.reason), model: uncapturedModel(),
      });
      engine(`${p}/quotedPremium`, `${decision.layer} quoted premium`, "Quoted ROL * layer limit.",
        [quoted, id(`/layers/${layerIndex}/limit`)].filter(Boolean), currency);
      engine(`${p}/adequacy`, `${decision.layer} quoted adequacy`, "Quoted ROL / technical ROL.",
        [quoted, id(`/layers/${layerIndex}/technicalRateOnLine`)].filter(Boolean), "ratio");
    });
  }

  if (artifact.docType === "ExposureReconstructionResult") {
    const rowsFor = (name, finding = {}, field = "tivTotal") => (sourceRows.get(name) ?? [])
      .filter(item => item.field === field &&
        (!finding.regionCode || (item.row.regionCode ?? item.row.region?.code) === finding.regionCode) &&
        (!finding.lineOfBusiness || item.row.lineOfBusiness === finding.lineOfBusiness)).map(item => item.valueId);
    for (const field of ["currentTiv", "priorBoundTiv", "brokerStatedPriorTiv", "deltaPct"]) {
      const inputs = rowsFor(field === "priorBoundTiv" ? "prior_exposure" : "current_exposure", {},
        field === "brokerStatedPriorTiv" ? "priorPeriodTivTotal" : "tivTotal");
      engine(`/summary/${field}`, field, field === "deltaPct"
        ? "(Current TIV - prior bound TIV) / prior bound TIV." : "Value from the reconstruction's captured input records.",
      field === "deltaPct" ? [id("/summary/currentTiv"), id("/summary/priorBoundTiv")] : inputs.length ? inputs : rootInputs,
      field === "deltaPct" ? "ratio" : artifact.summary.currency);
    }
    artifact.findings.forEach((finding, index) => {
      for (const field of ["baseline", "current", "deltaPct", "brokerStated", "bound"]) {
        const prior = ["baseline", "bound"].includes(field);
        const inputs = ["R1", "R2"].includes(finding.rule)
          ? rowsFor(prior ? "prior_exposure" : "current_exposure", finding,
            finding.rule === "R1" && !prior ? "priorPeriodTivTotal" : "tivTotal") : [];
        engine(`/findings/${index}/${field}`, `${finding.title}: ${field}`,
          field === "deltaPct" ? "(Current - baseline) / baseline." : `Captured ${field} used by reconstruction rule ${finding.rule}.`,
          field === "deltaPct" ? [id(`/findings/${index}/baseline`), id(`/findings/${index}/current`)] : inputs.length ? inputs : rootInputs,
          field === "deltaPct" ? "ratio" : finding.currency);
      }
    });
  }

  if (artifact.docType === "TermsDraft") {
    const library = sources.clauseLibrary;
    artifact.clauses.forEach((clause, index) => {
      const approved = library?.clauses?.find(item => item.clauseId === clause.clauseId && item.version === clause.version);
      const resolution = artifact.referralResolutions?.find(item => item.toClauseId === clause.clauseId);
      add(`/clauses/${index}`, `${clause.clauseId} v${clause.version}: ${clause.title}`, {
        sourceType: approved ? "CONFIG" : null,
        sourceStatus: approved ? "PARTIAL" : "NOT_CAPTURED",
        source: { ...(library ? { recordId: `${library.id}/${clause.clauseId}@${clause.version}` } : {}),
          ...(library?.approvalRef ? { approvalRef: library.approvalRef } : {}),
          ...(approved?.approvedBy ? { approvedBy: approved.approvedBy } : {}),
          description: resolution?.reason ?? (clause.source === "mandatory_added" ? "Required by the pinned mandatory-clause rules."
            : clause.replaces ? `Replaces ${clause.replaces}.` : `Clause selection recorded as ${clause.source ?? "not captured"}.`),
          inputs: rootInputs },
        human: resolution ? humanChange(resolution.resolvedBy, resolution.fromClauseId, clause.clauseId, resolution.reason) : null,
      });
    });
  }
  return [...values.values()];
}

export function normalizeTrailEvent(event, { identity, runId, legacy = false, governance = [], valueIds = [], producer } = {}) {
  const details = event.payload ?? event.details ?? {};
  const login = details.decidedBy ?? details.resolvedBy ?? details.releasedBy;
  const recordedHuman = typeof login === "string" ? { userId: details.decidedByUserId,
    ...(login.includes("@") ? { upn: login } : { userId: details.decidedByUserId ?? login }) } : login;
  const human = identity ?? details.authenticatedActor ?? details.actor ??
    (event.actor?.type === "user" ? event.actor : null) ?? recordedHuman ?? details.user;
  const isHuman = event.actor?.type === "user" || event.agent?.name === "Atlas Workbench" || Boolean(human);
  const agentName = typeof event.agent === "string" ? event.agent : event.actor?.agent ?? event.agent?.name ?? producer?.name;
  const actor = isHuman ? capturedActor(human ?? { userId: event.actor?.userId })
    : { type: event.actor?.type === "agent" || agentName ? "Agent" : "System", name: agentName ?? event.actor?.name ?? null,
      userId: null, upn: null, roles: [] };
  return {
    eventId: event.eventId, runId: runId ?? details.submissionId ?? event.requestId ?? event.correlationId ?? event.treatyId,
    occurredAt: event.timestamp ?? event.occurredAt,
    actor, action: event.type ?? event.eventType,
    objectId: event.findingId ?? event.clauseId ?? details.field ?? details.layer ?? details.clauseId ?? details.escalationKey ??
      details.draftId ?? event.draftId ?? details.resultId ?? event.resultId ?? null,
    before: details.before ?? details.beforeQuotedRol ?? details.oldStatus ?? details.fromClauseId ?? null,
    after: (event.type ?? event.eventType) === "PricingDecisionRecorded" && details.decision
      ? { decision: details.decision, quotedRol: details.afterQuotedRol, technicalRol: details.technicalRol }
      : details.after ?? details.afterQuotedRol ?? details.newStatus ?? details.toClauseId ?? details,
    reason: text(details.reason ?? details.comment ?? details.decision?.comment),
    model: details.executedModel ?? uncapturedModel(),
    governance, valueIds, legacy,
  };
}
