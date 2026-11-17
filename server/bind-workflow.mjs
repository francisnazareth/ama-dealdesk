import { createHash } from "node:crypto";
import { authorityMatrix, BindError, configuredApprover, delegatedAuthority, normalizeUpn } from "./bind-authority.mjs";
import { escalationKey } from "./terms-workflow.mjs";

const money = value => new Intl.NumberFormat("en-GB", {
  style: "currency", currency: "EUR", minimumFractionDigits: 0, maximumFractionDigits: 2,
}).format(value);
const finitePositive = value => typeof value === "number" && Number.isFinite(value) && value > 0;
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort()
    .filter(key => value[key] !== undefined).map(key => [key, canonical(value[key])])) : value;

export const bindStateId = requestId => `bind-${requestId}`;
export function approvalStateId(approvalId) {
  const match = /^(bind-[A-Za-z0-9._-]+)-approval-[1-9]\d*$/.exec(approvalId);
  if (!match) throw new BindError(400, "The bind approval ID is invalid.");
  return match[1];
}

export function participationMetrics(layers, decisions, ourLinePct) {
  if (!finitePositive(ourLinePct) || ourLinePct > 1 || !Array.isArray(layers) || !layers.length) {
    throw new BindError(400, "Our line must be greater than 0% and no more than 100%, with at least one layer.");
  }
  const rows = layers.map(layer => {
    const matches = decisions.filter(item => item.layer === layer.layer);
    const decision = matches[0];
    if (matches.length !== 1 || !finitePositive(layer.limit) || !finitePositive(layer.technicalRateOnLine) ||
      !decision || decision.action === "REJECT" || decision.decision === "DECLINE" ||
      !finitePositive(decision.quotedRol ?? decision.agreedRateOnLine)) {
      throw new BindError(409, `A confirmed quoted rate, limit and technical rate are required for ${layer.layer}.`);
    }
    const quotedRol = decision.quotedRol ?? decision.agreedRateOnLine;
    const quotedPremium = quotedRol * layer.limit;
    if (decision.quotedPremium !== undefined &&
      (!Number.isFinite(decision.quotedPremium) || Math.abs(decision.quotedPremium - quotedPremium) > 0.01)) {
      throw new BindError(409, `The confirmed premium does not match the quoted rate for ${layer.layer}.`);
    }
    return { layer: layer.layer, limit: layer.limit, quotedRol, technicalRol: layer.technicalRateOnLine,
      quotedPremium, adequacy: quotedRol / layer.technicalRateOnLine };
  });
  const exposureEur = rows.reduce((sum, item) => sum + item.limit * ourLinePct, 0);
  const premiumShareEur = rows.reduce((sum, item) => sum + item.quotedPremium * ourLinePct, 0);
  if (![exposureEur, premiumShareEur].every(Number.isFinite)) throw new BindError(400, "Programme totals exceed supported numeric limits.");
  return { ourLinePct, exposureEur: Math.round(exposureEur * 100) / 100,
    premiumShareEur: Math.round(premiumShareEur * 100) / 100, layers: rows };
}

export function legalReferrals(draft, library) {
  const referrals = new Map();
  for (const escalation of draft.escalations) {
    if (escalation.rule !== "non_standard_clause" && !/legal/i.test(escalation.requiredAction ?? "")) continue;
    const key = escalationKey(escalation);
    const approved = draft.approvals.some(item => item.kind === "ESCALATION" &&
      item.escalationKey === key && item.action === "APPROVE" && /legal/i.test(item.actorRole));
    if (!approved) referrals.set(key, { key, clauseId: escalation.clauseId ?? escalation.parameter ?? escalation.rule,
      rule: escalation.rule, status: "OPEN" });
  }
  for (const clause of draft.clauses) {
    const source = library.clauses.find(item => item.clauseId === clause.clauseId && item.version === clause.version);
    if (source?.standard !== false && clause.source !== "manual_edit") continue;
    if ([...referrals.values()].some(item => item.clauseId === clause.clauseId)) continue;
    const rule = source?.standard === false ? "non_standard_clause" : "contract_wording_edited";
    const key = escalationKey({ rule, clauseId: clause.clauseId });
    const approved = draft.approvals.some(item => item.kind === "ESCALATION" && item.escalationKey === key &&
      item.action === "APPROVE" && /legal/i.test(item.actorRole));
    if (!approved) referrals.set(key, { key, clauseId: clause.clauseId, rule, status: "OPEN" });
  }
  return [...referrals.values()];
}

