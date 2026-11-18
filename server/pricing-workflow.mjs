import { randomUUID } from "node:crypto";
import { RATE_AUTHORITY_RATIO } from "./terms-workflow.mjs";

const ACTIONS = new Set([
  "ACCEPT_RECOMMENDATION",
  "EDIT",
  "REJECT",
]);

export function validateProgrammeParticipation(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
    Object.keys(input).some(key => !["ourLinePct", "placementRole"].includes(key)) ||
    typeof input.ourLinePct !== "number" || !Number.isFinite(input.ourLinePct) ||
    input.ourLinePct <= 0 || input.ourLinePct > 1 || !["Lead", "Follow"].includes(input.placementRole)) {
    throw new TypeError("Our line must be greater than 0% and no more than 100%, with Lead or Follow selected.");
  }
}

function participationRecord(input, actor, occurredAt) {
  validateProgrammeParticipation(input);
  if (!actor.userId || !actor.upn || !actor.displayName || !Array.isArray(actor.roles)) {
    throw new TypeError("Programme participation requires the authenticated user's identity.");
  }
  return { ...input, decidedBy: { userId: actor.userId, upn: actor.upn, displayName: actor.displayName, roles: actor.roles },
    decidedAt: occurredAt };
}

export function recordProgrammeParticipation({ result, input, actor, occurredAt = new Date().toISOString() }) {
  if (result.status !== "PRICED") throw new TypeError("Programme participation requires a PRICED result.");
  const participation = participationRecord(input, actor, occurredAt);
  if (result.programmeParticipation?.ourLinePct === input.ourLinePct &&
    result.programmeParticipation.placementRole === input.placementRole) return { updated: result, unchanged: true };
  const resultVersion = (result.resultVersion ?? 1) + 1;
  const resultId = `${result.resultId.replace(/-decision-v\d+$/, "")}-decision-v${resultVersion}`;
  return { unchanged: false, updated: {
    ...result, schemaVersion: "1.12.0", id: resultId, resultId, resultVersion, supersedesResultId: result.resultId,
    programmeParticipation: participation,
    auditEvents: [...(result.auditEvents ?? []), {
      eventId: `pricing-event-${randomUUID()}`, eventType: "ProgrammeParticipationRecorded", occurredAt,
      correlationId: result.correlationId, treatyId: result.treatyId, requestId: result.requestId, resultId,
      agentVersion: result.provenance.agentVersion, engineVersion: result.engineVersion, assumptionsVersion: result.assumptionsVersion,
      details: { programmeParticipation: participation, decidedBy: actor.upn, reason: "Underwriter confirmed programme participation." },
    }],
  } };
}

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
  if (value && Object.hasOwn(value, "decision")) {
    if (!["ACCEPT_BROKER_TERMS", "COUNTER_OFFER", "DECLINE"].includes(value.decision)) {
      throw new TypeError("Decision must be ACCEPT_BROKER_TERMS, COUNTER_OFFER, or DECLINE.");
    }
    if (typeof value.quotedRol !== "number" || !Number.isFinite(value.quotedRol) || value.quotedRol <= 0) {
      throw new TypeError("Your quoted rate must be a positive finite rate-on-line.");
    }
    if (typeof value.reason !== "string" || !value.reason.trim()) throw new TypeError("A decision reason is required.");
    return;
  }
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
    (typeof value.rateOnLine !== "number" || !Number.isFinite(value.rateOnLine) || value.rateOnLine <= 0)
  ) {
    throw new TypeError("EDIT requires a positive rate-on-line.");
  }
}

