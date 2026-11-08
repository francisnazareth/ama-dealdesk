import { randomUUID } from "node:crypto";

const RESOLUTION_ACTIONS = new Set(["APPROVE", "REJECT"]);
const CATEGORY_ORDER = new Map([
  ["general", 0],
  ["catastrophe", 1],
  ["claims", 2],
  ["security", 3],
  ["regulatory", 4],
  ["exclusion", 5],
]);

export function escalationKey(escalation) {
  return [
    escalation.rule,
    escalation.layer ?? "",
    escalation.clauseId ?? "",
    escalation.parameter ?? "",
  ].join(":");
}

export function unresolvedEscalations(draft) {
  const resolved = new Set(
    (draft.approvals ?? [])
      .filter((approval) => approval.kind === "ESCALATION")
      .map((approval) => approval.escalationKey),
  );
  return draft.escalations.filter(
    (escalation) => !resolved.has(escalationKey(escalation)),
  );
}

export function assertEscalationResolution({
  escalation,
  input,
  actor,
}) {
  if (!input || !RESOLUTION_ACTIONS.has(input.action)) {
    throw new TypeError("Escalation action must be APPROVE or REJECT.");
  }
  if (typeof input.reason !== "string" || input.reason.trim().length === 0) {
    throw new TypeError("An escalation decision reason is required.");
  }
  if (
    input.action === "APPROVE" &&
    escalation.rule === "rate_below_technical_authority" &&
    actor.role !== "SeniorUnderwriter"
  ) {
    throw new TypeError(
      "A SeniorUnderwriter must approve a rate below technical authority.",
    );
  }
  if (input.action === "REJECT") {
    if (
      escalation.rule === "non_standard_clause" &&
      typeof input.alternativeClauseId !== "string"
    ) {
      throw new TypeError("Rejecting a clause requires an alternative clause.");
    }
    if (
      escalation.rule === "rate_below_technical_authority" &&
      (typeof input.rateOnLine !== "number" || input.rateOnLine <= 0)
    ) {
      throw new TypeError("Rejecting a rate referral requires a positive ROL.");
    }
  }
}

function nextDraftIdentity(draft) {
  const [major, minor] = draft.draftVersion.split(".").map(Number);
  const draftVersion = `${major}.${minor + 1}`;
  const baseId = draft.id.replace(/-v\d+(?:-\d+)?$/, "");
  return {
    id: `${baseId}-v${major}-${minor + 1}`,
    draftVersion,
    supersedesDraftId: draft.id,
  };
}

function replaceClause(draft, escalation, alternativeClauseId, clauseLibrary) {
  const alternative = clauseLibrary.clauses.find(
    (clause) => clause.clauseId === alternativeClauseId,
  );
  if (!alternative || alternative.status !== "approved" || !alternative.standard) {
    throw new TypeError("The selected alternative is not an approved standard clause.");
  }
  if (alternativeClauseId !== escalation.standardAlternative) {
    throw new TypeError("The selected clause is not the approved standard alternative.");
  }
  const categories = new Map(
    clauseLibrary.clauses.map((clause) => [clause.clauseId, clause.category]),
  );
  const clauses = draft.clauses
    .filter((clause) => clause.clauseId !== escalation.clauseId)
    .concat({
      clauseId: alternative.clauseId,
      version: alternative.version,
      source: "replacement",
      replaces: escalation.clauseId,
      title: alternative.title,
      text: alternative.text,
    })
    .sort((left, right) => {
      const category =
        (CATEGORY_ORDER.get(categories.get(left.clauseId)) ?? 99) -
        (CATEGORY_ORDER.get(categories.get(right.clauseId)) ?? 99);
      return category || left.clauseId.localeCompare(right.clauseId);
    });
  return {
    ...draft,
    clauses,
    escalations: draft.escalations.filter(
      (item) => escalationKey(item) !== escalationKey(escalation),
    ),
    automaticActions: [
      ...draft.automaticActions,
      {
        action: "non_standard_clause_replaced",
        fromClause: escalation.clauseId,
        toClause: alternative.clauseId,
        toVersion: alternative.version,
      },
    ],
    changesVsSlip: [
      ...draft.changesVsSlip,
      {
        target: `${escalation.clauseId} clause`,
        fromValue: escalation.clauseId,
        toValue: alternative.clauseId,
        basis: "Underwriter rejected the non-standard wording.",
      },
    ],
  };
}