export function authorityBreaches(metrics, authority) {
  const breaches = [];
  if (metrics.exposureEur > authority.maxLinePerProgrammeEur) breaches.push({
    type: "LINE_EXPOSURE", actual: metrics.exposureEur, limit: authority.maxLinePerProgrammeEur,
    message: `Line ${money(metrics.exposureEur)} vs authority ${money(authority.maxLinePerProgrammeEur)}`,
  });
  for (const layer of metrics.layers) if (layer.quotedRol < layer.technicalRol * authority.minAdequacyRatio) breaches.push({
    type: "PRICING_ADEQUACY", layer: layer.layer, actual: layer.adequacy, limit: authority.minAdequacyRatio,
    message: `${layer.layer} quoted/technical ${layer.adequacy.toFixed(3)} vs ${authority.minAdequacyRatio}`,
  });
  return breaches;
}

export function bindSnapshot({ draft, pricing, preview, library, matrix = authorityMatrix }) {
  const participation = pricing.programmeParticipation;
  if (!participation || participation.ourLinePct !== draft.ourProposedWrittenLinePct) {
    throw new BindError(409, "Save the programme line with the pricing decisions and regenerate matching terms before binding.");
  }
  const metrics = participationMetrics(pricing.layers, pricing.underwriterDecision?.layers ?? [], participation.ourLinePct);
  if (draft.layers.length !== metrics.layers.length || draft.layers.some(layer => {
    const quoted = metrics.layers.find(item => item.layer === layer.layer);
    return !quoted || layer.limit !== quoted.limit || layer.agreedRateOnLine !== quoted.quotedRol ||
      layer.technicalRateOnLine !== quoted.technicalRol || Math.abs(layer.depositPremium - quoted.quotedPremium) > 0.01;
  })) throw new BindError(409, "The draft differs from the confirmed pricing decisions. Reprice before binding.");
  return {
    draft: structuredClone(draft), preview: structuredClone(preview),
    pricingResultId: pricing.resultId, participation: structuredClone(participation), metrics,
    authorityVersion: matrix.version, openLegalReferrals: legalReferrals(draft, library),
    treaty: { treatyId: draft.treatyId, umr: draft.umr, cedent: preview.schedule.reinsured ?? "",
      broker: preview.broker ?? "", programmeName: preview.schedule.programmeName ?? draft.treatyId },
  };
}

export function termsSnapshotHash(snapshot) {
  return `sha256:${createHash("sha256").update(JSON.stringify(canonical({
    draft: snapshot.draft, pricingResultId: snapshot.pricingResultId, participation: snapshot.participation,
    metrics: snapshot.metrics, schedule: snapshot.preview.schedule, letterhead: snapshot.preview.letterhead,
    authorityVersion: snapshot.authorityVersion,
  }))).digest("hex")}`;
}

export function initialBindState(draft) {
  return { id: bindStateId(draft.requestId), docType: "TreatyBindState", schemaVersion: "1.12.0",
    partitionKey: draft.partitionKey, treatyId: draft.treatyId, requestId: draft.requestId,
    revision: 0, approvalSequence: 0, status: "UNDERWRITING", currentDraft: draft,
    currentApprovalId: null, requestedBy: null, requestedAt: null, decision: null, boundSnapshot: null, auditEvents: [] };
}

