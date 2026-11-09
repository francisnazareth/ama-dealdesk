import { randomUUID } from "node:crypto";

const ACTIONS = new Set([
  "ACCEPT_RECOMMENDATION",
  "EDIT",
  "REJECT",
]);

const SEED_INPUT_HASHES = {
  "catmodel-TR-2027-RMV-001-intake-v1":
    "sha256:90cc19b0ab3ba6e98d4fa730547d39a3a5324ea9fef9c3d8157b034b8f7aa7fc",
  "losshistory-TR-2027-RMV-001-intake-v1":
    "sha256:f85bd50c858ed07d3bb9dfe0733b7413afa0c2282eda00f1d1fb2c1194c48f0a",
  "catmodel-TR-2026-RMV-001-pricing":
    "sha256:866888c9db202e13eeb6caaddd5542d1aec768e0013f910408702bf8f6fbbbaa",
  "terms-TR-2026-RMV-001":
    "sha256:e9abda138359132a1fe71163382999f123d093a3bdf9b70fc73e535e09d74227",
  "terms-TR-2027-RMV-001-intake-v1":
    "sha256:b82e43fef54291e9094feb7ba48ec5f54c97efdcc05a14a9efe6f14a10228df9",
};

function seedInputRef(id) {
  const contentHash = SEED_INPUT_HASHES[id];
  if (!contentHash) {
    throw new TypeError(`The JSON demo provider has no approved source hash for ${id}.`);
  }
  return { id, contentHash };
}

export function materializeTechnicalPricingResult(
  request,
  expected,
  completedAt = new Date().toISOString(),
) {
  if (
    expected?.docType !== "TestExpectations" ||
    expected.treatyId !== request.treatyId
  ) {
    throw new TypeError("The pricing oracle does not match the requested treaty.");
  }
  const resultScope = request.submissionId ?? request.treatyId;
  const resultId = `pricing-result-${resultScope}-v1`;
  const assumptionsVersion = request.pricingAssumptionsRef.split("-v").at(-1);
  const auditEvent = (eventType, details = {}) => ({
    eventId: `pricing-${eventType}-${request.requestId}`,
    eventType,
    occurredAt: completedAt,
    correlationId: request.correlationId,
    treatyId: request.treatyId,
    requestId: request.requestId,
    agentVersion: "1.0.0",
    engineVersion: expected.engineVersion,
    assumptionsVersion,
    details,
  });
  const narrative = [
    "Deterministic technical pricing recommendation; underwriter review is required.",
    ...expected.layers.map(
      (layer) =>
        `${layer.layer}: ${layer.recommendation}; technical premium EUR ${layer.technicalPremium}; ` +
        `technical ROL ${layer.technicalRateOnLine.toFixed(4)}; proposed ROL ` +
        `${layer.proposedRateOnLine.toFixed(4)}; adequacy ${layer.adequacyRatio.toFixed(4)}.`,
    ),
    `Programme technical premium EUR ${expected.programme.technicalPremium}; proposed premium ` +
      `EUR ${expected.programme.proposedPremium}; adequacy ` +
      `${expected.programme.adequacyRatio.toFixed(4)}.`,
  ].join("\n");
  return {
    id: resultId,
    docType: "TechnicalPricingResult",
    partitionKey: request.treatyLineageId,
    treatyId: request.treatyId,
    underwritingYear: request.underwritingYear,
    schemaVersion: "1.0.0",
    requestId: request.requestId,
    resultId,
    resultVersion: 1,
    correlationId: request.correlationId,
    status: "PRICED",
    createdAt: request.createdAt,
    completedAt,
    engineVersion: expected.engineVersion,
    assumptionsVersion,
    supersedesResultId: null,
    inputRefs: {
      terms: seedInputRef(request.treatyTermsRef),
      catModel: seedInputRef(request.catModelResultsRef),
      lossHistory: seedInputRef(request.lossHistoryRef),
      priorTerms: seedInputRef(request.priorTreatyTermsRef),
      priorCatModel: seedInputRef(request.priorCatModelResultsRef),
    },
    development: expected.development,
    eventsUsed: expected.eventsUsed,
    exposureAdjustments: expected.exposureAdjustments,
    layers: expected.layers,
    programme: expected.programme,
    rateChangeVsPrior: expected.rateChangeVsPrior,
    sensitivities: expected.sensitivities,
    flags: expected.expectedFlags,
    narrative,
    underwriterDecision: null,
    auditEvents: [
      auditEvent("PricingRequested"),
      auditEvent("PricingCompleted"),
      auditEvent("PricingNarrativeGenerated", { numericGuardFallback: false }),
    ],
    provenance: {
      agentVersion: "1.0.0",
      engineVersion: expected.engineVersion,
      assumptionsVersion,
      narrative: {
        llmDeployment: "gpt-4.1-pricing-swn",
        promptVersion: "pricing-narrative-v1",
      },
      timestamps: {
        requestedAt: request.createdAt,
        completedAt,
      },
    },
  };
}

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
  const submissionId = template.submissionId ?? result.submissionId;
  const requestScope = submissionId ?? result.treatyId;
  const requestId = submissionId
    ? `tdr-${requestScope}-v${result.resultVersion}`
    : template.requestId ?? `tdr-${requestScope}-v${result.resultVersion}`;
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
    submissionId,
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
