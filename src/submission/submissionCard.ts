import { formatDate, isCalendarDate } from "../../server/clock.mjs";
import type { ExtractedField, TreatySubmission } from "../domain";
import { EMPTY_TREATY_DETAILS, REQUIRED_DOCUMENT_TYPES, type SubmissionDraft, type SubmissionResult, type TreatyField } from "./types";

function number(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function confidence(value: number | undefined): number | null {
  return value !== undefined && Number.isFinite(value) && value >= 0 && value <= 1
    ? Math.round(value * 1000) / 10 : null;
}

function party(value: string | { name?: string } | undefined): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : value?.name?.trim() || undefined;
}

function money(value: number | null, currency: string | null): string {
  return value === null || !currency ? "Pending"
    : `${currency} ${new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 2 }).format(value).toLowerCase()}`;
}

export function submissionCard(result: SubmissionResult): TreatySubmission {
  const draft = result.draft;
  const brief = draft?.submissionBrief?.status === "briefReady" &&
    (!draft.submissionBrief.submissionId || draft.submissionBrief.submissionId === result.submissionId)
    ? draft.submissionBrief : undefined;
  const details = result.details;
  const currency = brief?.currency && /^[A-Z]{3}$/.test(brief.currency) ? brief.currency : null;
  const layers = (brief?.layers ?? []).map((layer, index) => ({
    name: layer.name || `Layer ${index + 1}`,
    limit: number(layer.limit), attachment: number(layer.attachment), premium: number(layer.depositPremium),
  }));
  const limits = layers.map(layer => layer.limit);
  const totalLimit = number(brief?.totals?.limit) ??
    (limits.length && limits.every((limit): limit is number => limit !== null)
      ? limits.reduce((sum, limit) => sum + limit, 0) : null);
  const premium = number(brief?.totals?.depositPremium);
  const expiringPremium = number(brief?.totals?.expiringPremium);
  const premiumChangePct = number(brief?.totals?.premiumChangePct) ??
    (premium !== null && expiringPremium !== null && expiringPremium > 0
      ? (premium / expiringPremium - 1) * 100 : null);
  const inception = details.inceptionDate || brief?.dates?.inception;
  const inceptionDate = isCalendarDate(inception) ? inception : undefined;
  const expiryDate = isCalendarDate(brief?.dates?.expiry) ? brief.dates.expiry : undefined;
  const insured = details.cedent || party(brief?.parties?.cedent) || "Pending";
  const broker = details.broker || party(brief?.parties?.broker) || draft?.sender?.company || "Pending";
  const umr = details.umr || brief?.umr;
  const files = draft?.files ?? [];
  const attachments = files.map(file => file.fileName);
  const slip = files.find(file => file.documentType === "broker_slip");
  const intakeConfidence = confidence(draft?.intakeResult?.overallConfidence);
  const field = (label: string, value: string, key?: TreatyField, metadataLocator?: string): ExtractedField => {
    const candidate = key ? draft?.fieldExtractions?.[key] : undefined;
    const extraction = candidate && files.some(file => file.fileName === candidate.sourceFile) ? candidate : undefined;
    const sourceFile = extraction ? files.find(file => file.fileName === extraction.sourceFile) : slip;
    return {
      label, value, confidence: confidence(extraction?.confidence),
      source: {
        artifact: metadataLocator ? "Submission metadata" : extraction?.sourceFile || slip?.fileName || "Pending",
        locator: metadataLocator || extraction?.sourceLocator || "Source locator not reported",
        capturedAt: draft?.intakeResult?.createdAt || draft?.updatedAt || "Pending",
        extractor: metadataLocator ? undefined
          : [sourceFile?.provenance?.agentName, sourceFile?.provenance?.agentVersion].filter(Boolean).join(" ") || undefined,
      },
    };
  };
  const premiumDisplay = money(premium, currency) +
    (premium !== null && premiumChangePct !== null
      ? ` (${premiumChangePct > 0 ? "+" : ""}${premiumChangePct.toFixed(1)}% vs expiring)` : "");
  const structure = layers.length
    ? `${layers.length} layer${layers.length === 1 ? "" : "s"} · ${money(totalLimit, currency)}` : "Pending";
  return {
    id: result.submissionId, isSample: false, insured, broker,
    territory: brief?.programme?.territory || "Pending",
    peril: details.lineOfBusiness || brief?.programme?.type || "Pending",
    structure, currency, totalLimit, layers, premium, premiumDisplay, premiumChangePct,
    confidence: intakeConfidence, umr, inceptionDate, expiryDate, attachments,
    receivedAt: draft?.receivedAt || draft?.createdAt,
    owner: details.assignedUnderwriter || "Unassigned",
    status: result.workflowStatus === "exposure_reconstruction" ? "Exposure reconstruction"
      : result.needsReviewCount > 0 ? "Intake exception" : "Pricing review",
    exceptions: result.needsReviewCount,
    renewalDate: inceptionDate ? formatDate(inceptionDate) : "Pending",
    updatedAt: draft?.updatedAt || "Pending",
    orchestrationId: result.orchestrationId,
    fields: [
      field("Cedant", insured, "cedent"), field("Broker", broker, "broker"),
      field("UMR", umr || "Pending", "umr"),
      field("Treaty type", details.lineOfBusiness || brief?.programme?.type || "Pending", "lineOfBusiness"),
      field("Territory", brief?.programme?.territory || "Pending"),
      field("Currency", currency || "Pending"), field("Programme", structure),
      ...layers.map(layer => field(layer.name, `${money(layer.limit, currency)} xs ${money(layer.attachment, currency)}`)),
      field("Proposed premium", premiumDisplay),
      field("Inception", inceptionDate ? formatDate(inceptionDate) : "Pending", "inceptionDate"),
      field("Expiry", expiryDate ? formatDate(expiryDate) : "Pending"),
      field("Received", draft?.receivedAt || draft?.createdAt || "Pending", undefined, draft?.receivedAt ? "receivedAt" : "createdAt"),
      field("Attachments", attachments.length ? attachments.join(" · ") : "Pending", undefined, "files[].fileName"),
    ],
  };
}

export function savedSubmissionCard(draft: SubmissionDraft): TreatySubmission {
  return submissionCard({
    submissionId: draft.submissionId, draft,
    details: { ...EMPTY_TREATY_DETAILS(), ...draft.treatyDetails },
    needsReviewCount: draft.files.filter(file =>
      REQUIRED_DOCUMENT_TYPES.includes(file.documentType) && file.state === "needs_review").length,
    auditRecords: [],
    workflowStatus: draft.exposureReconstructionRequest || draft.intakeResult?.status === "READY_FOR_EXPOSURE_RECONSTRUCTION"
      ? "exposure_reconstruction" : undefined,
  });
}
