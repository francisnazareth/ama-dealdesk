import { createHash, randomUUID } from "node:crypto";
import contractFields from "../contracts/config/contract-fields.json" with { type: "json" };
import { getHouseStandardClause } from "./clause-library.mjs";

export const RATE_AUTHORITY_RATIO = 0.95;

const RESOLUTION_ACTIONS = new Set(["APPROVE", "REJECT"]);
const CATEGORY_ORDER = new Map([
  ["general", 0],
  ["catastrophe", 1],
  ["claims", 2],
  ["security", 3],
  ["regulatory", 4],
  ["exclusion", 5],
]);

function contractContent(draft) {
  return {
    umr: draft.umr,
    layers: draft.layers,
    premium: draft.premium,
    clauses: draft.clauses,
    subjectivities: draft.subjectivities,
    ourProposedWrittenLinePct: draft.ourProposedWrittenLinePct,
    contractFields: draft.contractFields,
  };
}

function documentIdentity(draft) {
  const documentScope = draft.id
    .replace(/^td-/, "")
    .replace(/-v\d+(?:-\d+)?$/, "");
  return {
    documentId: `terms-doc-${documentScope}-v${draft.draftVersion.replace(".", "-")}`,
    documentHash: `sha256:${createHash("sha256")
      .update(JSON.stringify(contractContent(draft)))
      .digest("hex")}`,
  };
}

