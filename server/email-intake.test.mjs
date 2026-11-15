// @vitest-environment node
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { Readable } from "node:stream";
import { zipSync, strToU8 } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmailIntake } from "./email-intake.mjs";
import { createSubmissionId, extractZipToTemp, safeFileName, mergeEmailExtraction } from "./submission-api.mjs";

const fixture = JSON.parse(await readFile(new URL("./fixtures/email-submission.json", import.meta.url), "utf8"));
const key = "test-only-intake-key";
const storageError = statusCode => Object.assign(new Error("Storage operation failed"), { statusCode });
it("hydrates extracted email details without overwriting provided UMR, manual values or edited provenance", () => {
  const edited = { state: "edited", originalValue: "Old cedent" };
  const draft = { treatyDetails: { umr: fixture.umr, broker: "Wharfside Re Brokers", cedent: "" }, fieldExtractions: { cedent: edited } };
  const merged = mergeEmailExtraction(draft, [{
    extracted: { umr: "WRONG", broker: "Different broker", cedent: "AI cedent", inceptionDate: "2027-01-01" },
    fieldExtractions: { cedent: { state: "ai" }, inceptionDate: { state: "ai" } },
  }]);
  expect(merged).toMatchObject({ treatyDetails: { umr: fixture.umr, broker: "Wharfside Re Brokers", cedent: "", inceptionDate: "2027-01-01" },
    fieldExtractions: { cedent: edited, inceptionDate: { state: "ai" } } });
  expect(draft.treatyDetails).not.toHaveProperty("inceptionDate");
});
function backend() {
  const data = new Map(), leases = new Map();
  let failOn = "";
  const submissions = {
    getBlockBlobClient(name) {
      return {
        url: `https://private.invalid/submissions/${name}`,
        async uploadData(content, options = {}) {
          options.abortSignal?.throwIfAborted();
          if (failOn && name.includes(failOn)) throw storageError(503);
          if (options.conditions?.ifNoneMatch === "*" && data.has(name)) throw storageError(412);
          if (leases.has(name) && options.conditions?.leaseId !== leases.get(name)) throw storageError(412);
          data.set(name, Buffer.from(content));
        },
        getBlobLeaseClient() {
          const leaseId = randomUUID();
          return {
            leaseId,
            async acquireLease() {
              if (leases.has(name)) throw storageError(409);
              leases.set(name, leaseId);
            },
            async renewLease() { if (leases.get(name) !== leaseId) throw storageError(412); },
            async releaseLease() {
              if (leases.get(name) !== leaseId) throw storageError(412);
              leases.delete(name);
            },
          };
        },
      };
    },
    async deleteBlob(name) { if (!data.delete(name)) throw storageError(404); },
    async *listBlobsFlat({ prefix }) { for (const name of data.keys()) if (name.startsWith(prefix)) yield { name }; },
  };
  const uploadJson = (container, name, value, options) => container.getBlockBlobClient(name).uploadData(Buffer.from(JSON.stringify(value)), options);
  const downloadJson = async (_container, name) => {
    if (!data.has(name)) throw storageError(404);
    return JSON.parse(data.get(name).toString());
  };
  const deps = {
    getBackend: () => ({ submissions }), uploadJson, downloadJson, extractZip: extractZipToTemp, safeFileName, createSubmissionId,
    saveFileMetadata: (container, value, options) => uploadJson(container, `${value.submissionId}/files/${value.fileId}.json`, value, options),
    emit: vi.fn(), log: vi.fn(), hasAnalysis: vi.fn(async () => false),
    startIntake: vi.fn(async bundle => ({ files: bundle.files.map(file => ({ fileId: file.fileId, documentType: file.role })) })),
  };
  return { deps, data, failAt: name => { failOn = name; }, read: name => downloadJson(submissions, name) };
}

