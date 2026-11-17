import { escalationKey } from "./terms-workflow.mjs";
import { getHouseStandardClause } from "./clause-library.mjs";

const text = (value) => typeof value === "string" && value.trim() ? value.trim() : null;
const amount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

function clauseGroup(clause, library) {
  const category = library?.clauses.find(item =>
    item.clauseId === clause.clauseId && item.version === clause.version)?.category;
  if (/governing law|jurisdiction|arbitration/i.test(clause.title)) return "law";
  if (/ultimate net loss|loss occurrence|hours clause/i.test(clause.title)) return "loss";
  if (["security", "regulatory"].includes(category)) return "security";
  return "conditions";
}

function reviewStatus(draft, escalation) {
  const approvals = draft.approvals.filter(item =>
    item.kind === "ESCALATION" && item.escalationKey === escalationKey(escalation) && item.action === "APPROVE");
  const needsLegal = escalation.rule === "non_standard_clause" || /legal/i.test(escalation.requiredAction ?? "");
  const legal = approvals.some(item => /legal/i.test(item.actorRole));
  const underwriter = approvals.some(item => /underwriter/i.test(item.actorRole));
  if (needsLegal && !legal) return underwriter ? "Awaiting Legal sign-off" : "Awaiting underwriter and Legal";
  if (escalation.rule === "contract_wording_edited" && !underwriter) return "Awaiting underwriter review";
  if (escalation.rule === "rate_below_technical_authority" && !approvals.some(item => item.actorRole === "SeniorUnderwriter")) {
    return "Awaiting senior underwriter";
  }
  return approvals.length ? "Approved" : escalation.requiredAction || "Awaiting review";
}

