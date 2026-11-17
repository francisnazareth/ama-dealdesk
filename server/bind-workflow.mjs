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
    authorityVersion: snapshot.authorityVersion, ...(snapshot.quoteTerms ? { quoteTerms: snapshot.quoteTerms } : {}),
  }))).digest("hex")}`;
}

export function initialBindState(draft) {
  return { id: bindStateId(draft.requestId), docType: "TreatyBindState", schemaVersion: "1.13.0",
    partitionKey: draft.partitionKey, treatyId: draft.treatyId, requestId: draft.requestId,
    revision: 0, approvalSequence: 0, status: "DRAFT", currentDraft: draft,
    currentApprovalId: null, requestedBy: null, requestedAt: null, decision: null, boundSnapshot: null,
    approvedSnapshot: null, approvedTermsHash: null, quoteRelease: null, firmOrder: null,
    outlookDraft: null, boundBy: null, boundAt: null, reapprovalRequired: false, auditEvents: [] };
}

export function requestBind({ state, snapshot, user, matrix = authorityMatrix, now = new Date().toISOString() }) {
  requireUnderwriter(user);
  if (state.status === "PENDING_FOUR_EYES") return { state, approval: null, unchanged: true };
  if (!["DRAFT", "QUOTE_APPROVED"].includes(state.status) && !(state.status === "FIRM_ORDER_RECEIVED" && state.reapprovalRequired)) {
    throw new BindError(409, "A quote approval can only be requested for draft or changed firm-order terms.");
  }
  if (snapshot.openLegalReferrals.length) throw new BindError(409, `Open Legal referral: ${snapshot.openLegalReferrals.map(item => item.clauseId).join(", ")}`);
  const authority = delegatedAuthority(user, matrix);
  const breaches = authorityBreaches(snapshot.metrics, authority);
  const assignedApprover = configuredApprover(matrix);
  if (breaches.length && normalizeUpn(assignedApprover.upn) === normalizeUpn(user.upn)) {
    throw new BindError(403, "A different configured senior underwriter must perform four-eyes approval.");
  }
  const next = { ...state, revision: state.revision + 1, requestedBy: user, requestedAt: now, decision: null,
    status: breaches.length ? "PENDING_FOUR_EYES" : state.firmOrder ? "FIRM_ORDER_RECEIVED" : "QUOTE_APPROVED",
    approvedSnapshot: null, approvedTermsHash: null, reapprovalRequired: false };
  const approval = breaches.length ? {
    id: `${state.id}-approval-${state.approvalSequence + 1}`, docType: "BindApproval", schemaVersion: "1.13.0",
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
    next.decision = { action: "APPROVE", decidedBy: user, decidedAt: now, comment: "Quote approved within delegated authority." };
    next.approvedSnapshot = structuredClone(snapshot);
    next.approvedTermsHash = termsSnapshotHash(snapshot);
  }
  return { state: next, approval, breaches, unchanged: false };
}

export function decideBind({ state, approval, snapshot, user, action, comment, now = new Date().toISOString() }) {
  if (!user.roles.includes("SeniorUnderwriter") || normalizeUpn(user.upn) === normalizeUpn(approval.requestedBy.upn) ||
    normalizeUpn(user.upn) !== normalizeUpn(approval.assignedApprover.upn)) {
    throw new BindError(403, "Only the assigned, different SeniorUnderwriter may decide this quote request.");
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
    throw new BindError(409, "This is no longer the current quote approval request.");
  }
  const decision = { action, decidedBy: user, decidedAt: now, comment: comment.trim() };
  return {
    state: { ...state, revision: state.revision + 1,
      status: action === "APPROVE" ? state.firmOrder ? "FIRM_ORDER_RECEIVED" : "QUOTE_APPROVED" : "DRAFT", decision,
      approvedSnapshot: action === "APPROVE" ? structuredClone(approval.snapshot) : null,
      approvedTermsHash: action === "APPROVE" ? approval.termsHash : null,
      ...(action === "REJECT" ? { firmOrder: null, quoteRelease: null, outlookDraft: null } : {}) },
    approval: { ...approval, status: action === "APPROVE" ? "APPROVED" : "REJECTED", decision }, unchanged: false,
  };
}

export function requireUnderwriter(user) {
  if (!user.roles.includes("Underwriter") || user.roles.includes("SeniorUnderwriter")) {
    throw new BindError(403, "Only an Underwriter may release a quote, record a firm order or bind.");
  }
}

export function hasFourEyesApproval(state) {
  return Boolean(state.currentApprovalId && state.decision?.action === "APPROVE" &&
    state.decision.decidedBy.roles.includes("SeniorUnderwriter") &&
    normalizeUpn(state.decision.decidedBy.upn) !== normalizeUpn(state.requestedBy?.upn));
}

export function firmOrderSnapshot(snapshot, input) {
  if (!input || typeof input !== "object" || !Array.isArray(input.layers) ||
    input.layers.length !== snapshot.metrics.layers.length ||
    new Set(input.layers.map(item => item?.layer)).size !== input.layers.length ||
    input.layers.some(item => !item || !snapshot.metrics.layers.some(layer => layer.layer === item.layer) || !finitePositive(item.quotedRol))) {
    throw new BindError(400, "Provide one positive final quoted rate for every released layer.");
  }
  const next = structuredClone(snapshot);
  if (input.ourLinePct === snapshot.metrics.ourLinePct && input.layers.every(layer =>
    snapshot.metrics.layers.find(item => item.layer === layer.layer).quotedRol === layer.quotedRol)) return next;
  next.metrics = participationMetrics(next.draft.layers, input.layers, input.ourLinePct);
  next.participation.ourLinePct = input.ourLinePct;
  next.draft.ourProposedWrittenLinePct = input.ourLinePct;
  next.draft.layers = next.draft.layers.map(layer => {
    const quote = next.metrics.layers.find(item => item.layer === layer.layer);
    return layer.agreedRateOnLine === quote.quotedRol ? layer :
      { ...layer, agreedRateOnLine: quote.quotedRol, agreedToTechnicalRatio: quote.adequacy, depositPremium: quote.quotedPremium,
        adjustmentRateOfGnpi: next.draft.premium.gnpiEstimate > 0
          ? Number((quote.quotedPremium / next.draft.premium.gnpiEstimate).toFixed(4)) : layer.adjustmentRateOfGnpi };
  });
  const total = next.metrics.layers.reduce((sum, layer) => sum + layer.quotedPremium, 0);
  if (total !== next.draft.premium.depositPremiumTotal) {
    const proportion = next.draft.premium.minimumAndDeposit / next.draft.premium.depositPremiumTotal;
    next.draft.premium.depositPremiumTotal = total;
    next.draft.premium.minimumAndDeposit = total * proportion;
    if (next.draft.premium.slipDepositPremiumTotal > 0) {
      next.draft.premium.changePct = (total / next.draft.premium.slipDepositPremiumTotal - 1) * 100;
    }
    next.preview.premium.depositPremiumTotal = total;
    next.preview.premium.minimumAndDeposit = next.preview.premium.minimumAndDepositPct == null
      ? null : total * next.preview.premium.minimumAndDepositPct;
  }
  next.preview.draft = structuredClone(next.draft);
  next.preview.layers = next.draft.layers.map(layer => ({ ...layer, quotedRol: layer.agreedRateOnLine,
    adjustmentRateOfGnpi: next.preview.premium.gnpiEstimate > 0 ? layer.depositPremium / next.preview.premium.gnpiEstimate : null }));
  next.preview.participation = structuredClone(next.participation);
  const changedRates = next.metrics.layers.filter(layer =>
    snapshot.metrics.layers.find(item => item.layer === layer.layer).quotedRol !== layer.quotedRol);
  next.preview.deviations = [...next.preview.deviations,
    ...changedRates.map(layer => ({ item: layer.layer, type: "Firm-order change from released quote",
      detail: `Final quoted ROL ${(layer.quotedRol * 100).toFixed(6)}%; deposit premium ${layer.quotedPremium}.`,
      status: "Firm order recorded" })),
    ...(input.ourLinePct !== snapshot.metrics.ourLinePct ? [{ item: "Our line", type: "Firm-order change from released quote",
      detail: `${snapshot.metrics.ourLinePct * 100}% to ${input.ourLinePct * 100}%.`, status: "Firm order recorded" }] : [])];
  return next;
}

export function recordFirmOrder({ state, snapshot, input, user, now = new Date().toISOString() }) {
  requireUnderwriter(user);
  if (state.status !== "QUOTE_RELEASED") throw new BindError(409, "Release the approved quote before recording a firm order.");
  if (input.termsHash !== state.quoteRelease.termsHash || termsSnapshotHash(snapshot) !== state.quoteRelease.termsHash) {
    throw new BindError(409, "Terms changed since the quote was released. Re-approval is required.");
  }
  if (typeof input.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) ||
    !Number.isFinite(Date.parse(input.date)) || new Date(input.date).toISOString().slice(0, 10) !== input.date ||
    typeof input.brokerReference !== "string" || !input.brokerReference.trim() || input.brokerReference.length > 500) {
    throw new BindError(400, "A valid firm order date and broker reference are required.");
  }
  const finalSnapshot = firmOrderSnapshot(snapshot, input);
  return { ...state, revision: state.revision + 1, status: "FIRM_ORDER_RECEIVED", firmOrder: {
    date: input.date, brokerReference: input.brokerReference.trim(), recordedBy: user, recordedAt: now,
    snapshot: finalSnapshot, baseTermsHash: termsSnapshotHash(snapshot), termsHash: termsSnapshotHash(finalSnapshot),
  } };
}

export function writeLine({ state, snapshot, user, termsHash, matrix = authorityMatrix, now = new Date().toISOString() }) {
  requireUnderwriter(user);
  if (state.status !== "FIRM_ORDER_RECEIVED" || !state.firmOrder) {
    throw new BindError(409, "Record a firm order before binding.");
  }
  if (snapshot.openLegalReferrals.length) throw new BindError(409, "Open Legal referral: " +
    snapshot.openLegalReferrals.map(item => item.clauseId).join(", "));
  const finalSnapshot = firmOrderSnapshot(snapshot, {
    ourLinePct: state.firmOrder.snapshot.metrics.ourLinePct, layers: state.firmOrder.snapshot.metrics.layers,
  });
  const hash = termsSnapshotHash(finalSnapshot);
  if (termsHash !== hash || termsSnapshotHash(snapshot) !== state.firmOrder.baseTermsHash) {
    throw new BindError(409, "Terms changed since the firm order. Refresh and review before binding.");
  }
  const breaches = authorityBreaches(finalSnapshot.metrics, delegatedAuthority(user, matrix));
  if (breaches.length && (hash !== state.approvedTermsHash || !hasFourEyesApproval(state))) {
    return { ...state, revision: state.revision + 1, reapprovalRequired: true };
  }
  return { ...state, revision: state.revision + 1, status: "BOUND", boundSnapshot: finalSnapshot, boundBy: user, boundAt: now };
}

export function quoteAction({ state, referrals, breaches, assignedApprover, readinessError, canRequest, termsHash }) {
  if (referrals.length) return { action: null, label: `Open Legal referral: ${referrals.map(item => item.clauseId).join(", ")}`, disabled: true, reason: null };
  const needsApproval = state?.status === "QUOTE_APPROVED" &&
    (state.approvedTermsHash !== termsHash || (breaches.length && !hasFourEyesApproval(state)));
  const status = needsApproval ? "DRAFT" : state?.status ?? "DRAFT";
  const actions = {
    DRAFT: breaches.length ? ["approval", "Send quote for approval"] : ["quote", "Send quote to broker"],
    PENDING_FOUR_EYES: [null, `Awaiting approval \u2013 ${assignedApprover.displayName}`],
    QUOTE_APPROVED: ["quote", "Send quote to broker"],
    QUOTE_RELEASED: ["firm-order", "Record firm order"],
    FIRM_ORDER_RECEIVED: state?.reapprovalRequired ? ["approval", "Send for re-approval"] : ["bind", "Bind (write line)"],
    BOUND: [null, "Bound"],
  };
  const [action, label] = actions[status];
  const line = breaches.find(item => item.type === "LINE_EXPOSURE");
  const reason = status === "DRAFT" && breaches.length ? `${line
    ? `Line ${money(line.actual)} exceeds your ${money(line.limit)} authority.`
    : breaches.map(item => item.message).join("; ") + "."} ${assignedApprover.displayName} will review.` : null;
  return { action, label, disabled: !action || !canRequest || Boolean(readinessError) || !termsHash, reason };
}
