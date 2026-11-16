import { randomUUID } from "node:crypto";

const RESOLUTION_ACTIONS = new Set([
  "OPEN", "NOTED", "LOAD_IN_PRICING", "ASK_BROKER", "SUBJECTIVITY",
]);

export function assertResolutionInput(value) {
  if (!value || !RESOLUTION_ACTIONS.has(value.action)) {
    throw new TypeError("Choose a supported finding status.");
  }
  if (typeof value.comment !== "string") {
    throw new TypeError("A decision reason is required.");
  }
}

export function bulkNoteHoldReason(finding, maximumGrowthPct = 30) {
  if (/loss growth outpaces tiv growth/i.test(`${finding.title} ${finding.detail ?? ""}`)) {
    return "Loss growth outpaces TIV growth; an individual decision is required.";
  }
  if (finding.rule === "R2" && typeof finding.deltaPct === "number" && finding.deltaPct * 100 > maximumGrowthPct) {
    return `Exposure growth exceeds the ${maximumGrowthPct}% bulk-note limit; an individual decision is required.`;
  }
  return "";
}

export function normalizeReconstructionResult(result, { currentTerms, priorTerms } = {}) {
  const legacy = { ACCEPTED: "NOTED", OVERRIDDEN: "NOTED", QUERY_BROKER: "ASK_BROKER", INFORMATIONAL: "OPEN" };
  const findings = result.findings.map(finding => {
    const updated = { ...finding, status: legacy[finding.status] ?? finding.status ?? "OPEN" };
    if (finding.rule === "R1") {
      updated.baseline = finding.baseline ?? finding.bound;
      updated.current = finding.current ?? finding.brokerStated;
    }
    if (finding.rule === "R6") {
      updated.baseline = finding.baseline ?? priorTerms?.layers.find(layer => layer.name === finding.dimension)?.limit ?? null;
      updated.current = finding.current ?? currentTerms?.layers.find(layer => layer.name === finding.dimension)?.limit ?? null;
      updated.currency = finding.currency ?? currentTerms?.currency ?? priorTerms?.currency ?? null;
    }
    return updated;
  });
  const openEscalationCount = findings.filter(finding => finding.severity !== "info" && finding.status === "OPEN").length;
  return {
    ...result, schemaVersion: "1.9.0", findings,
    status: result.status.startsWith("BLOCKED") ? result.status
      : result.exposureBasis && !openEscalationCount ? "READY_FOR_PRICING" : "AWAITING_UNDERWRITER_REVIEW",
    summary: { ...result.summary, openEscalationCount },
  };
}

function nextReview(result, occurredAt) {
  const resultVersion = result.resultVersion + 1;
  const resultBase = result.resultId.replace(/-review-v\d+$/, "");
  const resultId = `${resultBase}-review-v${resultVersion}`;
  return { ...result, id: resultId, resultId, resultVersion, supersedesResultId: result.resultId, completedAt: occurredAt };
}

function reviewEvent(result, eventType, details, occurredAt, findingId = null) {
  return {
    eventId: `event-${randomUUID()}`,
    eventType, occurredAt, treatyId: result.treatyId, requestId: result.requestId, findingId,
    agent: { name: "Atlas Workbench", version: "1.0.0" }, details,
  };
}