function recommendedRate(layer) {
  return layer.recommendation === "COUNTER_OFFER" && layer.counterOfferRateOnLine > 0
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
  if (![layer.limit, layer.proposedRateOnLine, layer.technicalRateOnLine].every(value =>
    typeof value === "number" && Number.isFinite(value) && value > 0)) {
    throw new TypeError("The pricing layer requires a positive limit, broker rate and technical rate.");
  }
  const quotedRol = decision.decision ? decision.quotedRol :
    decision.action === "EDIT"
      ? decision.rateOnLine
      : recommendedRate(layer);
  if (!Number.isFinite(quotedRol) || quotedRol <= 0) throw new TypeError("The engine suggestion has no positive rate-on-line.");
  const outcome = decision.decision ?? (decision.action === "REJECT" ? "DECLINE" :
    quotedRol === layer.proposedRateOnLine ? "ACCEPT_BROKER_TERMS" : "COUNTER_OFFER");
  if (outcome === "ACCEPT_BROKER_TERMS" && quotedRol !== layer.proposedRateOnLine) {
    throw new TypeError("Accepting broker terms requires the broker's rate.");
  }
  const adequacy = quotedRol / layer.technicalRateOnLine;
  const reason = decision.reason.trim();
  const previous = currentDecisions.find(item => item.layer === layerName);
  if (decision.programmeParticipation) validateProgrammeParticipation(decision.programmeParticipation);
  const sameParticipation = !decision.programmeParticipation ||
    (result.programmeParticipation?.ourLinePct === decision.programmeParticipation.ourLinePct &&
      result.programmeParticipation.placementRole === decision.programmeParticipation.placementRole);
  if (previous?.quotedRol === quotedRol && previous.decision === outcome && previous.reason === reason &&
      previous.decidedBy === actor.email && sameParticipation) {
    return { recorded: previous, updated: result, complete: result.underwriterDecision.status === "COMPLETE",
      termsReady: ["COMPLETE", "ESCALATED"].includes(result.underwriterDecision.status), unchanged: true };
  }
  if (result.termsDraftingRequestRef) throw new TypeError("Terms review has already started; these pricing decisions are locked.");
  const escalated = outcome !== "DECLINE" && quotedRol < layer.technicalRateOnLine * RATE_AUTHORITY_RATIO;
  const recorded = {
    decisionId: `pricing-decision-${randomUUID()}`,
    layer: layerName,
    action: outcome === "DECLINE" ? "REJECT" : quotedRol === recommendedRate(layer) ? "ACCEPT_RECOMMENDATION" : "EDIT",
    agreedRateOnLine: outcome === "DECLINE" ? null : quotedRol,
    brokerRol: layer.proposedRateOnLine,
    technicalRol: layer.technicalRateOnLine,
    engineCounterOfferRol: layer.counterOfferRateOnLine,
    quotedRol,
    quotedPremium: quotedRol * layer.limit,
    adequacy,
    decision: outcome,
    status: escalated ? "ESCALATED" : "CONFIRMED",
    reason,
    decidedBy: actor.email,
    decidedAt: occurredAt,
  };
  const decisions = [...currentDecisions.filter(item => item.layer !== layerName), recorded];
  const allReviewed = result.layers.every(item => decisions.some(entry => entry.layer === item.layer));
  const declined = decisions.some(item => item.decision === "DECLINE" || item.action === "REJECT");
  const needsApproval = decisions.some(item => item.status === "ESCALATED");
  const termsReady = allReviewed && !declined;
  const complete = termsReady && !needsApproval;
  const totalQuotedPremium = decisions.filter(item => item.decision !== "DECLINE" && item.action !== "REJECT").reduce((total, item) => total + (item.quotedPremium ??
    (item.agreedRateOnLine ?? 0) * result.layers.find(layer => layer.layer === item.layer).limit), 0);
  const totalTechnicalPremium = result.layers.reduce((total, item) => total + item.technicalPremium, 0);
  if (!Number.isFinite(totalQuotedPremium) || !Number.isFinite(totalTechnicalPremium) || totalTechnicalPremium <= 0) {
    throw new TypeError("The quote requires finite premiums and a positive programme technical premium.");
  }
  const resultVersion = (result.resultVersion ?? 1) + 1;
  const resultBase = result.resultId.replace(/-decision-v\d+$/, "");
  const resultId = `${resultBase}-decision-v${resultVersion}`;
  const participation = decision.programmeParticipation
    ? participationRecord(decision.programmeParticipation, actor, occurredAt) : result.programmeParticipation;
  const event = {
    eventId: `pricing-event-${randomUUID()}`,
    eventType: "PricingDecisionRecorded",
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
      action: recorded.action,
      agreedRateOnLine: recorded.agreedRateOnLine,
      beforeQuotedRol: previous?.quotedRol ?? previous?.agreedRateOnLine ?? null,
      afterQuotedRol: quotedRol,
      brokerRol: recorded.brokerRol,
      technicalRol: recorded.technicalRol,
      adequacy,
      decision: outcome,
      decidedBy: actor.email,
      reason,
      ...(participation ? { programmeParticipation: participation } : {}),
    },
  };
  return {
    recorded,
    updated: {
      ...result,
      ...(participation ? { schemaVersion: "1.12.0" } : {}),
      id: resultId,
      resultId,
      resultVersion,
      supersedesResultId: result.resultId,
      ...(participation ? { programmeParticipation: participation } : {}),
      underwriterDecision: {
        status: complete ? "COMPLETE" : termsReady && needsApproval ? "ESCALATED" : "IN_PROGRESS",
        layers: decisions,
        completedAt: complete ? occurredAt : null,
        programme: {
          totalQuotedPremium, totalTechnicalPremium,
          programmeAdequacy: totalQuotedPremium / totalTechnicalPremium,
        },
      },
      auditEvents: [...(result.auditEvents ?? []), event, ...(escalated ? [{
        ...event, eventId: `pricing-event-${randomUUID()}`, eventType: "PricingEscalated",
        details: { ...event.details, rule: "rate_below_technical_authority", requiredRole: "SeniorUnderwriter" },
      }] : [])],
    },
    complete,
    termsReady,
    unchanged: false,
  };
}

