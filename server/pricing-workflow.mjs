import { randomUUID } from "node:crypto";

const ACTIONS = new Set([
  "ACCEPT_RECOMMENDATION",
  "EDIT",
  "REJECT",
]);

export function assertLayerDecision(value) {
  if (!value || !ACTIONS.has(value.action)) {
    throw new TypeError(
      "Layer action must be ACCEPT_RECOMMENDATION, EDIT, or REJECT.",
    );
  }
  if (typeof value.reason !== "string" || value.reason.trim().length === 0) {
    throw new TypeError("A decision reason is required.");
  }
  if (
    value.action === "EDIT" &&
    (typeof value.rateOnLine !== "number" || value.rateOnLine <= 0)
  ) {
    throw new TypeError("EDIT requires a positive rate-on-line.");
  }
}

function recommendedRate(layer) {
  return layer.recommendation === "COUNTER_OFFER"
    ? layer.counterOfferRateOnLine
    : layer.proposedRateOnLine;
}

export function recordLayerDecision({
  result,
  layerName,
  decision,
  actor,
  occurredAt = new Date().toISOString(),
}) {
  assertLayerDecision(decision);
  if (result.status !== "PRICED") {
    throw new TypeError("Layer decisions require a PRICED result.");
  }
  const layer = result.layers.find((item) => item.layer === layerName);
  if (!layer) throw new TypeError("The requested pricing layer was not found.");
  const currentDecisions = result.underwriterDecision?.layers ?? [];
  if (currentDecisions.some((item) => item.layer === layerName)) {
    throw new TypeError("This pricing layer already has a decision.");
  }

  const agreedRateOnLine =
    decision.action === "EDIT"
      ? decision.rateOnLine
      : decision.action === "ACCEPT_RECOMMENDATION"
        ? recommendedRate(layer)
        : null;
  const recorded = {
    decisionId: `pricing-decision-${randomUUID()}`,
    layer: layerName,
    action: decision.action,
    agreedRateOnLine,
    reason: decision.reason.trim(),
    decidedBy: actor.email,
    decidedAt: occurredAt,
  };
  const decisions = [...currentDecisions, recorded];
  const complete = decisions.length === result.layers.length;
  const resultVersion = (result.resultVersion ?? 1) + 1;
  const resultBase = result.resultId.replace(/-decision-v\d+$/, "");
  const resultId = `${resultBase}-decision-v${resultVersion}`;
  const event = {
    eventId: `pricing-event-${randomUUID()}`,
    eventType: "LayerDecisionRecorded",
    occurredAt,
    correlationId: result.correlationId,
    treatyId: result.treatyId,
    requestId: result.requestId,
    resultId,
    agentVersion: result.provenance.agentVersion,
    engineVersion: result.engineVersion,
    assumptionsVersion: result.assumptionsVersion,
    details: {
      layer: layerName,
      action: decision.action,
      agreedRateOnLine,
      decidedBy: actor.email,
      reason: decision.reason.trim(),
    },
  };
  return {
    recorded,
    updated: {
      ...result,
      id: resultId,
      resultId,
      resultVersion,
      supersedesResultId: result.resultId,
      underwriterDecision: {
        status: complete ? "COMPLETE" : "IN_PROGRESS",
        layers: decisions,
        completedAt: complete ? occurredAt : null,
      },
      auditEvents: [...(result.auditEvents ?? []), event],
    },
    complete,
  };
}

export function buildTermsDraftingRequest(
  result,
  createdAt = new Date().toISOString(),
  template = {},
) {
  const decisions = result.underwriterDecision?.layers ?? [];
  if (
    result.underwriterDecision?.status !== "COMPLETE" ||
    decisions.length !== result.layers.length
  ) {
    throw new TypeError(
      "Every pricing layer requires an underwriter decision before Terms Drafting.",
    );
  }
  if (decisions.some((decision) => decision.agreedRateOnLine === null)) {
    throw new TypeError(
      "Every pricing layer requires an agreed ROL before Terms Drafting.",
    );
  }
  const requestId =
    template.requestId ?? `tdr-${result.treatyId}-v${result.resultVersion}`;
  return {
    ...template,
    id: requestId,
    docType: "TermsDraftingRequest",
    partitionKey: result.partitionKey,
    treatyLineageId: template.treatyLineageId ?? result.partitionKey,
    treatyId: result.treatyId,
    underwritingYear: template.underwritingYear ?? result.underwritingYear,
    schemaVersion: "1.0.0",
    requestId,
    submissionId: template.submissionId ?? result.submissionId,
    technicalPricingResultId: result.resultId,
    correlationId: result.correlationId,
    createdAt,
    treatyTermsRef:
      template.treatyTermsRef ?? result.inputRefs?.terms?.id,
    clauseLibraryRef:
      template.clauseLibraryRef ?? "clause-library-propcat-v2026.4",
    draftingRulesRef:
      template.draftingRulesRef ?? "drafting-rules-propcat-v2026.4",
    slipClauseReferences: template.slipClauseReferences ?? [],
    slipClauseParameters: template.slipClauseParameters ?? {},
    layerDecisions: result.layers.map((layer) => {
      const decision = decisions.find((item) => item.layer === layer.layer);
      return {
        layer: layer.layer,
        proposedRateOnLine: layer.proposedRateOnLine,
        technicalRateOnLine: layer.technicalRateOnLine,
        recommendation: layer.recommendation,
        counterOfferRateOnLine: layer.counterOfferRateOnLine,
        underwriterAction: decision.action,
        agreedRateOnLine: decision.agreedRateOnLine,
        reason: decision.reason,
        decidedBy: decision.decidedBy,
        decidedAt: decision.decidedAt,
      };
    }),
    openIssues:
      template.openIssues ??
      result.flags
        .filter((flag) => flag.flag === "data_quality_load")
        .map((flag) => flag.issue),
    imputedAccidentYears:
      template.imputedAccidentYears ??
      result.eventsUsed
        .filter((event) => event.imputed)
        .map((event) => event.accidentYear),
    ourProposedWrittenLinePct:
      template.ourProposedWrittenLinePct ?? 0,
    output:
      template.output ?? {
        fileName: `${result.treatyId} - Draft Contract Wording.docx`,
        redlineBaseline: "broker_slip",
        author: "Atlas Terms Drafting Agent",
      },
    provenance: {
      agentName: "technical-pricing",
      agentVersion: result.provenance.agentVersion,
      engineVersion: result.engineVersion,
      assumptionsVersion: result.assumptionsVersion,
    },
  };
}

export function termsDraftingAuditEvent(
  result,
  request,
  occurredAt = request.createdAt,
) {
  return {
    eventId: `pricing-event-${randomUUID()}`,
    eventType: "TermsDraftingRequested",
    occurredAt,
    correlationId: result.correlationId,
    treatyId: result.treatyId,
    requestId: result.requestId,
    resultId: result.resultId,
    agentVersion: result.provenance.agentVersion,
    engineVersion: result.engineVersion,
    assumptionsVersion: result.assumptionsVersion,
    details: {
      termsDraftingRequestId: request.requestId,
      nextAgent: "terms-drafting",
    },
  };
}