describe("Logic App email intake HTTP and durable work", () => {
  let storage, intake, server, baseURL;
  const post = (body = fixture, suppliedKey = key) => fetch(`${baseURL}/api/intake/submissions`, {
    method: "POST", headers: { "Content-Type": "application/json", ...(suppliedKey ? { "x-atlas-intake-key": suppliedKey } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const status = id => fetch(`${baseURL}/api/intake/submissions/${id}`, { headers: { "x-atlas-intake-key": key } }).then(response => response.json());
  const retry = (id, suppliedKey = key) => fetch(`${baseURL}/api/intake/submissions/${id}/retry`, {
    method: "POST", headers: suppliedKey ? { "x-atlas-intake-key": suppliedKey } : {},
  });
  beforeEach(async () => {
    vi.stubEnv("ATLAS_INTAKE_KEY", key);
    storage = backend();
    intake = createEmailIntake(storage.deps);
    server = createServer((request, response) => {
      void intake.handle(request, response, new URL(request.url, "http://localhost").pathname).then(handled => {
        if (!handled) { response.writeHead(404); response.end(); }
      });
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    baseURL = `http://127.0.0.1:${server.address().port}`;
  });
  afterEach(async () => {
    intake.stop();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    vi.unstubAllEnvs();
  });
  it("accepts five documents within five seconds, saves private evidence and deduplicates without side effects", async () => {
    vi.stubEnv("ATLAS_INTAKE_OWNER_ID", undefined);
    vi.stubEnv("ATLAS_INTAKE_OWNER_EMAIL", undefined);
    const started = performance.now(), response = await post();
    expect(response.status).toBe(202);
    expect(performance.now() - started).toBeLessThan(5000);
    const accepted = await response.json();
    expect(accepted.files.map(file => file.role)).toEqual(["broker_slip", "exposure_schedule", "loss_triangles", "cat_model_outputs", "supporting"]);
    const emailPath = [...storage.data.keys()].find(name => name.endsWith("/email.json"));
    expect(emailPath).toMatch(/^submissions\/B9999MRB2701401\/\d{8}-\d{6}\/email\.json$/);
    const email = await storage.read(emailPath);
    expect(email).toEqual(Object.fromEntries(["from", "to", "cc", "subject", "receivedAt", "internetMessageId", "body"].map(name => [name, fixture[name]])));
    const draft = await storage.read(`${accepted.submissionId}/draft.json`);
    expect(draft.createdBy).toEqual({ userId: "usr-underwriter", email: "charloette@alpenkreuz.ch" });
    expect(draft.intakeTimeline[0]).toMatchObject({
      message: "Submission received by email from Andre Lawson, Wharfside Re Brokers · UMR B9999MRB2701401 · 5 files",
      source: "email", evidenceRef: fixture.internetMessageId,
    });
    expect(await status(accepted.submissionId)).toMatchObject({ status: "accepted", timelineCount: 1 });
    expect(storage.deps.startIntake).not.toHaveBeenCalled();
    const count = storage.data.size;
    const duplicate = await post();
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toEqual({ submissionId: accepted.submissionId, status: "duplicate" });
    expect(storage.data.size).toBe(count);
    expect(storage.deps.emit).toHaveBeenCalledTimes(1);
    expect(storage.deps.emit.mock.calls[0][0]).toMatchObject({ submissionId: accepted.submissionId, source: "email", sender: { displayName: "Andre Lawson", company: "Wharfside Re Brokers" } });
    expect(JSON.stringify(storage.deps.log.mock.calls)).not.toContain(key);
    expect(JSON.stringify(storage.deps.log.mock.calls)).not.toContain("c2xpcA==");
  });
  it("accepts email with Search enabled, preserves its saved job and emits its receipt exactly once", async () => {
    storage.deps.indexEmail = vi.fn(async () => ({ email: 1 }));
    const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(fixture))]), {
      method: "POST", headers: { "content-type": "application/json", "x-atlas-intake-key": key },
    });
    const response = { writeHead: vi.fn(), end: vi.fn() };
    await intake.handle(request, response, "/api/intake/submissions");
    expect(response.writeHead.mock.calls.map(([code]) => code)).toEqual([202]);
    const accepted = JSON.parse(response.end.mock.calls[0][0]);
    expect(await storage.read(`.intake/jobs/${accepted.submissionId}.json`)).toMatchObject({ status: "accepted" });
    expect(storage.deps.emit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ submissionId: accepted.submissionId, source: "email" }),
      expect.any(Object), "submission.received",
    );
    await vi.waitFor(async () => {
      expect(await storage.read(`.intake/search-email/${accepted.submissionId}.json`)).toMatchObject({ status: "ready" });
    });
    expect(storage.deps.indexEmail).toHaveBeenCalledOnce();
    expect(storage.deps.log.mock.calls.filter(([level]) => level === "error")).toEqual([]);
  });
  it("accepts messageId as an alias and deduplicates a canonical replay after a restart", async () => {
    const alias = { ...fixture, messageId: fixture.internetMessageId };
    delete alias.internetMessageId;
    const response = await post(alias);
    expect(response.status).toBe(202);
    const accepted = await response.json();
    expect(await storage.read(`${accepted.submissionId}/draft.json`)).toMatchObject({
      internetMessageId: fixture.internetMessageId,
    });
    intake.stop();
    intake = createEmailIntake(storage.deps);
    const count = storage.data.size;
    const duplicate = await post(fixture);
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toEqual({ submissionId: accepted.submissionId, status: "duplicate" });
    expect(storage.data.size).toBe(count);
    expect(storage.deps.emit).toHaveBeenCalledOnce();
    expect(storage.deps.startIntake).not.toHaveBeenCalled();
  });
  it.each(["ready", "failed"])("recovers pending email Search jobs without blocking document intake when Search becomes %s", async outcome => {
    const accepted = await (await post()).json();
    intake.stop();
    const job = await storage.read(`.intake/jobs/${accepted.submissionId}.json`);
    const path = `.intake/search-email/${accepted.submissionId}.json`;
    storage.data.set(path, Buffer.from(JSON.stringify({ bundle: job.bundle, status: "pending" })));
    storage.deps.indexEmail = outcome === "ready"
      ? vi.fn(async () => ({ email: 1 }))
      : vi.fn(async () => { throw new Error("Search is temporarily unavailable"); });
    await createEmailIntake(storage.deps).runPending();
    expect(storage.deps.startIntake).toHaveBeenCalledExactlyOnceWith(job.bundle, {
      actor: job.actor, archiveFileId: job.batchId,
    });
    expect(await status(accepted.submissionId)).toMatchObject({ status: "completed" });
    await vi.waitFor(async () => {
      expect(await storage.read(path)).toMatchObject({ status: outcome });
    });
    expect(storage.deps.indexEmail).toHaveBeenCalledOnce();
    if (outcome === "failed") {
      expect(storage.deps.log).toHaveBeenCalledWith(
        "error", "Email Search indexing failed", expect.objectContaining({ submissionId: accepted.submissionId }),
      );
    }
  });
  it.each([undefined, "wrong-key"])("rejects missing/wrong keys on both endpoints", async supplied => {
    expect((await post(fixture, supplied ?? "")).status).toBe(401);
    expect((await fetch(`${baseURL}/api/intake/submissions/SUB-missing`, { headers: supplied ? { "x-atlas-intake-key": supplied } : {} })).status).toBe(401);
    expect(storage.data.size).toBe(0);
  });
  it("accepts the Logic App mapping when connector sizes differ from the actual attachment bytes", async () => {
    const workflow = JSON.parse(await readFile(new URL("../infra/modules/broker-email-intake.workflow.json", import.meta.url), "utf8"));
    const expression = workflow.actions.Files.inputs.select.size.slice(1).replaceAll("?[", "?.[");
    const originals = fixture.files.map((file, index) => {
      const bytes = Buffer.alloc(33693 + index, index);
      return { file, bytes, attachment: { ...file, size: bytes.length + 466, contentBytes: bytes.toString("base64") } };
    });
    const files = originals.map(({ attachment }) => ({
      ...attachment,
      size: runInNewContext(expression, {
        item: () => attachment,
        length: value => value.length,
        mul: (a, b) => a * b,
        div: (a, b) => Math.trunc(a / b),
        sub: (a, b) => a - b,
        replace: (value, search, replacement) => value.replaceAll(search, replacement),
      }, { timeout: 100 }),
    }));
    const response = await post({ ...fixture, files });
    expect(response.status).toBe(202);
    const accepted = await response.json();
    const savedFiles = await Promise.all([...storage.data.keys()]
      .filter(name => name.startsWith(`${accepted.submissionId}/files/`))
      .map(name => storage.read(name)));
    for (const original of originals) {
      const metadata = savedFiles.find(file => file.fileName === original.file.name);
      expect(metadata.size).toBe(original.bytes.length);
      expect(storage.data.get(metadata.blobName)).toEqual(original.bytes);
    }
  });
  it.each([
    ["no files", { ...fixture, files: [] }],
    ["invalid base64", { ...fixture, files: [{ ...fixture.files[0], contentBytes: "!!!!" }] }],
    ["wrong declared size", { ...fixture, files: [{ ...fixture.files[0], size: 99 }] }],
    ["unsupported extension", { ...fixture, files: [{ ...fixture.files[0], name: "script.exe" }] }],
    ["missing UMR", { ...fixture, umr: undefined, subject: "No reference" }],
    ["malformed JSON", "{"],
  ])("returns a clear 400 for %s", async (_label, payload) => {
    const response = await post(payload);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBeTruthy();
    expect(storage.data.size).toBe(0);
  });
  it("returns 413 for a 31 MB body without writing to storage", async () => {
    const response = await post({ ...fixture, body: "x".repeat(31 * 1024 * 1024) });
    expect(response.status).toBe(413);
    expect(storage.data.size).toBe(0);
  });
  it("expands an emailed ZIP, ignores signature images, accepts missing roles and falls back for unknown senders", async () => {
    const archive = Buffer.from(zipSync({ "Broker Slip.pdf": strToU8("pdf"), "Risk Survey.docx": strToU8("survey"), "image001.png": strToU8("image") }));
    await expect(extractZipToTemp(archive)).rejects.toThrow("not a supported document type");
    const response = await post({ ...fixture, from: "unknown@example.invalid", umr: undefined, files: [
      { name: "bundle.zip", contentType: "application/zip", size: archive.length, contentBytes: archive.toString("base64") },
      { name: "image001.png", contentType: "image/png", isInline: true },
    ] });
    expect(response.status).toBe(202);
    const accepted = await response.json();
    expect(accepted.files.map(file => file.role)).toEqual(["broker_slip", "supporting"]);
    const job = await storage.read(`.intake/jobs/${accepted.submissionId}.json`);
    expect(job.bundle.sender).toMatchObject({ displayName: "unknown@example.invalid", company: "Unknown broker" });
    await intake.runJob(`.intake/jobs/${accepted.submissionId}.json`);
    expect(storage.deps.startIntake.mock.calls[0][0].files).toHaveLength(2);
  });
  it("preserves ZIP-only CSV/XLS compatibility without allowing them as direct email attachments", async () => {
    const archive = Buffer.from(zipSync({ "Exposure Schedule.csv": strToU8("id,value\n1,42"), "Loss Triangles.xls": strToU8("test spreadsheet") }));
    const response = await post({ ...fixture, files: [{ name: "bundle.zip", contentType: "application/zip", size: archive.length, contentBytes: archive.toString("base64") }] });
    expect(response.status).toBe(202);
    expect((await response.json()).files.map(file => file.role)).toEqual(["exposure_schedule", "loss_triangles"]);
    expect((await post({ ...fixture, internetMessageId: "<direct-csv>", files: [{ ...fixture.files[0], name: "Exposure.csv" }] })).status).toBe(400);
  });
  it("reports storage failure with correlation ID, cleans only its staging paths and permits retry", async () => {
    storage.data.set("unrelated/evidence.pdf", Buffer.from("keep"));
    storage.failAt("/email.json");
    const response = await post();
    expect(response.status).toBe(500);
    expect((await response.json()).correlationId).toBeTruthy();
    expect([...storage.data.keys()]).toEqual(["unrelated/evidence.pdf"]);
    expect(storage.deps.emit).not.toHaveBeenCalled();
    storage.failAt("");
    expect((await post()).status).toBe(202);
  });
  it.each(["accepted", "processing"])("recovers %s jobs after restart and records completed status through the shared pipeline", async initialStatus => {
    const accepted = await (await post()).json();
    intake.stop();
    intake = createEmailIntake(storage.deps);
    const jobPath = `.intake/jobs/${accepted.submissionId}.json`;
    const job = await storage.read(jobPath);
    storage.data.set(jobPath, Buffer.from(JSON.stringify({ ...job, status: initialStatus })));
    await intake.runJob(jobPath);
    await intake.runJob(jobPath);
    expect(storage.deps.startIntake).toHaveBeenCalledTimes(1);
    expect(storage.deps.startIntake.mock.calls[0][0]).toMatchObject({ source: "email", umr: fixture.umr, receivedAt: fixture.receivedAt });
    expect(await status(accepted.submissionId)).toMatchObject({ status: "completed", timelineCount: 2 });
  });
  it("does not process a job before its message claim is committed", async () => {
    const accepted = await (await post()).json(), name = `.intake/jobs/${accepted.submissionId}.json`;
    const job = await storage.read(name);
    storage.data.set(job.messagePath, Buffer.from(JSON.stringify({ submissionId: accepted.submissionId, status: "saving" })));
    await intake.runJob(name);
    expect(storage.deps.startIntake).not.toHaveBeenCalled();
  });
  it("uses a blob lease to prevent two instances processing the same submission", async () => {
    const accepted = await (await post()).json();
    intake.stop();
    let finish, entered;
    const started = new Promise(resolve => { entered = resolve; });
    const result = new Promise(resolve => { finish = resolve; });
    storage.deps.startIntake.mockImplementationOnce(bundle => {
      entered(bundle);
      return result;
    });
    const name = `.intake/jobs/${accepted.submissionId}.json`, first = intake.runJob(name);
    const bundle = await started;
    expect(await status(accepted.submissionId)).toMatchObject({ status: "processing" });
    await createEmailIntake(storage.deps).runJob(name);
    expect(storage.deps.startIntake).toHaveBeenCalledTimes(1);
    finish({ files: bundle.files.map(file => ({ fileId: file.fileId, documentType: file.role })) });
    await first;
    expect(await status(accepted.submissionId)).toMatchObject({ status: "completed" });
    expect(storage.deps.log.mock.calls.some(([, message]) => message.includes("lease release failed"))).toBe(false);
  });
  it("records background failure in status, timeline and file metadata", async () => {
    storage.deps.startIntake.mockRejectedValueOnce(new Error("worker unavailable"));
    const accepted = await (await post()).json();
    await intake.runJob(`.intake/jobs/${accepted.submissionId}.json`);
    expect(await status(accepted.submissionId)).toMatchObject({ status: "failed", error: expect.any(String), correlationId: expect.any(String), timelineCount: 2 });
    const draft = await storage.read(`${accepted.submissionId}/draft.json`);
    expect(draft.intakeTimeline.at(-1).message).toContain("Email intake failed");
    const job = await storage.read(`.intake/jobs/${accepted.submissionId}.json`);
    expect((await storage.read(`${accepted.submissionId}/files/${job.bundle.files[0].fileId}.json`)).state).toBe("failed");
  });
  it("keeps slow work pending and reconciles the same batch after an instance restart", async () => {
    const accepted = await (await post()).json(), name = `.intake/jobs/${accepted.submissionId}.json`;
    intake.stop();
    const original = await storage.read(name);
    storage.deps.startIntake.mockResolvedValueOnce({ status: "processing" });
    await intake.runJob(name);
    expect(await status(accepted.submissionId)).toMatchObject({ status: "processing", timelineCount: 1 });
    expect(await status(accepted.submissionId)).not.toHaveProperty("error");

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 181_000);
      const restarted = createEmailIntake(storage.deps);
      await restarted.runPending();
      expect(await status(accepted.submissionId)).toMatchObject({ status: "completed", timelineCount: 2 });
      expect((await storage.read(name)).batchId).toBe(original.batchId);
      expect(storage.deps.startIntake).toHaveBeenLastCalledWith(original.bundle, {
        actor: original.actor, archiveFileId: original.batchId,
      });
      await restarted.runPending();
      expect(storage.deps.startIntake).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it("reconciles previously failed jobs only when their original analysis has arrived", async () => {
    const accepted = await (await post()).json(), name = `.intake/jobs/${accepted.submissionId}.json`;
    intake.stop();
    const job = await storage.read(name);
    storage.data.set(name, Buffer.from(JSON.stringify({ ...job, status: "failed", error: "Legacy timeout", correlationId: "original-correlation" })));
    const restarted = createEmailIntake(storage.deps);
    await restarted.runPending();
    expect(storage.deps.startIntake).not.toHaveBeenCalled();
    storage.deps.hasAnalysis.mockResolvedValue(true);
    await restarted.runPending();
    const completed = await storage.read(name);
    expect(completed).toMatchObject({ status: "completed", batchId: job.batchId, bundle: job.bundle });
    expect(completed).not.toHaveProperty("error");
    expect(completed).not.toHaveProperty("correlationId");
    expect((await post()).status).toBe(200);
  });
  it("durably queues browser bundles without an intake key and does not block other ready jobs", async () => {
    vi.stubEnv("ATLAS_INTAKE_KEY", undefined);
    const bundle = { submissionId: "SUB-browser", source: "upload", files: [{ fileId: "file", name: "Broker Slip.pdf", role: "broker_slip" }] };
    const options = { actor: { userId: "underwriter" }, archiveFileId: "batch" };
    await intake.queueBundle(bundle, options);
    intake.stop();
    await intake.queueBundle(bundle, options);
    intake.stop();
    const readyBundle = { ...bundle, submissionId: "SUB-ready" };
    await intake.queueBundle(readyBundle, options);
    intake.stop();
    storage.deps.startIntake.mockImplementation(async value => value.submissionId === "SUB-browser"
      ? { status: "processing" }
      : { files: value.files.map(file => ({ fileId: file.fileId, documentType: file.role })) });
    await createEmailIntake(storage.deps).runPending();
    expect(await storage.read(".intake/jobs/SUB-browser/batch.json")).toMatchObject({ status: "processing" });
    expect(await storage.read(".intake/jobs/SUB-ready/batch.json")).toMatchObject({ status: "completed" });
    expect(storage.deps.startIntake).toHaveBeenCalledTimes(2);
  });
  it("retries a failed intake with a fresh batch but the same submission, files, evidence and deduplication claim", async () => {
    storage.deps.startIntake.mockRejectedValueOnce(new Error("invalid model JSON"));
    const accepted = await (await post()).json(), name = `.intake/jobs/${accepted.submissionId}.json`;
    intake.stop();
    await intake.runJob(name);
    const failed = await storage.read(name), originalDraft = await storage.read(`${accepted.submissionId}/draft.json`);
    const originals = [...storage.data].filter(([path]) => path.startsWith(`submissions/${fixture.umr}/`));

    const response = await retry(accepted.submissionId);
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ submissionId: accepted.submissionId, status: "accepted", files: accepted.files });
    const restarted = await storage.read(name);
    expect(restarted.batchId).not.toBe(failed.batchId);
    expect(restarted).toMatchObject({ bundle: failed.bundle, actor: failed.actor, messagePath: failed.messagePath, retryCount: 1 });
    expect(restarted).not.toHaveProperty("error");
    const archive = await storage.read(`${accepted.submissionId}/files/${restarted.batchId}.json`);
    expect(archive.processingFiles.map(file => file.fileId)).toEqual(failed.bundle.files.map(file => file.fileId));
    const draft = await storage.read(`${accepted.submissionId}/draft.json`);
    expect(draft.intakeTimeline.slice(0, originalDraft.intakeTimeline.length)).toEqual(originalDraft.intakeTimeline);
    expect(draft.intakeTimeline.at(-1)).toMatchObject({ source: "email", evidenceRef: fixture.internetMessageId });
    expect((await post()).status).toBe(200);
    for (const [path, content] of originals) expect(storage.data.get(path)).toEqual(content);
    expect([...storage.data.keys()].filter(path => path.endsWith("/draft.json"))).toHaveLength(1);

    await intake.runJob(name);
    expect(storage.deps.startIntake).toHaveBeenLastCalledWith(failed.bundle, { actor: failed.actor, archiveFileId: restarted.batchId });
    expect(await status(accepted.submissionId)).toMatchObject({ status: "completed", timelineCount: 4 });
    expect((await retry(accepted.submissionId)).status).toBe(409);
  });
  it("protects retry with intake authentication and rejects missing, active or leased jobs", async () => {
    const accepted = await (await post()).json(), name = `.intake/jobs/${accepted.submissionId}.json`;
    intake.stop();
    const before = Buffer.from(storage.data.get(name));
    expect((await retry(accepted.submissionId, "")).status).toBe(401);
    expect((await retry("SUB-NOT-FOUND")).status).toBe(404);
    expect((await retry(accepted.submissionId)).status).toBe(409);
    const lease = storage.deps.getBackend().submissions.getBlockBlobClient(name).getBlobLeaseClient();
    await lease.acquireLease(60);
    expect((await retry(accepted.submissionId)).status).toBe(409);
    expect(storage.data.get(name)).toEqual(before);
    await lease.releaseLease();
    expect(storage.deps.startIntake).not.toHaveBeenCalled();
  });
});
