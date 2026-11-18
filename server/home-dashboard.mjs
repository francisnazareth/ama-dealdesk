import { unresolvedEscalations } from "./terms-workflow.mjs";
import underwriters from "../src/underwriters.json" with { type: "json" };

const requiredDocuments = ["broker_slip", "exposure_schedule", "loss_triangles", "cat_model_outputs"];
const amount = value => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const text = value => typeof value === "string" && value.trim() ? value.trim() : null;

export function homeExceptions(rows, actor) {
  const ownerName = underwriters.find(user => user.id === actor.userId)?.name ?? actor.displayName;
  const normalize = value => String(value ?? "").trim().replace(/\s+\([^()]+\)$/, "").toLowerCase();
  const assigned = rows.filter(row => row.ownerId === actor.userId ||
    (ownerName && normalize(row.ownerName) === normalize(ownerName)) ||
    normalize(row.ownerName) === normalize(actor.email));
  const exposure = assigned.reduce((sum, row) => sum + row.exposureEscalations, 0);
  const pricing = assigned.reduce((sum, row) => sum + row.pricingEscalations, 0);
  const terms = assigned.reduce((sum, row) => sum + row.termsEscalations, 0);
  return { total: exposure + pricing + terms, exposure, pricing, terms };
}

export function homeSubmission({ draft, files, intake, exposure, pricing, terms, governance, updatedAt = [] }) {
  const details = draft.treatyDetails ?? {};
  const exposureEscalations = (exposure?.findings ?? []).filter(finding =>
    (finding.severity === "warning" || finding.severity === "critical" || finding.escalate) &&
      finding.status === "OPEN",
  ).length;
  const decidedLayers = new Set((pricing?.underwriterDecision?.layers ?? []).map(item => item.layer));
  const pricingEscalations = pricing?.status === "BLOCKED_PRECONDITION"
    ? new Set(pricing.blockedReasons ?? pricing.preconditionFailures ?? []).size
    : (pricing?.layers ?? []).filter(layer =>
      ["COUNTER_OFFER", "ACCEPT_WITH_NOTE"].includes(layer.recommendation) && !decidedLayers.has(layer.layer),
    ).length;
  const termsEscalations = terms?.escalations ? unresolvedEscalations(terms).length : 0;
  const termsDrafted = Boolean(terms && !["ERROR", "BLOCKED_PRECONDITION"].includes(terms.status));
  const termsReleased = terms?.status === "RELEASED";
  const releaseBlocked = termsDrafted && !termsReleased && governance?.status !== "GREEN";
  const bound = draft.status === "bound" || draft.bindDecision?.decision === "Bound by human";
  const missingDocuments = requiredDocuments.some(type => !files.some(file =>
    file.documentType === type && ["ready", "needs_review"].includes(file.state),
  ));
  const exposureStarted = Boolean(draft.exposureReconstructionRequest || exposure);
  const status = bound ? "Bound" : exposureEscalations + pricingEscalations + termsEscalations > 0 || releaseBlocked
    ? "Exceptions" : termsReleased ? "Ready" : exposureStarted ? "InReview" : "Draft";
  const brief = draft.submissionBrief?.status === "briefReady" &&
    (!draft.submissionBrief.submissionId || draft.submissionBrief.submissionId === draft.submissionId)
    ? draft.submissionBrief : null;
  const cedent = text(details.cedent) ?? text(brief?.parties?.cedent?.name) ?? text(brief?.parties?.cedent);
  const cedentShortName = text(details.cedentShortName) ?? text(brief?.parties?.cedent?.shortName) ??
    (cedent?.split(/[,(]/, 1)[0].trim().replace(/\s+(?:Versicherung(?:en)?|Insurance|Reinsurance|Assurance)\b.*$/i, "")
      .replace(/\s+(?:AG|SE|GmbH|Ltd\.?|Limited|plc|Inc\.?)$/i, "").trim() || "Cedent pending");
  const year = details.inceptionDate?.slice(0, 4);
  const name = text(details.programmeName) ?? text(brief?.programme?.name) ?? text(terms?.contractFields?.programmeName) ??
    [cedentShortName === "Cedent pending" ? null : cedentShortName, text(details.programme) ?? text(draft.programme)].filter(Boolean).join(" ");
  const treatyName = [name || "Untitled submission", year && !new RegExp(`\\b${year}\\b`).test(name) ? year : null].filter(Boolean).join(" ");
  const timestamps = [
    draft.updatedAt, exposure?.completedAt, exposure?.createdAt,
    ...(exposure?.auditEvents ?? []).map(event => event.occurredAt),
    pricing?.provenance?.timestamps?.completedAt,
    ...(pricing?.underwriterDecision?.layers ?? []).map(decision => decision.decidedAt),
    terms?.provenance?.timestamps?.completedAt, terms?.createdAt, terms?.releasedAt,
    ...(terms?.approvals ?? []).map(approval => approval.decidedAt), ...updatedAt,
  ].filter(value => typeof value === "string" && !Number.isNaN(Date.parse(value)));
  const confidence = amount(intake?.overallConfidence);
  return {
    id: draft.submissionId,
    source: draft.source ?? "upload", sender: draft.sender,
    receivedAt: draft.receivedAt ?? draft.createdAt, intakeTimeline: draft.intakeTimeline ?? [],
    treatyKey: details.umr ? `${details.umr}:${details.inceptionDate ?? ""}` : exposure?.treatyId ?? draft.submissionId,
    treatyName, cedentShortName, broker: details.broker || "Broker pending",
    classOfBusiness: details.lineOfBusiness || "Not classified",
    currency: pricing?.currency ?? terms?.currency ?? exposure?.summary?.currency ?? draft.currency ?? null,
    grossPremium: amount(terms?.premium?.depositPremiumTotal) ??
      (pricing?.status === "PRICED" ? amount(pricing.programme?.proposedPremium) : null),
    confidence: confidence !== null && confidence <= 1 ? confidence : null,
    ownerId: underwriters.find(user => user.name === details.assignedUnderwriter ||
      user.email.toLowerCase() === details.assignedUnderwriter?.toLowerCase())?.id ?? null,
    ownerName: details.assignedUnderwriter || "Unassigned",
    status, updatedAt: timestamps.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? draft.createdAt,
    inceptionDate: details.inceptionDate || null, quoteDeadline: details.quoteDeadline || null,
    missingDocuments, intakeConfirmed: Boolean(draft.treatyDetailsConfirmed && intake?.treatyDetailsConfirmed),
    exposureStarted, exposureReady: Boolean(exposure?.exposureBasis) && exposure?.status === "READY_FOR_PRICING",
    pricingStarted: Boolean(pricing || exposure?.pricingHandoffRef),
    pricingComplete: pricing?.underwriterDecision?.status === "COMPLETE",
    termsDrafted, termsReleased, exposureEscalations, pricingEscalations, termsEscalations,
    governanceStatus: governance?.status ?? null, releaseBlocked,
    canDelete: draft.status === "draft" && !draft.exposureReconstructionRequest && !draft.orchestrationId,
  };
}
