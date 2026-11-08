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
  const requestId = `pricing-${result.treatyId}-v${result.resultVersion}`;
  return {
    id: requestId,
    docType: "TechnicalPricingRequest",
    partitionKey: result.treatyId,
    schemaVersion: "1.0.0",
    requestId,
    treatyId: result.treatyId,
    exposureReconstructionResultRef: result.resultId,
    createdAt,
    status: "PENDING_IMPLEMENTATION",
    context: {
      currentTiv: result.summary.currentTiv,
      priorBoundTiv: result.summary.priorBoundTiv,
      exposureDeltaPct: result.summary.deltaPct,
      layerChanges: result.findings
        .filter((finding) => finding.rule === "R6")
        .map((finding) => finding.title),
      rateOnLineContext: result.findings
        .filter((finding) => finding.rule === "R9")
        .map((finding) => ({
          findingId: finding.findingId,
          title: finding.title,
          baseline: finding.baseline,
          current: finding.current,
          deltaPct: finding.deltaPct,
        })),
    },
  };
}
