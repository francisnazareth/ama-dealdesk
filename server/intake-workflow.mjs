import { randomUUID } from "node:crypto";
import { hashCanonicalJson, INTAKE_STATUSES } from "./intake-status.mjs";

export const REQUIRED_DOCUMENT_TYPES = Object.freeze([
  "broker_slip",
  "exposure_schedule",
  "loss_triangles",
  "cat_model_outputs",
]);
export const REQUIRED_NORMALIZED_ARTIFACTS = Object.freeze([
  "treatyTerms",
  "exposure",
  "lossHistory",
  "catModelResults",
]);

export function intakeStateFromSubmission({ draft, files }) {
  const issues = files.flatMap((file) =>
    (file.issues ?? []).map((issue, index) => ({
      id:
        issue.id ??
        `${file.fileId ?? "file"}-${issue.category ?? "issue"}-${index}`,
      severity: issue.severity ?? "warning",
      category: issue.category ?? "data_quality",
      message: issue.message ?? String(issue),
      blocking: Boolean(issue.blocking),
      evidenceRefs: issue.evidenceRefs ?? [],
    })),
  );
  const normalizedIssues = Object.values(
    draft.normalizedArtifactSummaries ?? {},
  ).flatMap((summary) => summary.issues ?? []);
  const reconciliationBreaches = [...issues, ...normalizedIssues]
    .filter(
      (issue) =>
        issue.category === "source_total_reconciliation" &&
        issue.severity === "critical",
    )
    .map((issue) => issue.id ?? issue.message);

  return {
    requiredDocumentTypes: REQUIRED_DOCUMENT_TYPES,
    documents: files.map((file) => ({
      fileId: file.fileId,
      fileName: file.fileName,
      documentType: file.documentType,
      state: file.state,
    })),
    issues: [...issues, ...normalizedIssues],
    schemaValidationErrors: draft.schemaValidationErrors ?? [],
    reconciliationBreaches,
    overallConfidence: calculateOverallConfidence(files),
    treatyDetailsConfirmed: Boolean(draft.treatyDetailsConfirmed),
    handoffBuilt: Boolean(draft.exposureReconstructionRequest),
    normalizedArtifacts: draft.normalizedArtifacts ?? {},
  };
}

export function calculateOverallConfidence(files) {
  const required = files.filter((file) =>
    REQUIRED_DOCUMENT_TYPES.includes(file.documentType),
  );
  if (required.length === 0) return 0;
  return (
    required.reduce(
      (total, file) =>
        total +
        (typeof file.confidence === "number" ? file.confidence : 0),
      0,
    ) / required.length
  );
}

export function assertCanStartUnderwriting({
  requestedIntakeResultId,
  requestedVersion,
  latestIntakeResult,
  idempotencyKey,
  expectedIdempotencyKey,
}) {
  if (!idempotencyKey || idempotencyKey !== expectedIdempotencyKey) {
    throw new StartUnderwritingConflict(
      400,
      "A valid Idempotency-Key header is required.",
      latestIntakeResult,
    );
  }
  if (
    requestedIntakeResultId !== latestIntakeResult.intakeResultId ||
    requestedVersion !== latestIntakeResult.version
  ) {
    throw new StartUnderwritingConflict(
      409,
      "The intake result is stale. Refresh before starting underwriting.",
      latestIntakeResult,
    );
  }
  if (latestIntakeResult.status !== INTAKE_STATUSES.INTAKE_COMPLETE) {
    throw new StartUnderwritingConflict(
      409,
      "Intake is not complete.",
      latestIntakeResult,
    );
  }
  if (!latestIntakeResult.treatyDetailsConfirmed) {
    throw new StartUnderwritingConflict(
      409,
      "Treaty details must be confirmed before underwriting starts.",
      latestIntakeResult,
    );
  }
}

