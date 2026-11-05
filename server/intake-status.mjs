import { createHash, randomUUID } from "node:crypto";

export const INTAKE_STATUSES = Object.freeze({
  INCOMPLETE_AWAITING_DOCUMENTS: "INCOMPLETE_AWAITING_DOCUMENTS",
  BLOCKED_HUMAN_REVIEW: "BLOCKED_HUMAN_REVIEW",
  INTAKE_COMPLETE: "INTAKE_COMPLETE",
  READY_FOR_EXPOSURE_RECONSTRUCTION: "READY_FOR_EXPOSURE_RECONSTRUCTION",
});

export const DEFAULT_BLOCKING_ISSUE_CATEGORIES = Object.freeze([
  "schema_validation",
  "source_total_reconciliation",
  "layer_terms_mismatch",
]);

export function deriveIntakeStatus(
  state,
  blockingIssueCategories = DEFAULT_BLOCKING_ISSUE_CATEGORIES,
) {
  const reasons = [];
  const requiredTypes = new Set(state.requiredDocumentTypes ?? []);
  const completedTypes = new Set(
    (state.documents ?? [])
      .filter((document) =>
        ["ready", "needs_review"].includes(document.state),
      )
      .map((document) => document.documentType),
  );
  const missingTypes = [...requiredTypes].filter(
    (documentType) => !completedTypes.has(documentType),
  );
  const unfinishedFiles = (state.documents ?? []).filter((document) =>
    ["uploading", "processing"].includes(document.state),
  );

  if (missingTypes.length > 0) {
    reasons.push({
      code: "required_documents_missing",
      message: `Required documents missing: ${missingTypes.join(", ")}`,
      evidenceRefs: missingTypes,
    });
  }
  if (unfinishedFiles.length > 0) {
    reasons.push({
      code: "stage_a_incomplete",
      message: `${unfinishedFiles.length} document(s) have not finished Stage A processing`,
      evidenceRefs: unfinishedFiles
        .map((document) => document.fileName)
        .filter(Boolean),
    });
  }
  if (reasons.length > 0) {
    return {
      status: INTAKE_STATUSES.INCOMPLETE_AWAITING_DOCUMENTS,
      reasons,
    };
  }

  if ((state.schemaValidationErrors ?? []).length > 0) {
    reasons.push({
      code: "schema_validation_failed",
      message: "A normalized intake artifact failed schema validation",
      evidenceRefs: state.schemaValidationErrors,
    });
  }
  if ((state.reconciliationBreaches ?? []).length > 0) {
    reasons.push({
      code: "reconciliation_breach",
      message: "A deterministic source reconciliation exceeded tolerance",
      evidenceRefs: state.reconciliationBreaches,
    });
  }
  const blockingIssues = (state.issues ?? []).filter(
    (issue) =>
      issue.blocking === true ||
      (issue.severity === "critical" &&
        blockingIssueCategories.includes(issue.category)),
  );
  if (blockingIssues.length > 0) {
    reasons.push({
      code: "blocking_issue",
      message: `${blockingIssues.length} blocking intake issue(s) require human review`,
      evidenceRefs: blockingIssues.map((issue) => issue.id ?? issue.message),
    });
  }
  if (
    typeof state.overallConfidence === "number" &&
    state.overallConfidence < 0.7
  ) {
    reasons.push({
      code: "overall_confidence_below_threshold",
      message: `Overall confidence ${Math.round(state.overallConfidence * 100)}% is below 70%`,
      evidenceRefs: [],
    });
  }
  if (reasons.length > 0) {
    return {
      status: INTAKE_STATUSES.BLOCKED_HUMAN_REVIEW,
      reasons,
    };
  }

  if (state.treatyDetailsConfirmed && state.handoffBuilt) {
    return {
      status: INTAKE_STATUSES.READY_FOR_EXPOSURE_RECONSTRUCTION,
      reasons: [
        {
          code: "handoff_ready",
          message:
            "Validated intake and confirmed treaty details are ready for exposure reconstruction",
          evidenceRefs: [],
        },
      ],
    };
  }

  return {
    status: INTAKE_STATUSES.INTAKE_COMPLETE,
    reasons: [
      {
        code: state.treatyDetailsConfirmed
          ? "handoff_not_built"
          : "treaty_details_confirmation_required",
        message: state.treatyDetailsConfirmed
          ? "Intake is complete; build the exposure reconstruction handoff"
          : "Intake is complete; the underwriter must confirm treaty details",
        evidenceRefs: [],
      },
    ],
  };
}

export function createIntakeResult({
  submissionId,
  version,
  state,
  previousIntakeResultId,
  blockingIssueCategories = DEFAULT_BLOCKING_ISSUE_CATEGORIES,
  createdAt = new Date().toISOString(),
}) {
  const derived = deriveIntakeStatus(state, blockingIssueCategories);
  const intakeResultId = `INTAKE-${randomUUID()}`;
  const result = {
    schemaName: "intake-result",
    schemaVersion: "1.0.0",
    intakeResultId,
    submissionId,
    version,
    status: derived.status,
    statusReasons: derived.reasons,
    createdAt,
    previousIntakeResultId: previousIntakeResultId ?? null,
    treatyDetailsConfirmed: Boolean(state.treatyDetailsConfirmed),
    normalizedArtifacts: state.normalizedArtifacts ?? {},
    issues: state.issues ?? [],
    overallConfidence: state.overallConfidence ?? 0,
  };
  return {
    ...result,
    sha256: hashCanonicalJson(result),
  };
}

export function hashCanonicalJson(value) {
  return createHash("sha256")
    .update(JSON.stringify(sortKeys(value)))
    .digest("hex");
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortKeys(value[key])]),
  );
}
