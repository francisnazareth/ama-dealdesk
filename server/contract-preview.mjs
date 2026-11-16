import { escalationKey } from "./terms-workflow.mjs";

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
  const letterhead = organization.contractLetterhead ?? {};
  const logoPath = text(letterhead.logoPath);
  if (logoPath && (!logoPath.startsWith("/") || logoPath.startsWith("//") || logoPath.includes("\\"))) {
    throw new TypeError("The reinsurer logo must use a local, root-relative asset path.");
  }
  const clauses = draft.clauses.map(clause => ({ ...clause, group: clauseGroup(clause, library) }));
  const reviews = draft.escalations.map(escalation => {
    const status = reviewStatus(draft, escalation);
    return {
      ...escalation,
      key: escalationKey(escalation),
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
      item: item.layer ?? item.clauseId ?? item.rule,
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
      legalName: text(letterhead.legalName),
      addressLines: Array.isArray(letterhead.addressLines) ? letterhead.addressLines.filter(line => text(line)) : [],
      logoPath,
    },
    schedule: {
      contractType: text(terms?.contractType),
      programmeName: text(terms?.programmeName),
      underwritingYear: terms?.underwritingYear ?? null,
      reinsured: [terms?.cedent?.name, terms?.cedent?.division, terms?.cedent?.city, terms?.cedent?.country].filter(Boolean).join(", ") || null,
      inception: text(terms?.period?.inception),
      expiry: text(terms?.period?.expiry),
      basis: text(terms?.period?.basis)?.replaceAll("_", " ") ?? null,
      territory: text(terms?.territory),
      perils: text(terms?.perils),
      currency: text(terms?.currency),
      interest: text(terms?.interest),
    },
    layers, clauses, reviews, deviations,
    premium: {
      depositPremiumTotal, gnpiEstimate, minimumAndDepositPct,
      minimumAndDeposit: minimumAndDepositPct == null ? null : minimumAndDepositPct * depositPremiumTotal,
      brokeragePct: amount(terms?.brokeragePct),
      instalments: text(terms?.instalments),
      paymentTerms: text(terms?.paymentTerms),
      adjustment: text(terms?.premiumAdjustmentTerms),
    },
    preparedBy: text(request?.output?.author) ?? `Terms Drafting Agent v${draft.provenance.agentVersion}`,
    underwriters: [...new Set((request?.layerDecisions ?? []).map(item => item.decidedBy).filter(Boolean))],
    generatedAt: draft.provenance.timestamps.completedAt,
    approved: draft.status === "RELEASED" && reviews.every(item => !item.open) &&
      draft.approvals.some(item => item.kind === "RELEASE" && item.action === "APPROVE"),
  };
}