export function materializeTermsDraft(
  request,
  expected,
  requestHash,
  completedAt = new Date().toISOString(),
) {
  if (
    expected?.docType !== "TermsDraft" ||
    expected.treatyId !== request.treatyId
  ) {
    throw new TypeError("The terms oracle does not match the requested treaty.");
  }
  const layers = expected.layers.map((template) => {
    const decision = request.layerDecisions.find(
      (item) => item.layer === template.layer,
    );
    if (!decision || decision.agreedRateOnLine == null) {
      throw new TypeError(`Terms Drafting is missing a decision for ${template.layer}.`);
    }
    const depositPremium = decision.quotedPremium ?? Math.round(
      template.limit * decision.agreedRateOnLine,
    );
    return {
      ...template,
      agreedRateOnLine: decision.agreedRateOnLine,
      agreedToTechnicalRatio: Number(
        (decision.agreedRateOnLine / template.technicalRateOnLine).toFixed(4),
      ),
      depositPremium,
      adjustmentRateOfGnpi: Number(
        (depositPremium / expected.premium.gnpiEstimate).toFixed(4),
      ),
      underwriterAction: decision.underwriterAction,
      reason: decision.reason || null,
    };
  });
  const depositPremiumTotal = layers.reduce(
    (total, layer) => total + layer.depositPremium,
    0,
  );
  const changesVsSlip = layers
    .filter((layer) => layer.agreedRateOnLine !== layer.slipRateOnLine)
    .map((layer) => {
      const decision = request.layerDecisions.find(
        (item) => item.layer === layer.layer,
      );
      return {
        target: `${layer.layer} rate on line`,
        fromValue: `${(layer.slipRateOnLine * 100).toFixed(2)}%`,
        toValue: `${(layer.agreedRateOnLine * 100).toFixed(2)}%`,
        basis:
          `Underwriter ${layer.underwriterAction} (${decision.decidedBy}); ` +
          `technical ROL ${(layer.technicalRateOnLine * 100).toFixed(2)}%`,
      };
    });
  const rateEscalations = layers
    .filter((layer) => layer.agreedRateOnLine < layer.technicalRateOnLine * RATE_AUTHORITY_RATIO)
    .map((layer) => ({
      rule: "rate_below_technical_authority",
      layer: layer.layer,
      agreed: layer.agreedRateOnLine,
      technical: layer.technicalRateOnLine,
      ratio: layer.agreedToTechnicalRatio,
      requiredAction: "Senior underwriter referral",
    }));
  const rateNotifications = layers
    .filter(
      (layer) =>
        layer.agreedRateOnLine >= layer.technicalRateOnLine * RATE_AUTHORITY_RATIO &&
        layer.agreedToTechnicalRatio < 1,
    )
    .map((layer) => ({
      rule: "rate_below_technical_within_authority",
      layer: layer.layer,
      ratio: layer.agreedToTechnicalRatio,
    }));
  const requestId = request.requestId;
  const draftScope = request.submissionId ?? request.treatyId;
  const draftId = `td-${draftScope}-v1`;
  const auditEvent = (eventType, details = {}) => ({
    eventId: `terms-${eventType}-${requestId}`,
    eventType,
    occurredAt: completedAt,
    correlationId: request.correlationId,
    treatyId: request.treatyId,
    requestId,
    agentVersion: "1.0.0",
    draftingRulesVersion: "2026.4",
    clauseLibraryVersion: "2026.4",
    details,
  });
  const draft = {
    id: draftId,
    docType: "TermsDraft",
    partitionKey: request.treatyLineageId,
    treatyId: request.treatyId,
    schemaVersion: "1.0.0",
    requestId,
    correlationId: request.correlationId,
    status: "AWAITING_UNDERWRITER_APPROVAL",
    draftVersion: "0.1",
    clauseLibraryVersion: "2026.4",
    draftingRulesVersion: "2026.4",
    umr: expected.umr,
    layers,
    premium: {
      depositPremiumTotal,
      slipDepositPremiumTotal: expected.premium.slipDepositPremiumTotal,
      minimumAndDeposit: Math.round(depositPremiumTotal * 0.9),
      gnpiEstimate: expected.premium.gnpiEstimate,
      changePct: Number(
        (
          depositPremiumTotal / expected.premium.slipDepositPremiumTotal -
          1
        ).toFixed(4),
      ),
    },
    clauses: expected.clauses,
    subjectivities: expected.subjectivities,
    changesVsSlip,
    automaticActions: expected.automaticActions,
    escalations: [
      ...rateEscalations,
      ...expected.escalations.filter(
        (item) => item.rule !== "rate_below_technical_authority",
      ),
    ],
    notifications: [
      ...rateNotifications,
      ...expected.notifications.filter(
        (item) => item.rule !== "rate_below_technical_within_authority",
      ),
    ],
    document: expected.document,
    documentId: null,
    documentHash: null,
    approvals: [],
    releasedAt: null,
    ourProposedWrittenLinePct: request.ourProposedWrittenLinePct,
    auditEvents: [
      auditEvent("TermsDraftingRequested"),
      auditEvent("TermsDraftCreated", { draftId }),
    ],
    provenance: {
      agentVersion: "1.0.0",
      engineVersion: "1.0.0",
      clauseLibraryId: request.clauseLibraryRef,
      draftingRulesId: request.draftingRulesRef,
      inputRefs: {
        clauseLibrary: {
          id: request.clauseLibraryRef,
          contentHash:
            "sha256:d0ebd260c9093a2cafbf3f0767f987f713d5f67db82ff256837ee7c17b7d2a22",
        },
        draftingRules: {
          id: request.draftingRulesRef,
          contentHash:
            "sha256:ec6742f60aaa893a8543b07eecb2dd45a52c975843cd56fc91993f4d2628948e",
        },
        request: { id: requestId, contentHash: requestHash },
        treatyTerms: {
          id: request.treatyTermsRef,
          contentHash:
            "sha256:b82e43fef54291e9094feb7ba48ec5f54c97efdcc05a14a9efe6f14a10228df9",
        },
      },
      llm: {
        deployment: "gpt-4.1-drafting-swn",
        promptVersion: "drafting-comments-v1",
        use: "comments_and_cover_note_only",
      },
      timestamps: {
        requestedAt: request.createdAt,
        completedAt,
      },
    },
  };
  return {
    ...draft,
    ...documentIdentity(draft),
    auditEvents: [
      ...draft.auditEvents,
      auditEvent("TermsDocumentGenerated", {
        documentId: `terms-doc-${draftScope}-v0-1`,
        documentHash: documentIdentity(draft).documentHash,
      }),
    ],
  };
}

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
    (escalation) => escalation.rule === "contract_wording_edited"
      ? !["underwriter", "legal"].every(role => (draft.approvals ?? []).some(approval =>
        approval.kind === "ESCALATION" && approval.escalationKey === escalationKey(escalation) &&
        approval.action === "APPROVE" && approval.actorRole.toLowerCase().includes(role)))
      : !resolved.has(escalationKey(escalation)),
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
    ["contract_details_edited", "contract_wording_edited"].includes(escalation.rule) &&
    input.action === "REJECT"
  ) {
    throw new TypeError("Revise this contract section in Edit mode before approving it.");
  }
  if (
    escalation.rule === "contract_wording_edited" &&
    !/underwriter|legal/i.test(actor.role ?? "")
  ) {
    throw new TypeError("Contract wording requires underwriter and Legal review.");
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
  const source = draft.clauses.find(clause => clause.clauseId === escalation.clauseId);
  const alternative = getHouseStandardClause(clauseLibrary, escalation.clauseId, source?.version);
  if (!alternative) {
    throw new TypeError("The selected alternative is not an approved standard clause.");
  }
  if (alternativeClauseId !== alternative.clauseId) {
    throw new TypeError("The selected clause is not the approved standard alternative.");
  }
  const existing = draft.clauses.find(clause => clause.clauseId === alternative.clauseId);
  if (existing && (existing.version !== alternative.version || existing.text !== alternative.text)) {
    throw new TypeError("The house standard is already selected with different wording or version.");
  }
  const categories = new Map(
    clauseLibrary.clauses.map((clause) => [clause.clauseId, clause.category]),
  );
  const clauses = draft.clauses
    .filter((clause) => clause.clauseId !== escalation.clauseId && clause.clauseId !== alternative.clauseId)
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

export function replaceWithHouseStandard({ draft, clauseId, clauseLibrary, user, reason = "Replace the broker variant with approved house-standard wording.", occurredAt = new Date().toISOString() }) {
  if (draft.status === "RELEASED") throw new TypeError("Reset this released demo draft before changing its wording.");
  const clause = draft.clauses.find(item => item.clauseId === clauseId);
  if (!clause) throw new TypeError("The clause is not selected in this draft.");
  const alternative = getHouseStandardClause(clauseLibrary, clauseId, clause.version);
  if (!alternative) throw new TypeError("No approved house-standard equivalent is configured for this clause.");
  const referral = draft.escalations.find(item => item.rule === "non_standard_clause" && item.clauseId === clauseId) ??
    { rule: "non_standard_clause", clauseId };
  let updated = replaceClause(draft, referral, alternative.clauseId, clauseLibrary);
  updated = {
    ...updated, ...nextDraftIdentity(draft),
    escalations: updated.escalations.filter(item => !(item.clauseId === clauseId &&
      ["non_standard_clause", "contract_wording_edited"].includes(item.rule))),
    referralResolutions: [...(draft.referralResolutions ?? []), {
      key: escalationKey(referral), clauseId, status: "RESOLVED_BY_STANDARD_CLAUSE",
      resolvedBy: user, resolvedAt: occurredAt, fromClauseId: clauseId,
      toClauseId: alternative.clauseId, toVersion: alternative.version,
    }],
    releasedAt: null,
  };
  updated.changesVsSlip = updated.changesVsSlip.map((item, index) => index === updated.changesVsSlip.length - 1
    ? { ...item, basis: reason } : item);
  updated.status = unresolvedEscalations(updated).length ? "AWAITING_UNDERWRITER_APPROVAL" : "READY_FOR_RELEASE";
  updated = { ...updated, ...documentIdentity(updated) };
  const event = {
    eventId: `terms-event-${randomUUID()}`, eventType: "ClauseReplacedWithStandard", occurredAt,
    correlationId: draft.correlationId, treatyId: draft.treatyId, requestId: draft.requestId, draftId: updated.id,
    agentVersion: draft.provenance.agentVersion, clauseLibraryVersion: draft.clauseLibraryVersion,
    draftingRulesVersion: draft.draftingRulesVersion,
    details: { action: "REPLACE", escalationKey: escalationKey(referral), reason,
      decidedBy: user.upn, decidedByUserId: user.userId },
  };
  return { updated: { ...updated, auditEvents: [...draft.auditEvents, event] }, alternative };
}

export function resetTermsForDemo(draft, library) {
  const restored = (draft.referralResolutions ?? []).map(resolution => {
    const clause = library?.clauses.find(item => item.clauseId === resolution.fromClauseId);
    if (!clause) throw new TypeError(`The pinned clause library cannot restore ${resolution.fromClauseId}.`);
    return { resolution, clause: { clauseId: clause.clauseId, version: clause.version,
      source: "slip", title: clause.title, text: clause.text } };
  });
  const updated = { ...draft, ...nextDraftIdentity(draft), status: "AWAITING_UNDERWRITER_APPROVAL",
    releasedAt: null, approvals: draft.approvals.filter(item => item.kind !== "RELEASE" &&
      !restored.some(({ clause }) => item.escalationKey?.includes(clause.clauseId))),
    clauses: draft.clauses.map(clause => restored.find(item => item.resolution.toClauseId === clause.clauseId)?.clause ?? clause),
    referralResolutions: [],
    escalations: [...draft.escalations, ...restored.filter(({ clause }) =>
      !draft.escalations.some(item => item.clauseId === clause.clauseId && item.rule === "non_standard_clause"))
      .map(({ clause }) => ({ rule: "non_standard_clause", clauseId: clause.clauseId, requiredAction: "Legal review required." }))],
    changesVsSlip: draft.changesVsSlip.filter(item => !restored.some(({ clause, resolution }) =>
      item.target.includes(clause.clauseId) || item.toValue.includes(resolution.toClauseId))) };
  return { ...updated, ...documentIdentity(updated) };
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
        approval.escalationKey === requestedKey &&
        (escalation.rule !== "contract_wording_edited" ||
          /legal/i.test(approval.actorRole) === /legal/i.test(actor.role)),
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
    documentId: null,
    documentHash: null,
    releasedAt: null,
  };
  updated = { ...updated, ...documentIdentity(updated) };
  const unresolved = unresolvedEscalations(updated);
  updated.status =
    unresolved.length === 0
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

export function editTermsDraft({
  draft,
  clauses,
  subjectivities,
  contractFields: fieldEdits,
  actor,
  reason,
  occurredAt = new Date().toISOString(),
}) {
  if (draft.status === "RELEASED") {
    throw new TypeError("A released terms draft cannot be edited.");
  }
  if (typeof reason !== "string" || !reason.trim()) {
    throw new TypeError("An edit reason is required.");
  }
  if (!Array.isArray(clauses) || clauses.length !== draft.clauses.length) {
    throw new TypeError("Every contract clause must be supplied.");
  }
  const expectedClauseIds = new Set(draft.clauses.map((clause) => clause.clauseId));
  if (
    new Set(clauses.map(clause => clause.clauseId)).size !== clauses.length ||
    clauses.some(
      (clause) =>
        !expectedClauseIds.has(clause.clauseId) ||
        typeof clause.title !== "string" ||
        !clause.title.trim() ||
        typeof clause.text !== "string" ||
        !clause.text.trim(),
    )
  ) {
    throw new TypeError("Contract clause edits are incomplete or invalid.");
  }
  if (
    !Array.isArray(subjectivities) ||
    subjectivities.length !== draft.subjectivities.length ||
    subjectivities.some(
      (item, index) =>
        item.source !== draft.subjectivities[index].source ||
        typeof item.source !== "string" ||
        typeof item.text !== "string" ||
        !item.text.trim(),
    )
  ) {
    throw new TypeError("Every subjectivity must contain text.");
  }
  if (fieldEdits !== undefined && (!fieldEdits || typeof fieldEdits !== "object" || Array.isArray(fieldEdits))) {
    throw new TypeError("Contract detail edits must be an object.");
  }
  const savedFields = { ...(draft.contractFields ?? {}) };
  const fieldChanges = [];
  for (const [field, value] of Object.entries(fieldEdits ?? {})) {
    if (!Object.hasOwn(contractFields, field) || typeof value !== "string" || value.length > 20000) {
      throw new TypeError(`Invalid or protected contract field: ${field}.`);
    }
    const after = value.trim();
    if (after === (savedFields[field] ?? "")) continue;
    fieldChanges.push({ field, before: savedFields[field] ?? null, after: after || null });
    if (after) savedFields[field] = after;
    else delete savedFields[field];
  }
  if (savedFields.logoPath && !/^\/assets\/[a-zA-Z0-9_./-]+$/.test(savedFields.logoPath)) {
    throw new TypeError("The logo must use a local /assets/ path.");
  }
  if (savedFields.logoPath?.split("/").includes("..")) {
    throw new TypeError("The logo asset path cannot contain parent directory references.");
  }
  for (const field of ["inception", "expiry"]) {
    const value = savedFields[field];
    if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) {
      throw new TypeError(`${field} must be a valid YYYY-MM-DD date.`);
    }
  }
  if (savedFields.inception && savedFields.expiry && savedFields.expiry <= savedFields.inception) {
    throw new TypeError("Expiry must be after inception.");
  }
  if (savedFields.underwritingYear && !/^[1-9]\d{3}$/.test(savedFields.underwritingYear)) {
    throw new TypeError("The underwriting year must contain four digits.");
  }
  const sections = new Set(fieldChanges.map(change => contractFields[change.field].section));
  const changedClauses = new Set(clauses.filter(clause => {
    const previous = draft.clauses.find(item => item.clauseId === clause.clauseId);
    return clause.title.trim() !== previous.title || clause.text.trim() !== previous.text;
  }).map(clause => clause.clauseId));
  const escalations = [...draft.escalations];
  for (const section of sections) {
    const rule = ["loss", "conditions", "security", "law"].includes(section)
      ? "contract_wording_edited" : "contract_details_edited";
    if (!escalations.some(item => item.rule === rule && item.parameter === section)) {
      escalations.push({
        rule, parameter: section,
        requiredAction: rule === "contract_wording_edited"
          ? "Awaiting underwriter and Legal review of manual contract wording"
          : "Awaiting underwriter review of edited contract details",
      });
    }
  }
  for (const clauseId of changedClauses) {
    if (!escalations.some(item => item.rule === "contract_wording_edited" && item.clauseId === clauseId)) {
      escalations.push({
        rule: "contract_wording_edited", clauseId,
        requiredAction: "Awaiting underwriter and Legal review of edited clause wording",
      });
    }
  }
  const resetKeys = new Set(escalations.filter(item =>
    sections.has(item.parameter) || changedClauses.has(item.clauseId)).map(escalationKey));
  const identity = nextDraftIdentity(draft);
  let updated = {
    ...draft,
    ...identity,
    ...(draft.contractFields || fieldEdits ? { contractFields: savedFields } : {}),
    escalations,
    approvals: (draft.approvals ?? []).filter(approval =>
      approval.kind !== "RELEASE" && !resetKeys.has(approval.escalationKey)),
    clauses: draft.clauses.map((clause) => {
      const edited = clauses.find((item) => item.clauseId === clause.clauseId);
      return {
        ...clause,
        ...(changedClauses.has(clause.clauseId) ? { source: "manual_edit" } : {}),
        title: edited.title.trim(),
        text: edited.text.trim(),
      };
    }),
    subjectivities: draft.subjectivities.map((item, index) => {
      const edited = subjectivities[index];
      return { ...item, text: edited.text.trim() };
    }),
    releasedAt: null,
  };
  updated.status = unresolvedEscalations(updated).length === 0
    ? "READY_FOR_RELEASE" : "AWAITING_UNDERWRITER_APPROVAL";
  updated = { ...updated, ...documentIdentity(updated) };
  const event = {
    eventId: `terms-event-${randomUUID()}`,
    eventType: "TermsDraftEdited",
    occurredAt,
    correlationId: draft.correlationId,
    treatyId: draft.treatyId,
    requestId: draft.requestId,
    draftId: updated.id,
    agentVersion: draft.provenance.agentVersion,
    clauseLibraryVersion: draft.clauseLibraryVersion,
    draftingRulesVersion: draft.draftingRulesVersion,
    details: {
      action: "EDIT_CONTRACT",
      decidedBy: actor.email,
      reason: reason.trim(),
      contractFieldChanges: fieldChanges,
      ...(actor.userId ? { decidedByUserId: actor.userId } : {}),
    },
  };
  return {
    updated: {
      ...updated,
      auditEvents: [...(draft.auditEvents ?? []), event],
    },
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
