// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createSearchWorkflow } from "./search-workflow.mjs";

function fixture(source = "upload") {
  const submissions = new Map([["SUB-ONE/draft.json", { submissionId: "SUB-ONE", intakeTimeline: [] }]]);
  const results = new Map();
  const emit = vi.fn();
  const deps = { getBackend: () => ({ submissions, results }), emit,
    downloadJson: async (container, name) => {
      if (!container.has(name)) throw Object.assign(new Error("Missing"), { statusCode: 404 });
      return structuredClone(container.get(name));
    },
    uploadJson: async (container, name, value) => container.set(name, structuredClone(value)) };
  const prefix = "submission-intake/SUB-ONE/BATCH-ONE";
  results.set(`${prefix}/documents-read.json`, { fileCount: 5, durationSeconds: 0.2 });
  return { submissions, results, emit, refresh: createSearchWorkflow(deps),
    bundle: { submissionId: "SUB-ONE", source }, actor: { userId: "underwriter" }, prefix };
}
describe("parallel intake readiness", () => {
  it("publishes brief readiness without waiting for Search and emits Search once afterwards", async () => {
    const f = fixture();
    f.results.set(`${f.prefix}/brief.json`, { status: "briefReady", durationSeconds: 0.01, text: "Facts" });
    f.results.set(`${f.prefix}/search.json`, { searchStatus: "indexing" });
    await f.refresh(f.bundle, f.actor, "BATCH-ONE");
    expect(f.emit.mock.calls.map(call => call[2])).toEqual(["submission.ready"]);
    expect(f.submissions.get("SUB-ONE/draft.json").briefBatchId).toBe("BATCH-ONE");
    f.results.set(`${f.prefix}/search.json`, { searchStatus: "ready", chunkCounts: { slip: 87 }, durationSeconds: 1 });
    await f.refresh(f.bundle, f.actor, "BATCH-ONE");
    await f.refresh(f.bundle, f.actor, "BATCH-ONE");
    expect(f.emit.mock.calls.map(call => call[2])).toEqual(["submission.ready", "submission.searchReady"]);
    expect(f.submissions.get("SUB-ONE/draft.json").intakeTimeline.map(event => event.message)).toEqual([
      "Documents read (5 files, 0.2 s)", "Brief ready (0.0 s)", "Search index ready – 87 chunks (1.0 s)",
    ]);
  });
  it("orders ready before searchReady even if both artifacts arrive between polls", async () => {
    const f = fixture("email");
    f.results.set(`${f.prefix}/brief.json`, { status: "briefReady", durationSeconds: 0.02, text: "Facts" });
    f.results.set(`${f.prefix}/search.json`, { searchStatus: "ready", chunkCounts: { slip: 87 }, durationSeconds: 1 });
    await f.refresh(f.bundle, f.actor, "BATCH-ONE");
    expect(f.emit.mock.calls.map(call => call[2])).toEqual(["submission.ready"]);
    f.submissions.set(".intake/search-email/SUB-ONE.json", { status: "ready", chunkCounts: { email: 1 } });
    await f.refresh(f.bundle, f.actor, "BATCH-ONE");
    expect(f.emit.mock.lastCall[3]).toMatchObject({ chunkCounts: { slip: 87, email: 1 }, chunkCount: 88 });
  });
  it("records failed Search independently of successful brief readiness", async () => {
    const f = fixture();
    f.results.set(`${f.prefix}/brief.json`, { status: "briefReady", durationSeconds: 0.02, text: "Facts" });
    f.results.set(`${f.prefix}/search.json`, { searchStatus: "failed", durationSeconds: 1 });
    await f.refresh(f.bundle, f.actor, "BATCH-ONE");
    expect(f.submissions.get("SUB-ONE/draft.json")).toMatchObject({ briefStatus: "briefReady", searchStatus: "failed" });
    expect(f.emit.mock.calls.map(call => call[2])).toEqual(["submission.ready", "submission.searchFailed"]);
  });
  it("does not let a superseded batch overwrite current readiness", async () => {
    const f = fixture();
    f.submissions.set("SUB-ONE/draft.json", { activeIntakeBatchId: "BATCH-TWO", briefStatus: "processing", intakeTimeline: [] });
    f.results.set(`${f.prefix}/brief.json`, { status: "briefReady", durationSeconds: 0.02, text: "Old facts" });
    f.results.set(`${f.prefix}/search.json`, { searchStatus: "ready", chunkCounts: { slip: 1 }, durationSeconds: 1 });
    await f.refresh(f.bundle, f.actor, "BATCH-ONE");
    expect(f.emit).not.toHaveBeenCalled();
    expect(f.submissions.get("SUB-ONE/draft.json").briefStatus).toBe("processing");
  });
});
