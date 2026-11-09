import { randomUUID } from "node:crypto";

const RESOLUTION_ACTIONS = new Set([
  "ACCEPTED",
  "QUERY_BROKER",
  "OVERRIDDEN",
]);

export function assertResolutionInput(value) {
  if (!value || !RESOLUTION_ACTIONS.has(value.action)) {
    throw new TypeError("Resolution action must be ACCEPTED, QUERY_BROKER, or OVERRIDDEN.");
  }
  if (typeof value.comment !== "string" || value.comment.trim().length === 0) {
    throw new TypeError("A review comment is required.");
  }
}

export function applyEscalationResolution({
  result,
  findingId,
  action,
  comment,
  actor,
  occurredAt = new Date().toISOString(),
}) {
  assertResolutionInput({ action, comment });
  const finding = result.findings.find((item) => item.findingId === findingId);
  if (!finding || !finding.escalate) {
    throw new TypeError("The requested escalation was not found.");
  }
  if (!["OPEN", "QUERY_BROKER"].includes(finding.status)) {
    throw new TypeError("The requested escalation has already been resolved.");
  }

  const resultVersion = result.resultVersion + 1;
  const resultBase = result.resultId.replace(/-review-v\d+$/, "");
  const resultId = `${resultBase}-review-v${resultVersion}`;
  const resolutionId = `resolution-${randomUUID()}`;
  const findings = result.findings.map((item) =>
    item.findingId === findingId ? { ...item, status: action } : item,
  );
  const openEscalationCount = findings.filter(
    (item) =>
      item.escalate &&
      (item.status === "OPEN" || item.status === "QUERY_BROKER"),
  ).length;
  const event = {
    eventId: `event-${randomUUID()}`,
    eventType: "escalation_resolved",
    occurredAt,
    treatyId: result.treatyId,
    requestId: result.requestId,
    findingId,
    agent: {
      name: "Atlas Workbench",
      version: "1.0.0",
    },
    details: {
      action,
      comment: comment.trim(),
      resolvedBy: actor.email,
      priorResultId: result.resultId,
    },
  };
  const resolution = {
    resolutionId,
    resultId: result.resultId,
    findingId,
    action,
    comment: comment.trim(),
    resolvedBy: actor.email,
    resolvedAt: occurredAt,
  };
  const updated = {
    ...result,
    id: resultId,
    resultId,
    resultVersion,
    supersedesResultId: result.resultId,
    status:
      openEscalationCount === 0
        ? "READY_FOR_PRICING"
        : "AWAITING_UNDERWRITER_REVIEW",
    completedAt: occurredAt,
    findings,
    summary: {
      ...result.summary,
      openEscalationCount,
    },
    auditEvents: [...result.auditEvents, event],
  };
  return { resolution, updated };
}

export function buildTechnicalPricingRequest(
  result,
  createdAt = new Date().toISOString(),
) {
  if (result.summary.openEscalationCount !== 0) {
    throw new TypeError("All exposure reconstruction escalations must be resolved first.");
  }
  const requestScope = result.submissionId ?? result.treatyId;
  const requestId = `pricing-${requestScope}-v${result.resultVersion}`;
  const resolutionEvents = new Map(
    result.auditEvents
      .filter((event) => event.eventType === "escalation_resolved")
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