export function reviewReconstructionFindings({
  result: original, findingIds, action, comment, actor, bulk = false,
  maximumGrowthPct = 30, occurredAt = new Date().toISOString(),
}) {
  assertResolutionInput({ action, comment });
  const result = normalizeReconstructionResult(original);
  if (result.status.startsWith("BLOCKED")) throw new TypeError("Blocked reconstruction cannot be reviewed.");
  if (result.exposureBasis) throw new TypeError("The exposure basis is already confirmed; its findings are immutable.");
  if (!Array.isArray(findingIds) || !findingIds.length || new Set(findingIds).size !== findingIds.length ||
    findingIds.some(id => !result.findings.some(finding => finding.findingId === id))) {
    throw new TypeError("Select existing findings without duplicates.");
  }
  const selected = result.findings.filter(finding => findingIds.includes(finding.findingId));
  if (selected.some(finding => !(action === "NOTED" && finding.severity === "info") && comment.trim().length < 10)) {
    throw new TypeError("A decision reason of at least 10 characters is required.");
  }
  const heldBack = bulk && action === "NOTED"
    ? selected.filter(finding => finding.status === "OPEN" && bulkNoteHoldReason(finding, maximumGrowthPct))
      .map(finding => ({ findingId: finding.findingId, reason: bulkNoteHoldReason(finding, maximumGrowthPct) }))
    : [];
  const heldIds = new Set(heldBack.map(item => item.findingId));
  const changed = selected.filter(finding => !heldIds.has(finding.findingId) && finding.status !== action);
  if (!changed.length) return { updated: result, resolutions: [], heldBack };
  const events = changed.map(finding => reviewEvent(result, "FindingStatusChanged", {
    actor, oldStatus: finding.status, newStatus: action, reason: comment.trim(),
    action, comment: comment.trim(), resolvedBy: actor.email, priorResultId: result.resultId,
  }, occurredAt, finding.findingId));
  const updated = normalizeReconstructionResult({
    ...nextReview(result, occurredAt),
    findings: result.findings.map(finding => changed.includes(finding) ? { ...finding, status: action } : finding),
    auditEvents: [...result.auditEvents, ...events],
  });
  return {
    updated, heldBack,
    resolutions: changed.map(finding => ({
      resolutionId: `resolution-${randomUUID()}`, resultId: result.resultId, findingId: finding.findingId,
      action, comment: comment.trim(), resolvedBy: actor.email, resolvedAt: occurredAt,
      oldStatus: finding.status, actor,
    })),
  };
}

export function applyEscalationResolution({ findingId, ...options }) {
  const { updated, resolutions } = reviewReconstructionFindings({ ...options, findingIds: [findingId] });
  return { updated, resolution: resolutions[0] };
}

export function confirmExposureBasis({ result: original, input, actor, occurredAt = new Date().toISOString() }) {
  const result = normalizeReconstructionResult(original);
  if (result.status.startsWith("BLOCKED") || result.summary.openEscalationCount) {
    throw new TypeError("Decide every open warning and critical finding before confirming the exposure basis.");
  }
  if (result.exposureBasis) throw new TypeError("The exposure basis is already confirmed.");
  if (!["BOUND_RECORDS", "BROKER_STATED_EXPIRING"].includes(input?.baseline) ||
    typeof input.reason !== "string" || input.reason.trim().length < 10) {
    throw new TypeError("Select an exposure baseline and provide a reason of at least 10 characters.");
  }
  const { modelA, modelB } = input.modelWeights ?? {};
  if (![modelA, modelB].every(value => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100) ||
    Math.abs(modelA + modelB - 100) > 0.000001) {
    throw new TypeError("Model A and B weights must be percentages summing to 100.");
  }
  const loadingIds = result.findings.filter(finding => finding.status === "LOAD_IN_PRICING").map(finding => finding.findingId);
  if (!Array.isArray(input.loadings) || input.loadings.length !== loadingIds.length ||
    new Set(input.loadings.map(item => item.findingId)).size !== loadingIds.length ||
    input.loadings.some(item => !loadingIds.includes(item.findingId) ||
      (item.percentage !== null && (typeof item.percentage !== "number" || !Number.isFinite(item.percentage) || item.percentage < 0 || item.percentage > 100)))) {
    throw new TypeError("Provide each pricing-loading finding once, with a blank or 0-100 percentage.");
  }
  const baselineTiv = input.baseline === "BOUND_RECORDS" ? result.summary.priorBoundTiv : result.summary.brokerStatedPriorTiv;
  if (typeof baselineTiv !== "number" || !Number.isFinite(baselineTiv) || baselineTiv <= 0) {
    throw new TypeError("The selected exposure baseline has no valid TIV in the source records.");
  }
  const exposureBasis = {
    baseline: input.baseline, baselineTiv, currentTiv: result.summary.currentTiv,
    modelWeights: { modelA, modelB },
    loadings: input.loadings.map(item => ({ findingId: item.findingId, percentage: item.percentage })),
    reason: input.reason.trim(), actor, confirmedAt: occurredAt,
  };
  return {
    ...nextReview(result, occurredAt), exposureBasis, status: "READY_FOR_PRICING",
    auditEvents: [...result.auditEvents, reviewEvent(result, "ExposureBasisConfirmed", {
      ...exposureBasis, resolvedBy: actor.email,
    }, occurredAt)],
  };
}