export function buildContractPreview({ draft, terms = null, rules = null, library = null, request = null, organization }) {
  if (terms && (terms.treatyId !== draft.treatyId || terms.umr !== draft.umr)) {
    throw new TypeError("The contract schedule source does not match this draft.");
  }
  if (rules && rules.version !== draft.draftingRulesVersion) {
    throw new TypeError("The drafting rules version does not match this draft.");
  }
  if (library && library.version !== draft.clauseLibraryVersion) {
    throw new TypeError("The clause library version does not match this draft.");
  }
  const gnpiEstimate = amount(terms?.gnpiEstimate ?? draft.premium.gnpiEstimate);
  const minimumAndDepositPct = amount(terms?.minimumAndDepositPct ?? rules?.premium.minimumAndDepositPct);
  if (minimumAndDepositPct != null && minimumAndDepositPct > 1) {
    throw new TypeError("The minimum and deposit percentage must be between 0 and 100%.");
  }
  const layers = draft.layers.map(layer => {
    if (!Number.isFinite(layer.agreedRateOnLine) || layer.agreedRateOnLine <= 0 ||
        !Number.isFinite(layer.limit) || layer.limit <= 0) {
      throw new TypeError(`A confirmed positive quoted rate and limit are required for ${layer.layer}.`);
    }
    const depositPremium = layer.agreedRateOnLine * layer.limit;
    return {
      ...layer,
      quotedRol: layer.agreedRateOnLine,
      depositPremium,
      adjustmentRateOfGnpi: gnpiEstimate > 0 ? depositPremium / gnpiEstimate : null,
    };
  });
  const depositPremiumTotal = layers.reduce((sum, layer) => sum + layer.depositPremium, 0);
  const fields = draft.contractFields ?? {};
  const letterhead = organization.contractLetterhead ?? {};
  const logoPath = text(fields.logoPath ?? letterhead.logoPath);
  if (logoPath && (!logoPath.startsWith("/") || logoPath.startsWith("//") || logoPath.includes("\\"))) {
    throw new TypeError("The reinsurer logo must use a local, root-relative asset path.");
  }
  const clauses = draft.clauses.map(clause => {
    const equivalent = library ? getHouseStandardClause(library, clause.clauseId, clause.version) : null;
    return { ...clause, group: clauseGroup(clause, library),
      ...(equivalent ? { houseStandardEquivalent: equivalent.clauseId, houseStandardVersion: equivalent.version } : {}) };
  });
  const reviews = draft.escalations.map(escalation => {
    const status = reviewStatus(draft, escalation);
    return {
      ...escalation,
      key: escalationKey(escalation),
      needsLegal: escalation.rule === "non_standard_clause" || /legal/i.test(escalation.requiredAction ?? ""),
      status,
      open: status !== "Approved",
      detail: [
        escalation.requiredAction, escalation.note,
        escalation.standardAlternative ? `Standard alternative: ${escalation.standardAlternative}` : null,
        escalation.agreed != null ? `Quoted rate ${(escalation.agreed * 100).toFixed(2)}%` : null,
        escalation.technical != null ? `Technical rate ${(escalation.technical * 100).toFixed(2)}%` : null,
      ].filter(Boolean).join(". "),
    };
  });
  const deviations = [
    ...reviews.map(item => ({
      item: item.layer ?? item.clauseId ?? item.parameter ?? item.rule,
      type: `Escalation: ${item.rule.replaceAll("_", " ")}`,
      detail: item.detail, status: item.status,
    })),
    ...draft.changesVsSlip.map(item => ({
      item: item.target, type: "Change from slip",
      detail: `${item.fromValue} to ${item.toValue}. ${item.basis}`, status: "Recorded",
    })),
    ...draft.automaticActions.map(item => ({
      item: String(item.clause ?? item.toClause ?? item.source ?? item.action),
      type: item.action.replaceAll("_", " "),
      detail: Object.entries(item).filter(([key]) => key !== "action")
        .map(([key, value]) => `${key}: ${typeof value === "object" ? JSON.stringify(value) : value}`).join("; "),
      status: "Applied",
    })),
  ];
  return {
    draft,
    letterhead: {
      name: text(organization.name),
      legalName: text(fields.legalName ?? letterhead.legalName),
      addressLines: fields.address ? fields.address.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
        : Array.isArray(letterhead.addressLines) ? letterhead.addressLines.filter(line => text(line)) : [],
      logoPath,
    },
    schedule: {
      contractType: text(fields.contractType ?? terms?.contractType),
      programmeName: text(fields.programmeName ?? terms?.programmeName),
      underwritingYear: fields.underwritingYear ? Number(fields.underwritingYear) : terms?.underwritingYear ?? null,
      reinsured: text(fields.reinsured) ?? ([terms?.cedent?.name, terms?.cedent?.division, terms?.cedent?.city, terms?.cedent?.country].filter(Boolean).join(", ") || null),
      inception: text(fields.inception ?? terms?.period?.inception),
      expiry: text(fields.expiry ?? terms?.period?.expiry),
      basis: text(fields.basis) ?? text(terms?.period?.basis)?.replaceAll("_", " ") ?? null,
      territory: text(fields.territory ?? terms?.territory),
      perils: text(fields.perils ?? terms?.perils),
      currency: text(terms?.currency),
      interest: text(fields.interest ?? terms?.interest),
    },
    layers, clauses, reviews, deviations,
    premium: {
      depositPremiumTotal, gnpiEstimate, minimumAndDepositPct,
      minimumAndDeposit: minimumAndDepositPct == null ? null : minimumAndDepositPct * depositPremiumTotal,
      brokeragePct: amount(terms?.brokeragePct),
      instalments: text(fields.instalments ?? terms?.instalments),
      paymentTerms: text(fields.paymentTerms ?? terms?.paymentTerms),
      adjustment: text(fields.adjustment ?? terms?.premiumAdjustmentTerms),
    },
    preparedBy: text(request?.output?.author) ?? `Terms Drafting Agent v${draft.provenance.agentVersion}`,
    underwriters: [...new Set((request?.layerDecisions ?? []).map(item => item.decidedBy).filter(Boolean))],
    generatedAt: draft.provenance.timestamps.completedAt,
    approved: draft.status === "RELEASED" && reviews.every(item => !item.open) &&
      draft.approvals.some(item => item.kind === "RELEASE" && item.action === "APPROVE"),
  };
}