export function requestBind({ state, snapshot, user, matrix = authorityMatrix, now = new Date().toISOString() }) {
  if (!user.roles.includes("Underwriter")) throw new BindError(403, "Only an Underwriter can request a bind.");
  if (state.status === "BOUND" || state.status === "PENDING_FOUR_EYES") return { state, approval: null, unchanged: true };
  if (snapshot.openLegalReferrals.length) throw new BindError(409, `Open Legal referral: ${snapshot.openLegalReferrals.map(item => item.clauseId).join(", ")}`);
  const authority = delegatedAuthority(user, matrix);
  const breaches = authorityBreaches(snapshot.metrics, authority);
  const assignedApprover = configuredApprover(matrix);
  if (breaches.length && normalizeUpn(assignedApprover.upn) === normalizeUpn(user.upn)) {
    throw new BindError(403, "A different configured senior underwriter must perform four-eyes approval.");
  }
  const next = { ...state, revision: state.revision + 1, requestedBy: user, requestedAt: now, decision: null,
    status: breaches.length ? "PENDING_FOUR_EYES" : "BOUND" };
  const approval = breaches.length ? {
    id: `${state.id}-approval-${state.approvalSequence + 1}`, docType: "BindApproval", schemaVersion: "1.12.0",
    partitionKey: state.partitionKey, treatyId: state.treatyId, requestId: state.requestId, stateId: state.id,
    snapshot, termsHash: termsSnapshotHash(snapshot), breaches, requestedBy: user, requestedAt: now,
    assignedApprover: { ...assignedApprover, normalizedUpn: normalizeUpn(assignedApprover.upn) },
    status: "PENDING", decision: null,
  } : null;
  if (approval) {
    next.currentApprovalId = approval.id;
    next.approvalSequence++;
  } else {
    next.currentApprovalId = null;
    next.decision = { action: "APPROVE", decidedBy: user, decidedAt: now, comment: "Underwriter wording sign-off and bind within delegated authority." };
    next.boundSnapshot = snapshot;
  }
  return { state: next, approval, breaches, unchanged: false };
}

export function decideBind({ state, approval, snapshot, user, action, comment, now = new Date().toISOString() }) {
  if (!user.roles.includes("SeniorUnderwriter") || normalizeUpn(user.upn) === normalizeUpn(approval.requestedBy.upn) ||
    normalizeUpn(user.upn) !== normalizeUpn(approval.assignedApprover.upn)) {
    throw new BindError(403, "Only the assigned, different SeniorUnderwriter may decide this bind request.");
  }
  if (typeof comment !== "string" || !comment.trim()) throw new BindError(400, "An approval or rejection comment is required.");
  if (!["APPROVE", "REJECT"].includes(action)) throw new BindError(400, "Choose APPROVE or REJECT.");
  if (approval.termsHash !== termsSnapshotHash(snapshot) || approval.status === "VOID") {
    throw new BindError(409, "The terms changed. This approval is void; the underwriter must request approval again.");
  }
  if (snapshot.openLegalReferrals.length) throw new BindError(409, `Open Legal referral: ${snapshot.openLegalReferrals.map(item => item.clauseId).join(", ")}`);
  if (approval.status !== "PENDING") {
    if (approval.decision?.action === action && normalizeUpn(approval.decision.decidedBy.upn) === normalizeUpn(user.upn) &&
      approval.decision.comment === comment.trim()) return { state, approval, unchanged: true };
    throw new BindError(409, "This approval request has already been decided.");
  }
  if (state.status !== "PENDING_FOUR_EYES" || state.currentApprovalId !== approval.id) {
    throw new BindError(409, "This is no longer the current bind approval request.");
  }
  const decision = { action, decidedBy: user, decidedAt: now, comment: comment.trim() };
  return {
    state: { ...state, revision: state.revision + 1, status: action === "APPROVE" ? "BOUND" : "UNDERWRITING", decision,
      boundSnapshot: action === "APPROVE" ? approval.snapshot : null },
    approval: { ...approval, status: action === "APPROVE" ? "APPROVED" : "REJECTED", decision }, unchanged: false,
  };
}