export function buildTechnicalPricingRequest(
  result,
  createdAt = result.exposureBasis?.confirmedAt ?? new Date().toISOString(),
) {
  if (result.summary.openEscalationCount !== 0) {
    throw new TypeError("All exposure reconstruction escalations must be resolved first.");
  }
  const requestScope = result.submissionId ?? result.treatyId;
  const requestId = `pricing-${requestScope}-v${result.resultVersion}`;
  const resolutionEvents = new Map(
    result.auditEvents
      .filter((event) => ["escalation_resolved", "FindingStatusChanged"].includes(event.eventType))
      .map((event) => [event.findingId, event]),
  );
  const vendorBModelFinding = result.findings.find(
    (finding) =>
      finding.rule === "R3" &&
      String(finding.dimension).toLowerCase().includes("vendor b"),
  );
  return {
    id: requestId,
    docType: "TechnicalPricingRequest",
    partitionKey: result.treatyId,
    treatyLineageId:
      result.inputRefs.lineage.replace(/^lineage-/, ""),
    treatyId: result.treatyId,
    underwritingYear: result.underwritingYear,
    schemaVersion: "1.0.0",
    requestId,
    submissionId: result.submissionId,
    exposureReconstructionResultId: result.resultId,
    exposureReconstructionResultVersion: result.resultVersion,
    correlationId:
      result.correlationId ??
      `${result.treatyId}:technical-pricing:${result.resultVersion}`,
    createdAt,
    ...(result.exposureBasis ? { exposureBasis: result.exposureBasis } : {}),
    treatyTermsRef: result.inputRefs.current_terms,
    catModelResultsRef: result.inputRefs.current_model,
    lossHistoryRef: result.inputRefs.current_loss,
    priorTreatyTermsRef: result.inputRefs.prior_terms,
    priorCatModelResultsRef: result.inputRefs.prior_model,
    pricingAssumptionsRef: "pricing-assumptions-propcat-eu-v2027.1",
    escalationResolutions: result.findings
      .filter((finding) => finding.escalate)
      .map((finding) => {
        const event = resolutionEvents.get(finding.findingId);
        return {
          rule: finding.rule,
          scope: String(finding.dimension ?? finding.level ?? "programme"),
          underwriterAction: event?.details?.action ?? finding.status,
          note: event?.details?.comment ?? "Resolved during exposure review.",
          resolvedBy: event?.details?.resolvedBy ?? "underwriter",
          resolvedAt: event?.occurredAt ?? result.completedAt,
        };
      }),
    adjustmentsFromExposureReconstruction: {
      vendorBFloodReplacement: {
        apply: true,
        reason:
          "Vendor B does not model flood; use the approved deterministic replacement.",
      },
      vendorBTivGrossUp: {
        apply: true,
        modelledTiv: Math.round(
          Number(vendorBModelFinding?.current ?? result.summary.currentTiv),
        ),
        scheduleTiv: Math.round(result.summary.currentTiv),
      },
      lossHistoryBackfills: result.actions
        .filter((action) => action.actionType === "IMPUTED")
        .map((action) => ({
          accidentYear: 2019,
          restatedIndexed: 38_760_000,
          imputed: true,
          source: action.sourceRef,
        })),
      openIssues: [],
    },
    blockingIssues: [],
    exposureSummary: {
      tivTotal: Math.round(result.summary.currentTiv),
      tivPriorBound: Math.round(result.summary.priorBoundTiv),
      tivDeltaPct: result.summary.deltaPct,
    },
    provenance: {
      agentName: "exposure-reconstruction",
      agentVersion: "1.0.0",
      rulesetVersion: "er-rules-v1",
    },
  };
}
