import { createHash } from "node:crypto";
import { captureArtifactValues, deterministicModel, normalizeTrailEvent } from "./value-provenance.mjs";
import { canonicalJson } from "./governance-workflow.mjs";
import { ReviewError, reviewCsv } from "./review-store.mjs";
import { validateContract } from "./contract-validator.mjs";

const digest = value => createHash("sha256").update(String(value)).digest("hex");
export const reviewCaptureId = artifact => `capture-${digest(canonicalJson(artifact))}`;

export async function registerReviewRun(store, treatyId, runId, submissionId = null) {
  const id = `run-${digest(runId)}`;
  const existing = await store.read(treatyId, id);
  if (existing) {
    if (existing.body.submissionId !== submissionId) throw new ReviewError(409, "The review run identity changed.");
    return;
  }
  try { await store.create(treatyId, id, "ReviewRun", { runId, submissionId, firstRecordedAt: store.now() }); }
  catch (error) {
    if (!(error instanceof ReviewError) || error.status !== 409) throw error;
    const winner = await store.read(treatyId, id);
    if (winner?.body.runId !== runId || winner.body.submissionId !== submissionId) throw error;
  }
}

export async function captureReviewArtifact(store, context, { legacy = false } = {}) {
  const { artifact, treatyId, runId, submissionId } = context;
  const captureId = reviewCaptureId(artifact);
  const previous = await store.read(treatyId, captureId);
  if (previous) return [];
  const projected = captureArtifactValues(context);
  const values = [];
  for (const value of projected) values.push((await store.read(treatyId, value.valueId))?.body ?? value);
  await registerReviewRun(store, treatyId, runId, submissionId ?? null);
  await store.saveValues(treatyId, values);
  const artifactId = artifact.resultId ?? artifact.intakeResultId ?? artifact.id;
  const affected = event => {
    const object = event.findingId ?? event.details?.layer ?? event.details?.clauseId;
    if (!object) return values.map(value => value.valueId);
    const findingIndex = artifact.findings?.findIndex(finding => finding.findingId === object);
    const clauseIndex = artifact.clauses?.findIndex(clause => clause.clauseId === object);
    return values.filter(value => value.label.includes(object) ||
      (findingIndex >= 0 && value.path.startsWith(`/findings/${findingIndex}/`)) ||
      (clauseIndex >= 0 && value.path === `/clauses/${clauseIndex}`)).map(value => value.valueId);
  };
  const savedIds = new Set((await store.trail(treatyId)).events.map(event => event.eventId));
  for (const event of artifact.auditEvents ?? []) {
    if (savedIds.has(`artifact:${event.eventId}`)) continue;
    const record = normalizeTrailEvent(event, { runId, legacy, valueIds: affected(event),
      identity: context.eventIds?.includes(event.eventId) ? context.identity : undefined,
      producer: values.find(value => value.producedBy.name)?.producedBy });
    record.eventId = `artifact:${event.eventId}`;
    if (record.actor.type === "Agent" && !event.llm) record.model = deterministicModel();
    await store.append(treatyId, record);
  }
  const model = values.find(value => value.producedBy.name)?.model;
  await store.append(treatyId, {
    ...normalizeTrailEvent({
      eventId: `artifact:${artifactId}:${digest(canonicalJson(artifact))}`,
      treatyId, timestamp: artifact.provenance?.timestamps?.completedAt ?? artifact.completedAt ?? artifact.createdAt,
      type: artifact.docType ? "ArtifactEvidenceCaptured" : "IntakeEvidenceCaptured",
      actor: { type: "agent", agent: values[0]?.producedBy.name ?? "atlas-workflow" },
      payload: { resultId: artifactId, before: artifact.supersedesResultId ?? artifact.supersedesDraftId ?? null,
        after: artifactId },
    }, { runId, legacy, valueIds: values.map(value => value.valueId) }),
    ...(model ? { model } : {}),
  });
  await store.create(treatyId, captureId, "ReviewCapture", { artifactId, runId, submissionId: submissionId ?? null,
    valueIds: values.map(value => value.valueId) });
  return values;
}

export async function linkSubmissionReview(store, treatyId, submissionId) {
  if (!submissionId || treatyId === submissionId) return;
  await store.create(submissionId, "treaty-link", "ReviewTreatyLink", { treatyId });
  const original = await store.trail(submissionId);
  if (!original.verification.verified) throw new ReviewError(409, "The submission audit trail is broken.");
  const linkId = `link-${digest(`${submissionId}:${original.verification.headHash}`)}`;
  if (await store.read(treatyId, linkId)) return;
  await registerReviewRun(store, treatyId, submissionId, submissionId);
  for (const event of original.events) {
    const { sequence, recordedAt, previousHash, eventHash, schemaVersion, treatyId: originalTreaty, ...body } = event;
    void sequence; void recordedAt; void previousHash; void eventHash; void schemaVersion; void originalTreaty;
    await store.append(treatyId, { ...body, eventId: `submission:${submissionId}:${event.eventId}`, runId: submissionId });
  }
  for (const value of await store.values(submissionId)) {
    await store.saveValues(treatyId, [{ ...value, treatyId }]);
  }
  await store.create(treatyId, linkId, "ReviewLink", { submissionId, sourceHeadHash: original.verification.headHash });
}

export function createReviewApi({ getStore, loadContext, authorize }) {
  return async function handleReviewApi(request, response, pathname) {
    const match = /^\/api\/treaties\/([^/]+)\/(decision-trail(?:\/export)?|provenance(?:\/([^/]+))?)$/.exec(pathname);
    if (!match) return false;
    if (request.method !== "GET") throw new ReviewError(405, "Review records are read-only.");
    const identity = authorize(request);
    const referenceId = decodeURIComponent(match[1]);
    if (!/^[A-Za-z0-9._-]{1,160}$/.test(referenceId)) throw new ReviewError(400, "The treaty reference is invalid.");
    const context = await loadContext(referenceId, identity);
    const store = await getStore();
    const { treatyId } = context;
    const params = new URL(request.url, "http://localhost").searchParams;
    if (match[2].startsWith("provenance")) {
      const value = await store.value(treatyId, { valueId: match[3] ? decodeURIComponent(match[3]) : null,
        artifactId: params.get("artifactId"), path: params.get("path") });
      if (!value) throw new ReviewError(404, "Source not captured");
      response.writeHead(200, { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(value));
      return true;
    }
    const { events, verification } = await store.trail(treatyId);
    const runs = await store.list(treatyId, "ReviewRun", "run-");
    const evidence = { schemaVersion: "1.14.0", treatyId,
      runs: runs.sort((a, b) => a.firstRecordedAt.localeCompare(b.firstRecordedAt)), events, verification };
    validateContract("review-evidence", evidence);
    if (match[2].endsWith("/export")) {
      const format = params.get("format") ?? "json";
      if (!["json", "csv"].includes(format)) throw new ReviewError(400, "Choose JSON or CSV export.");
      response.writeHead(200, {
        "Cache-Control": "no-store",
        "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${treatyId.replace(/[^A-Za-z0-9._-]/g, "_")}-decision-trail.${format}"`,
        "X-Content-Type-Options": "nosniff",
      });
      // Exports deliberately ignore UI run/actor filters and include the verification result.
      response.end(format === "csv" ? reviewCsv(events, verification) : JSON.stringify(evidence, null, 2));
    } else {
      response.writeHead(200, { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(evidence));
    }
    return true;
  };
}