export function resetPricingDecisions(result, actor, occurredAt = new Date().toISOString()) {
  if (result.status !== "PRICED") throw new TypeError("Only a priced result can be reset for rehearsal.");
  if (!result.underwriterDecision && !result.termsDraftingRequestRef) return result;
  const { termsDraftingRequestRef, ...original } = result;
  void termsDraftingRequestRef;
  const resultVersion = (result.resultVersion ?? 1) + 1;
  const resultId = `${result.resultId.replace(/-decision-v\d+$/, "")}-decision-v${resultVersion}`;
  return { ...original, id: resultId, resultId, resultVersion, supersedesResultId: result.resultId,
    underwriterDecision: null,
    auditEvents: [...(result.auditEvents ?? []), {
      eventId: `pricing-reset-${resultId}`, eventType: "PricingDecisionsReset", occurredAt,
      correlationId: result.correlationId, treatyId: result.treatyId, requestId: result.requestId, resultId,
      agentVersion: result.provenance.agentVersion, engineVersion: result.engineVersion, assumptionsVersion: result.assumptionsVersion,
      details: { decidedBy: actor.upn, action: "RESET", reason: "Demo reset: pricing decisions restored to undecided." },
    }],
  };
}

export function buildTermsDraftingRequest(
  result,
  createdAt = new Date().toISOString(),
  template = {},
) {
  const decisions = result.underwriterDecision?.layers ?? [];
  if (
    !["COMPLETE", "ESCALATED"].includes(result.underwriterDecision?.status) ||
    decisions.length !== result.layers.length
  ) {
    throw new TypeError(
      "Every pricing layer requires an underwriter decision before Terms Drafting.",
    );
  }
  if (decisions.some((decision) => decision.decision === "DECLINE" || decision.agreedRateOnLine === null)) {
    throw new TypeError(
      "Every pricing layer requires an agreed ROL before Terms Drafting.",
    );
  }
  const submissionId = template.submissionId ?? result.submissionId;
  const requestScope = submissionId ?? result.treatyId;
  const requestId = `tdr-${requestScope}-v${result.resultVersion}`;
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
        underwriterAction: decision.decision ?? decision.action,
        agreedRateOnLine: decision.quotedRol ?? decision.agreedRateOnLine,
        ...(decision.quotedPremium !== undefined ? { quotedPremium: decision.quotedPremium } : {}),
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
      result.programmeParticipation?.ourLinePct ?? template.ourProposedWrittenLinePct ?? 0,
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