export function buildExposureReconstructionRequest({
  submissionId,
  intakeResult,
  draft,
  referenceContext,
  createdAt = new Date().toISOString(),
  requestId = `EXPOSURE-REQUEST-${randomUUID()}`,
}) {
  const artifacts = intakeResult.normalizedArtifacts ?? {};
  const missing = REQUIRED_NORMALIZED_ARTIFACTS.filter((name) => !artifacts[name]);
  if (missing.length > 0) {
    throw new Error(
      `Cannot build exposure reconstruction handoff; normalized artifacts missing: ${missing.join(", ")}`,
    );
  }
  const exposureTotals =
    draft.normalizedArtifactSummaries?.exposure?.totals ?? {};
  const request = {
    schemaName: "exposure-reconstruction-request",
    requestId,
    submissionId,
    treatyId: referenceContext?.treatyId ?? submissionId,
    ...(referenceContext ? { referenceContext } : {}),
    schemaVersion: "1.0.0",
    intakeResultId: intakeResult.intakeResultId,
    intakeResultVersion: intakeResult.version,
    correlationId: `${submissionId}:exposure-reconstruction:${intakeResult.version}`,
    idempotencyKey: expectedIdempotencyKey(
      submissionId,
      intakeResult.version,
    ),
    requestedAt: createdAt,
    inputs: {
      treatyTerms: artifacts.treatyTerms,
      exposure: artifacts.exposure,
      lossHistory: artifacts.lossHistory,
      catModelResults: artifacts.catModelResults,
      ...(artifacts.supportingEvidence
        ? { supportingEvidence: artifacts.supportingEvidence }
        : {}),
    },
    exposureSummary: {
      totals: Object.fromEntries(
        [
          "tivTotal",
          "priorTivTotal",
          "reconciledToSourceTotal",
          "reconciliationDelta",
        ]
          .filter((name) => exposureTotals[name] !== undefined)
          .map((name) => [name, exposureTotals[name]]),
      ),
    },
    priorYear: {
      treatyId: null,
      exposureDatasetId: null,
    },
    issuesCarriedForward: (intakeResult.issues ?? [])
      .filter((issue) =>
        ["critical", "warning"].includes(issue.severity),
      )
      .map((issue) => ({
        id: issue.id,
        severity: issue.severity,
        category: issue.category,
        message: issue.message,
        blocking: Boolean(issue.blocking),
        evidenceRefs: issue.evidenceRefs ?? [],
      })),
    escalationThresholds: {
      exposureDeltaPct: 0.1,
    },
    confidence: {
      overall: intakeResult.overallConfidence,
      byComponent: {
        treatyTerms:
          draft.normalizedArtifactSummaries?.treatyTerms?.confidence ?? 0,
        exposure:
          draft.normalizedArtifactSummaries?.exposure?.confidence ?? 0,
        lossHistory:
          draft.normalizedArtifactSummaries?.lossHistory?.confidence ?? 0,
        catModel:
          draft.normalizedArtifactSummaries?.catModelResults?.confidence ?? 0,
      },
    },
    provenance: {
      agentName: "submission-intake",
      agentVersion:
        draft.intakeProvenance?.agentVersion ?? "intake-3.0",
      modelDeployments: [
        draft.intakeProvenance?.modelDeployment,
      ].filter(Boolean),
      promptVersions: ["submission-intake-v2"],
      parserVersions: ["deterministic-normalizers-v1.0.0"],
    },
  };
  return {
    ...request,
    sha256: hashCanonicalJson(request),
  };
}

export function expectedIdempotencyKey(submissionId, intakeResultVersion) {
  return `${submissionId}:${intakeResultVersion}`;
}

export function orchestrationStartedEvent({
  request,
  requestBlobUrl,
  requestBlobSha256 = request.sha256,
  createdAt = new Date().toISOString(),
  eventId = `ORCHESTRATION-${randomUUID()}`,
}) {
  return {
    schemaName: "agent-message-envelope",
    schemaVersion: "1.0.0",
    messageId: eventId,
    messageType: "treaty.orchestration.started",
    correlationId: request.correlationId,
    causationId: request.intakeResultId,
    idempotencyKey: request.idempotencyKey,
    sentAt: createdAt,
    sender: {
      agentName: "submission-intake",
      agentVersion: request.provenance.agentVersion,
    },
    payload: {
      submissionId: request.submissionId,
      treatyId: request.treatyId,
      nextAgent: "exposure-reconstruction",
      request: {
        artifactId: request.requestId,
        schemaName: request.schemaName,
        schemaVersion: request.schemaVersion,
        uri: requestBlobUrl,
        sha256: requestBlobSha256,
      },
    },
  };
}

export class StartUnderwritingConflict extends Error {
  constructor(statusCode, message, latestIntakeResult) {
    super(message);
    this.statusCode = statusCode;
    this.latestIntakeResult = latestIntakeResult;
  }
}
