import { randomUUID } from "node:crypto";

export function createSearchWorkflow(deps) {
  const optional = async (container, name) => {
    try { return await deps.downloadJson(container, name); }
    catch (error) { if (error.statusCode === 404) return null; throw error; }
  };
  return async function refresh(bundle, actor, batchId) {
    const { submissions, results } = deps.getBackend();
    const prefix = `submission-intake/${bundle.submissionId}/${batchId}`;
    const statePath = `${bundle.submissionId}/pipeline/${batchId}.json`;
    const [documents, brief, search, emailSearch, previous] = await Promise.all([
      optional(results, `${prefix}/documents-read.json`),
      optional(results, `${prefix}/brief.json`),
      optional(results, `${prefix}/search.json`),
      bundle.source === "email" ? optional(submissions, `.intake/search-email/${bundle.submissionId}.json`) : null,
      optional(submissions, statePath),
    ]);
    if (!documents && !brief && !search) return undefined;
    const current = await deps.downloadJson(submissions, `${bundle.submissionId}/draft.json`);
    if (current.activeIntakeBatchId && current.activeIntakeBatchId !== batchId) {
      return { searchStatus: search?.searchStatus ?? "indexing" };
    }
    const state = previous ? { ...previous } : { batchId, briefStatus: "processing", searchStatus: "indexing" };
    const timeline = [];
    const events = [];
    const add = (key, message, fields = {}) => {
      if (state[key]) return;
      state[key] = true;
      timeline.push({ id: randomUUID(), source: "system", occurredAt: new Date().toISOString(),
        intakeBatchId: batchId, pipelineEvent: key, message, ...fields });
    };
    if (documents) add("documentsObserved",
      `Documents read (${documents.fileCount} files, ${documents.durationSeconds.toFixed(1)} s)`,
      { durationSeconds: documents.durationSeconds });
    if (brief?.status === "briefReady" && !state.readyEmitted) {
      state.briefStatus = "briefReady";
      add("readyEmitted", `Brief ready (${brief.durationSeconds.toFixed(1)} s)`, { durationSeconds: brief.durationSeconds });
      events.push({ type: "submission.ready", briefStatus: "briefReady" });
    }
    const failed = search?.searchStatus === "failed" || emailSearch?.status === "failed";
    const ready = search?.searchStatus === "ready" &&
      (bundle.source !== "email" || emailSearch?.status === "ready");
    if (failed && !state.searchObserved) {
      state.searchStatus = "failed";
      add("searchObserved", "Search indexing failed; submission processing continues.",
        { searchStatus: "failed", durationSeconds: search?.durationSeconds ?? emailSearch?.durationSeconds });
      events.push({ type: "submission.searchFailed", searchStatus: "failed" });
    } else if (ready && state.readyEmitted && !state.searchObserved) {
      const counts = { ...search.chunkCounts, ...emailSearch?.chunkCounts };
      const chunkCount = Object.values(counts).reduce((sum, count) => sum + count, 0);
      state.searchStatus = "ready";
      state.chunkCounts = counts;
      add("searchObserved", `Search index ready – ${chunkCount} chunks (${search.durationSeconds.toFixed(1)} s)`,
        { searchStatus: "ready", chunkCount, chunkCounts: counts, durationSeconds: search.durationSeconds });
      events.push({ type: "submission.searchReady", searchStatus: "ready", chunkCounts: counts, chunkCount });
    }
    if (previous && JSON.stringify(previous) === JSON.stringify(state)) return { searchStatus: state.searchStatus };
    let superseded = false;
    const update = draft => {
      if (draft.activeIntakeBatchId && draft.activeIntakeBatchId !== batchId) {
        superseded = true;
        return draft;
      }
      draft.intakeTimeline ??= [];
      for (const entry of timeline) {
        if (!draft.intakeTimeline.some(existing => existing.intakeBatchId === batchId && existing.pipelineEvent === entry.pipelineEvent)) {
          draft.intakeTimeline.push(entry);
        }
      }
      draft.briefStatus = state.briefStatus;
      if (state.briefStatus === "briefReady") draft.briefBatchId = batchId;
      draft.searchStatus = state.searchStatus;
      draft.updatedAt = new Date().toISOString();
      return draft;
    };
    if (deps.updateDraft) await deps.updateDraft(bundle.submissionId, update);
    else await deps.uploadJson(submissions, `${bundle.submissionId}/draft.json`,
      update(await deps.downloadJson(submissions, `${bundle.submissionId}/draft.json`)));
    if (superseded) return { searchStatus: search?.searchStatus ?? "indexing" };
    await deps.uploadJson(submissions, statePath, state);
    for (const event of events) deps.emit(bundle, actor, event.type, event);
    return { searchStatus: state.searchStatus };
  };
}