function replaceRate(draft, escalation, rateOnLine) {
  const layers = draft.layers.map((layer) => {
    if (layer.layer !== escalation.layer) return layer;
    const depositPremium = Math.round(rateOnLine * layer.limit);
    return {
      ...layer,
      agreedRateOnLine: rateOnLine,
      agreedToTechnicalRatio: Number(
        (rateOnLine / layer.technicalRateOnLine).toFixed(4),
      ),
      depositPremium,
      adjustmentRateOfGnpi: Number(
        (depositPremium / draft.premium.gnpiEstimate).toFixed(4),
      ),
      underwriterAction: "EDIT",
    };
  });
  const layer = layers.find((item) => item.layer === escalation.layer);
  const depositPremiumTotal = layers.reduce(
    (total, item) => total + item.depositPremium,
    0,
  );
  const escalations = draft.escalations.filter(
    (item) => escalationKey(item) !== escalationKey(escalation),
  );
  if (layer.agreedToTechnicalRatio < 0.95) {
    escalations.push({
      ...escalation,
      agreed: rateOnLine,
      ratio: layer.agreedToTechnicalRatio,
    });
  }
  return {
    ...draft,
    layers,
    premium: {
      ...draft.premium,
      depositPremiumTotal,
      minimumAndDeposit: Math.round(depositPremiumTotal * 0.9),
      changePct: Number(
        (
          depositPremiumTotal / draft.premium.slipDepositPremiumTotal -
          1
        ).toFixed(4),
      ),
    },
    escalations,
    changesVsSlip: [
      ...draft.changesVsSlip.filter(
        (change) => change.target !== `${escalation.layer} rate on line`,
      ),
      {
        target: `${escalation.layer} rate on line`,
        fromValue: `${(layer.slipRateOnLine * 100).toFixed(2)}%`,
        toValue: `${(rateOnLine * 100).toFixed(2)}%`,
        basis: "Underwriter revised the rate after referral.",
      },
    ],
  };
}

export function resolveTermsEscalation({
  draft,
  escalationKey: requestedKey,
  input,
  actor,
  clauseLibrary,
  occurredAt = new Date().toISOString(),
}) {
  if (draft.status === "RELEASED") {
    throw new TypeError("A released terms draft cannot be changed.");
  }
  const escalation = draft.escalations.find(
    (item) => escalationKey(item) === requestedKey,
  );
  if (!escalation) throw new TypeError("The requested escalation was not found.");
  if (
    (draft.approvals ?? []).some(
      (approval) =>
        approval.kind === "ESCALATION" &&
        approval.escalationKey === requestedKey,
    )
  ) {
    throw new TypeError("This escalation already has a decision.");
  }
  assertEscalationResolution({ escalation, input, actor });

  let updated = draft;
  if (input.action === "REJECT") {
    updated =
      escalation.rule === "non_standard_clause"
        ? replaceClause(draft, escalation, input.alternativeClauseId, clauseLibrary)
        : replaceRate(draft, escalation, input.rateOnLine);
  }
  const identity = nextDraftIdentity(draft);
  const approval = {
    approvalId: `terms-approval-${randomUUID()}`,
    kind: "ESCALATION",
    escalationKey: requestedKey,
    action: input.action,
    reason: input.reason.trim(),
    alternativeClauseId: input.alternativeClauseId ?? null,
    rateOnLine: input.rateOnLine ?? null,
    decidedBy: actor.email,
    actorRole: actor.role,
    decidedAt: occurredAt,
  };
  updated = {
    ...updated,
    ...identity,
    approvals: [...(draft.approvals ?? []), approval],
    documentId: input.action === "REJECT" ? null : draft.documentId,
    documentHash: input.action === "REJECT" ? null : draft.documentHash,
    releasedAt: null,
  };
  const unresolved = unresolvedEscalations(updated);
  updated.status =
    unresolved.length === 0 && updated.documentId && updated.documentHash
      ? "READY_FOR_RELEASE"
      : "AWAITING_UNDERWRITER_APPROVAL";
  const event = {
    eventId: `terms-event-${randomUUID()}`,
    eventType: input.action === "REJECT"
      ? "TermsDraftRevised"
      : "TermsEscalationResolved",
    occurredAt,
    correlationId: draft.correlationId,
    treatyId: draft.treatyId,
    requestId: draft.requestId,
    draftId: updated.id,
    agentVersion: draft.provenance.agentVersion,
    clauseLibraryVersion: draft.clauseLibraryVersion,
    draftingRulesVersion: draft.draftingRulesVersion,
    details: {
      escalationKey: requestedKey,
      action: input.action,
      decidedBy: actor.email,
      reason: input.reason.trim(),
    },
  };
  return {
    updated: {
      ...updated,
      auditEvents: [...(draft.auditEvents ?? []), event],
    },
    approval,
  };
}

export function releaseTermsDraft({
  draft,
  actor,
  occurredAt = new Date().toISOString(),
}) {
  if (draft.status !== "READY_FOR_RELEASE" || unresolvedEscalations(draft).length) {
    throw new TypeError(
      "Terms cannot be released while an escalation remains unresolved.",
    );
  }
  const approval = {
    approvalId: `terms-release-${randomUUID()}`,
    kind: "RELEASE",
    action: "APPROVE",
    reason: "Approved for release to the broker by an authenticated underwriter.",
    decidedBy: actor.email,
    actorRole: actor.role,
    decidedAt: occurredAt,
  };
  const identity = nextDraftIdentity(draft);
  const updated = {
    ...draft,
    ...identity,
    status: "RELEASED",
    approvals: [...(draft.approvals ?? []), approval],
    releasedAt: occurredAt,
    auditEvents: [
      ...(draft.auditEvents ?? []),
      {
        eventId: `terms-event-${randomUUID()}`,
        eventType: "TermsReleased",
        occurredAt,
        correlationId: draft.correlationId,
        treatyId: draft.treatyId,
        requestId: draft.requestId,
        draftId: draft.id,
        agentVersion: draft.provenance.agentVersion,
        clauseLibraryVersion: draft.clauseLibraryVersion,
        draftingRulesVersion: draft.draftingRulesVersion,
        details: { releasedBy: actor.email },
      },
    ],
  };
  return { updated, approval };
}
