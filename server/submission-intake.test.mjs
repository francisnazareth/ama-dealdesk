// @vitest-environment node
import { Readable } from "node:stream";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmailIntake } from "./email-intake.mjs";
import { hashCanonicalJson } from "./intake-status.mjs";

const storage = vi.hoisted(() => ({ submissions: new Map(), results: new Map(), send: vi.fn(), leases: new Map(),
  search: vi.fn(async () => []), indexEmail: vi.fn(async () => ({ email: 1 })), conflict: null }));
function container(name, data) {
  const url = `https://private.invalid/${name}`;
  const missing = () => Object.assign(new Error("Blob missing"), { statusCode: 404 });
  const client = path => ({
    url: `${url}/${path}`,
    async exists() { return data.has(path); },
    async downloadToBuffer() {
      if (!data.has(path)) throw missing();
      return data.get(path);
    },
    async download() {
      if (!data.has(path)) throw missing();
      return { readableStreamBody: Readable.from([data.get(path)]), etag: data.get(path).toString("base64") };
    },
    async upload(body, _length, options = {}) { return this.uploadData(body, options); },
    async uploadData(body, options = {}) {
      if (options.conditions?.ifMatch && storage.conflict) {
        const conflict = storage.conflict;
        storage.conflict = null;
        conflict();
      }
      if (options.conditions?.ifNoneMatch === "*" && data.has(path)) throw Object.assign(new Error("Already exists"), { statusCode: 412 });
      if (options.conditions?.ifMatch && options.conditions.ifMatch !== data.get(path)?.toString("base64")) throw Object.assign(new Error("Draft changed"), { statusCode: 412 });
      data.set(path, Buffer.from(body));
    },
    getBlobLeaseClient() {
      const leaseId = `${path}-lease`;
      return { leaseId,
        async acquireLease() {
          if (storage.leases.has(path)) throw Object.assign(new Error("Already leased"), { statusCode: 409 });
          storage.leases.set(path, leaseId);
        },
        async renewLease() {},
        async releaseLease() { storage.leases.delete(path); },
      };
    },
  });
  return { url, getBlobClient: client, getBlockBlobClient: client,
    async *listBlobsFlat({ prefix }) { for (const name of data.keys()) if (name.startsWith(prefix)) yield { name }; } };
}
vi.mock("@azure/storage-blob", () => ({
  BlobServiceClient: class {
    getContainerClient(name) { return container(name, name === "submissions" ? storage.submissions : storage.results); }
  },
}));
vi.mock("@azure/service-bus", () => ({
  ServiceBusClient: class { createSender() { return { sendMessages: storage.send }; } },
}));
vi.mock("./search-service.mjs", async importOriginal => ({
  ...await importOriginal(),
  getSearchService: () => ({ SearchSubmission: storage.search, indexEmail: storage.indexEmail }),
}));
vi.mock("./governance-workflow.mjs", async importOriginal => ({
  ...await importOriginal(),
  loadGovernanceSeeds: async () => ({ register: [], policies: {}, config: {} }),
  loadAuditEvents: async () => [],
  scheduleDailyPortfolioMonitoring() {},
  InProcessEventBus: class { sequences = new Map(); async publish(event) { return event; } },
  GovernanceWorker: class { engines = new Map(); async load() {} state() { return { status: "GREEN", openFindings: [], findings: [] }; } },
}));
import { handleSubmissionApi, startIntake, startEmailIntakeWorker, loadVoiceContext,
  recordVoiceEvent, endVoiceSession } from "./submission-api.mjs";

const submissionId = "SUB-20261113-LATE0001", batchId = "batch-late";
const actor = { userId: "usr-underwriter", email: "charloette@alpenkreuz.ch" };
const definitions = [
  ["Broker Slip.docx", "broker_slip", "treatyTerms", "treaty-terms"],
  ["Exposure Schedule.xlsx", "exposure_schedule", "exposure", "canonical-exposure"],
  ["Cat Loss Triangles.xlsx", "loss_triangles", "lossHistory", "loss-history"],
  ["Cat Model Outputs.xlsx", "cat_model_outputs", "catModelResults", "cat-model-results"],
  ["Risk Survey.docx", "supporting", "supportingEvidence", "supporting-evidence"],
];
const normalizedBytes = key => Buffer.from(JSON.stringify({ id: `${key}-1`, layers: [], records: [] }));
const put = (data, name, value) => data.set(name, Buffer.from(JSON.stringify(value)));
const read = (data, name) => JSON.parse(data.get(name).toString());
const bundle = { submissionId, source: "upload", files: definitions.map(([name, role], index) => ({ fileId: `file-${index}`, name, role })) };
const analysis = () => ({
  agent_name: "Atlas", agent_version: "intake-2.0", model_deployment: "test-model", confidence: 0.98, missing_documents: [],
  documents: definitions.map(([file_name, document_type]) => ({ file_name, document_type, confidence: 0.98, facts: ["Extracted"], issues: [] })),
  normalized_artifacts: Object.fromEntries(definitions.map(([, , key, schemaName]) => [key, {
    artifactId: `${key}-1`, schemaName, schemaVersion: "1.6.0",
    uri: `https://private.invalid/intake-results/submission-intake/${submissionId}/${batchId}/${key}.json`,
    sha256: createHash("sha256").update(normalizedBytes(key)).digest("hex"),
  }])),
});
async function api(method, path, body, headers = {}) {
  const request = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  request.method = method;
  const identity = !["GET", "HEAD"].includes(method) && headers["x-atlas-demo-session"] !== "" ? {
    "x-ms-client-principal": Buffer.from(JSON.stringify({ claims: [
      { typ: "oid", val: actor.userId }, { typ: "preferred_username", val: actor.email },
      { typ: "name", val: "Authenticated Underwriter" }, { typ: "roles", val: "Underwriter" },
    ] })).toString("base64"),
  } : {};
  request.headers = { "x-atlas-demo-session": JSON.stringify(actor), ...identity, ...headers };
  const response = {
    status: 0, body: null, headers: {},
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(value) { this.body = Buffer.isBuffer(value) ? value : JSON.parse(value); },
  };
  await handleSubmissionApi(request, response, path);
  return response;
}
function coordinator() {
  const submissions = container("submissions", storage.submissions);
  return createEmailIntake({
    getBackend: () => ({ submissions }), startIntake, emit: vi.fn(), log: vi.fn(),
    hasAnalysis: async () => storage.results.has(`submission-intake/${submissionId}/${batchId}/analysis.json`),
    uploadJson: (container, path, value, options) => container.getBlockBlobClient(path).uploadData(JSON.stringify(value), options),
    downloadJson: async (_container, path) => {
      if (!storage.submissions.has(path)) throw Object.assign(new Error("Missing"), { statusCode: 404 });
      return read(storage.submissions, path);
    },
    saveFileMetadata: (container, value) => container.getBlockBlobClient(`${value.submissionId}/files/${value.fileId}.json`).uploadData(JSON.stringify(value)),
  });
}
async function legacyIntakeWithoutReferences() {
  await startIntake(bundle, { actor, archiveFileId: batchId });
  put(storage.results, `submission-intake/${submissionId}/${batchId}/analysis.json`, analysis());
  const completed = await startIntake(bundle, { actor, archiveFileId: batchId });
  const draft = read(storage.submissions, `${submissionId}/draft.json`);
  Object.assign(draft, {
    treatyDetails: { cedent: "Current cedent", broker: "Current broker", umr: "B1234CURRENT",
      lineOfBusiness: "Property", inceptionDate: "2027-04-01", quoteDeadline: "2027-03-15" },
    treatyDetailsConfirmed: true, normalizedArtifacts: {}, normalizedArtifactSummaries: {},
  });
  put(storage.submissions, `${submissionId}/draft.json`, draft);
  const legacy = { ...completed.intakeResult, treatyDetailsConfirmed: true, normalizedArtifacts: {} };
  delete legacy.sha256;
  legacy.sha256 = hashCanonicalJson(legacy);
  const pointer = read(storage.results, `${submissionId}/intake-results/latest.json`);
  put(storage.results, pointer.blobName, legacy);
  put(storage.results, `${submissionId}/intake-results/latest.json`, { ...pointer, sha256: legacy.sha256 });
  return legacy;
}

describe("shared durable bundle completion", () => {
  beforeEach(() => {
    vi.stubEnv("STORAGE_BLOB_ENDPOINT", "https://private.invalid");
    vi.stubEnv("SERVICE_BUS_NAMESPACE_FQDN", "private.invalid");
    vi.stubEnv("DATA_PROVIDER", "json");
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    storage.submissions.clear(); storage.results.clear(); storage.leases.clear(); storage.send.mockClear();
    storage.search.mockClear();
    storage.conflict = null;
    for (const [, , key] of definitions) storage.results.set(`submission-intake/${submissionId}/${batchId}/${key}.json`, normalizedBytes(key));
    put(storage.submissions, `${submissionId}/draft.json`, { submissionId, status: "draft", createdBy: actor, treatyDetails: {}, treatyDetailsConfirmed: false });
    const files = definitions.map(([fileName], index) => ({
      submissionId, fileId: `file-${index}`, fileName, blobUrl: `https://private.invalid/submissions/file-${index}`,
      sha256: "a".repeat(64), contentType: "application/octet-stream", state: "uploaded", createdBy: actor,
    }));
    for (const file of files) put(storage.submissions, `${submissionId}/files/${file.fileId}.json`, file);
    put(storage.submissions, `${submissionId}/files/${batchId}.json`, {
      submissionId, fileId: batchId, fileName: "bundle.zip", includeInManifest: false,
      state: "expanded_archive", createdBy: actor, processingFiles: files,
    });
  });
  afterEach(() => {
    startEmailIntakeWorker()();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  it("routes poll-now through session authentication and records unconfigured requests without running intake", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("LOGICAPP_WORKFLOW_URL", undefined);
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const information = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      expect((await api("POST", "/api/intake/poll-now", undefined, { "x-atlas-demo-session": "" })).status).toBe(401);
      expect((await api("POST", "/api/intake/poll-now")).status).toBe(501);
      const path = [...storage.submissions.keys()].find(name => name.startsWith(".intake/poll-events/"));
      expect(path).toBeTruthy();
      expect(read(storage.submissions, path)).toMatchObject({
        pipelineEvent: "intake.poll_requested", actor, details: { status: 501 },
      });
      expect(storage.send).not.toHaveBeenCalled();
    } finally { warning.mockRestore(); information.mockRestore(); }
  });
  it("returns the selected uploaded loss workbook instead of the matching UMR's fixture", async () => {
    const draft = read(storage.submissions, `${submissionId}/draft.json`);
    draft.treatyDetails = { umr: "B9999MRB2701401" };
    put(storage.submissions, `${submissionId}/draft.json`, draft);
    const blobName = `${submissionId}/originals/loss-workbook.xlsx`;
    const metadataPath = `${submissionId}/files/file-2.json`;
    put(storage.submissions, metadataPath, {
      ...read(storage.submissions, metadataPath), blobName, documentType: "loss_triangles",
    });
    const uploaded = Buffer.from("PK\u0003\u0004distinct uploaded loss workbook");
    storage.submissions.set(blobName, uploaded);
    const response = await api("GET", `/api/submissions/${submissionId}/files/file-2/visualisation-source`);
    expect(response.status).toBe(200);
    expect(response.body).toEqual(uploaded);
    expect(response.headers).toMatchObject({
      "Content-Type": "application/octet-stream", "Content-Length": uploaded.length,
      "X-Atlas-Input-Type": "loss_triangles", "Cache-Control": "no-store",
    });

    storage.submissions.delete(blobName);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const missing = await api("GET", `/api/submissions/${submissionId}/files/file-2/visualisation-source`);
      expect(missing.status).toBe(500);
      expect(missing.body).toMatchObject({ error: "The submission service encountered an unexpected error." });
      expect(errorLog).toHaveBeenCalledWith("Submission API failure", expect.objectContaining({ statusCode: 404 }));
    } finally {
      errorLog.mockRestore();
    }
  });
  it("returns current-batch card facts and actual attachments through the authenticated draft response", async () => {
    const draft = read(storage.submissions, `${submissionId}/draft.json`);
    Object.assign(draft, { briefStatus: "briefReady", activeIntakeBatchId: batchId, briefBatchId: batchId });
    put(storage.submissions, `${submissionId}/draft.json`, draft);
    const brief = { status: "briefReady", submissionId, umr: "B9999MRB2701401", currency: "EUR",
      parties: { cedent: "Weserstein Versicherung AG", broker: "Wharfside Re Brokers Ltd" },
      programme: { territory: "Germany" }, dates: { inception: "2027-01-01" },
      layers: [{ name: "Layer 1", limit: 15_000_000 }], totals: { limit: 195_000_000, depositPremium: 14_520_000 },
      exposure: { sites: "not needed for the submission card" } };
    put(storage.results, `submission-intake/${submissionId}/${batchId}/brief.json`, brief);
    const response = await api("GET", `/api/submissions/${submissionId}`);
    expect(response.status).toBe(200);
    expect(response.body.submissionBrief).toMatchObject({ umr: brief.umr, totals: brief.totals });
    expect(response.body.submissionBrief).not.toHaveProperty("exposure");
    expect(response.body.files.map(file => file.fileName)).toEqual(definitions.map(([fileName]) => fileName));
    draft.briefStatus = "processing";
    put(storage.submissions, `${submissionId}/draft.json`, draft);
    expect((await api("GET", `/api/submissions/${submissionId}`)).body.submissionBrief).toEqual({ status: "processing" });
    Object.assign(draft, { briefStatus: "briefReady", briefBatchId: "older-batch" });
    put(storage.submissions, `${submissionId}/draft.json`, draft);
    expect((await api("GET", `/api/submissions/${submissionId}`)).status).toBe(502);
  });

  it("hydrates Key terms dates only from the active batch's brief without mutating canonical terms", async () => {
    const metadata = read(storage.submissions, `${submissionId}/files/file-0.json`);
    Object.assign(metadata, { documentType: "broker_slip", analysisBatchId: batchId });
    put(storage.submissions, `${submissionId}/files/file-0.json`, metadata);
    const currentTerms = { umr: "B9999MRB2701401", sourceRefs: [{ fileName: metadata.fileName, sha256: metadata.sha256 }] };
    const bytes = Buffer.from(JSON.stringify(currentTerms));
    const value = analysis();
    value.normalized_artifacts.treatyTerms.sha256 = createHash("sha256").update(bytes).digest("hex");
    put(storage.results, `submission-intake/${submissionId}/${batchId}/analysis.json`, value);
    storage.results.set(`submission-intake/${submissionId}/${batchId}/treatyTerms.json`, bytes);
    const draft = read(storage.submissions, `${submissionId}/draft.json`);
    Object.assign(draft, { briefStatus: "briefReady", activeIntakeBatchId: batchId, briefBatchId: batchId });
    put(storage.submissions, `${submissionId}/draft.json`, draft);
    const dates = { submission: "2026-12-07", quoteDeadline: "2026-12-11", firmOrderDeadline: "2026-12-18",
      inception: "2027-01-01", expiry: "2027-12-31" };
    put(storage.results, `submission-intake/${submissionId}/${batchId}/brief.json`, { status: "briefReady", dates });
    const path = `/api/submissions/${submissionId}/files/file-0/visualisation-source`;
    expect(await api("GET", path)).toMatchObject({ status: 200, body: { currentTerms, submissionBrief: { dates } } });
    expect(JSON.parse(bytes)).not.toHaveProperty("submissionDate");
    draft.briefStatus = "processing";
    put(storage.submissions, `${submissionId}/draft.json`, draft);
    expect((await api("GET", path)).body).not.toHaveProperty("submissionBrief");
    Object.assign(draft, { briefStatus: "briefReady", briefBatchId: "older-batch" });
    put(storage.submissions, `${submissionId}/draft.json`, draft);
    expect((await api("GET", path)).status).toBe(502);
  });
  it("selects the latest accessible voice submission and exposes only intake metadata while processing", async () => {
    const draft = read(storage.submissions, `${submissionId}/draft.json`);
    Object.assign(draft, { createdAt: "2026-11-13T10:00:00Z", sender: { company: "Wharfside", displayName: "Broker" } });
    put(storage.submissions, `${submissionId}/draft.json`, draft);
    put(storage.submissions, "SUB-VOICE-OLDER/draft.json", { ...draft, submissionId: "SUB-VOICE-OLDER", createdAt: "2026-11-12T10:00:00Z" });
    put(storage.submissions, "SUB-VOICE-OTHER/draft.json", { ...draft, submissionId: "SUB-VOICE-OTHER",
      createdAt: "2026-11-14T10:00:00Z", createdBy: { userId: "external-broker" } });
    put(storage.submissions, `.intake/jobs/${submissionId}.json`, { bundle: { subject: "Renewal submission", files: bundle.files } });
    expect(await loadVoiceContext(undefined, actor)).toMatchObject({ submissionId, brief: { status: "processing" },
      metadata: { subject: "Renewal submission", broker: "Wharfside", attachmentCount: 5 } });
    await expect(loadVoiceContext("SUB-VOICE-OTHER", actor)).rejects.toMatchObject({ status: 404 });
  });
  it("uses the existing audit and timeline and stores final text without audio", async () => {
    const details = { sessionId: "voice-test", model: "gpt-realtime-2.1", profile: "byom-azure-openai-realtime" };
    await recordVoiceEvent(submissionId, actor, "voice.session.started", details);
    await recordVoiceEvent(submissionId, actor, "voice.tool.called", { ...details, name: "get_programme_overview", args: {}, durationMs: 20, ok: true });
    await endVoiceSession(submissionId, actor, { ...details, durationSec: 4, turns: 1, reason: "user_finished" },
      [{ speaker: "user", text: "Total limit?", audio: "must-not-store" }, { speaker: "assistant", text: "195 million euros." }]);
    expect(read(storage.results, `${submissionId}/voice/voice-test/transcript.json`).turns).toEqual([
      { speaker: "user", text: "Total limit?" }, { speaker: "assistant", text: "195 million euros." },
    ]);
    expect(read(storage.submissions, `${submissionId}/draft.json`).intakeTimeline.map(event => event.pipelineEvent)).toEqual([
      "voice.session.started", "voice.tool.called", "voice.session.ended",
    ]);
    const events = [...storage.results.values()].map(value => JSON.parse(value.toString())).filter(value => value.eventType);
    expect(events.map(event => event.eventType)).toEqual(["voice.session.started", "voice.tool.called", "voice.session.ended"]);
  });
  it("protects brief and Search endpoints with the intake key and reports processing explicitly", async () => {
    vi.stubEnv("ATLAS_INTAKE_KEY", "test-intake-key");
    const path = `/api/submissions/${submissionId}/brief`;
    expect((await api("GET", path)).status).toBe(401);
    expect((await api("POST", "/api/search", { submissionId, query: "hours" })).status).toBe(401);
    const headers = { "x-atlas-intake-key": "test-intake-key" };
    expect(await api("GET", path, null, headers)).toMatchObject({ status: 202, body: { status: "processing" } });
    put(storage.results, `submission-intake/${submissionId}/${batchId}/brief.json`, { status: "briefReady", text: "195 million", totals: { limit: 195_000_000 } });
    const draft = read(storage.submissions, `${submissionId}/draft.json`);
    draft.briefStatus = "briefReady";
    draft.briefBatchId = batchId;
    draft.activeIntakeBatchId = batchId;
    put(storage.submissions, `${submissionId}/draft.json`, draft);
    expect(await api("GET", path, null, headers)).toMatchObject({ status: 200, body: { totals: { limit: 195_000_000 } } });
    expect((await api("POST", "/api/search", { submissionId, query: "hours", top: 3, docRoles: ["slip"] }, headers)).status).toBe(200);
    expect(storage.search).toHaveBeenCalledWith(submissionId, "hours", 3, undefined, ["slip"]);
    expect((await api("POST", "/api/search", { submissionId, query: "hours", docRoles: ["invalid"] }, headers)).status).toBe(400);
    expect(storage.search).toHaveBeenCalledOnce();
  });
  it("preserves a concurrent manual edit while resetting processing status", async () => {
    storage.conflict = () => {
      const draft = read(storage.submissions, `${submissionId}/draft.json`);
      draft.treatyDetails.cedent = "Manual cedent";
      draft.treatyDetailsConfirmed = true;
      put(storage.submissions, `${submissionId}/draft.json`, draft);
    };
    await startIntake(bundle, { actor, archiveFileId: batchId });
    expect(read(storage.submissions, `${submissionId}/draft.json`)).toMatchObject({
      treatyDetails: { cedent: "Manual cedent" }, treatyDetailsConfirmed: true,
      briefStatus: "processing", searchStatus: "indexing",
    });
  });
  it("returns pending without a timeout or re-dispatch, then persists all five canonical references", async () => {
    await expect(startIntake(bundle, { actor, archiveFileId: batchId })).resolves.toEqual({ status: "processing" });
    vi.setSystemTime(Date.now() + 181_000);
    await expect(startIntake(bundle, { actor, archiveFileId: batchId })).resolves.toEqual({ status: "processing" });
    expect(storage.send).toHaveBeenCalledOnce();
    put(storage.results, `submission-intake/${submissionId}/${batchId}/analysis.json`, analysis());
    const completed = await startIntake(bundle, { actor, archiveFileId: batchId });
    expect(completed.intakeResult.status).toBe("INTAKE_COMPLETE");
    expect(Object.keys(completed.intakeResult.normalizedArtifacts)).toHaveLength(5);
    expect(completed.intakeResult.normalizedArtifacts.supportingEvidence.schemaVersion).toBe("1.6.0");
    const again = await startIntake(bundle, { actor, archiveFileId: batchId });
    expect(again.intakeResult.intakeResultId).toBe(completed.intakeResult.intakeResultId);
    expect(storage.send).toHaveBeenCalledOnce();
  });
  it("recovers missing active-batch references on reopening and starts underwriting without re-uploading", async () => {
    const legacy = await legacyIntakeWithoutReferences();
    const reopened = await api("GET", `/api/submissions/${submissionId}`);
    expect(reopened.status).toBe(200);
    const intake = reopened.body.intakeResult;
    expect(intake.version).toBe(legacy.version + 1);
    expect(intake.normalizedArtifacts).toEqual(analysis().normalized_artifacts);
    expect(intake.treatyDetailsConfirmed).toBe(true);
    expect(read(storage.results, `${submissionId}/intake-results/v000001.json`)).toEqual(legacy);
    const repeated = await api("GET", `/api/submissions/${submissionId}`);
    expect(repeated.body.intakeResult.intakeResultId).toBe(intake.intakeResultId);
    const path = `/api/submissions/${submissionId}/start-underwriting`;
    const body = { intakeResultId: intake.intakeResultId, intakeResultVersion: intake.version };
    const headers = { "idempotency-key": `${submissionId}:${intake.version}` };
    const started = await api("POST", path, body, headers);
    expect(started).toMatchObject({ status: 202, body: { status: "exposure_reconstruction" } });
    const handoff = read(storage.results, started.body.request.blobName);
    expect(handoff.inputs).toEqual(analysis().normalized_artifacts);
    expect((await api("POST", path, body, headers)).status).toBe(200);
    expect(storage.send).toHaveBeenCalledTimes(2);
  });
  it("preserves active-batch references when confirming a draft whose artifact mirror was lost", async () => {
    await legacyIntakeWithoutReferences();
    const confirmed = await api("POST", `/api/submissions/${submissionId}/confirm-treaty-details`, { confirmedBy: "Underwriter" });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.intakeResult.normalizedArtifacts).toEqual(analysis().normalized_artifacts);
  });
  it.each(["superseded batch", "unfinished file", "missing analysis"])("does not recover references or publish an incomplete handoff with %s", async reason => {
    const legacy = await legacyIntakeWithoutReferences();
    if (reason === "superseded batch") {
      const draft = read(storage.submissions, `${submissionId}/draft.json`);
      draft.activeIntakeBatchId = "new-batch";
      put(storage.submissions, `${submissionId}/draft.json`, draft);
    } else if (reason === "unfinished file") {
      const name = `${submissionId}/files/file-0.json`;
      put(storage.submissions, name, { ...read(storage.submissions, name), state: "uploaded" });
    } else {
      storage.results.delete(`submission-intake/${submissionId}/${batchId}/analysis.json`);
    }
    const reopened = await api("GET", `/api/submissions/${submissionId}`);
    expect(reopened.body.intakeResult.intakeResultId).toBe(legacy.intakeResultId);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const started = await api("POST", `/api/submissions/${submissionId}/start-underwriting`, {
        intakeResultId: legacy.intakeResultId, intakeResultVersion: legacy.version,
      }, { "idempotency-key": `${submissionId}:${legacy.version}` });
      expect(started.status).toBe(409);
      expect(started.body.error).toContain("document references");
      expect(errorLog).not.toHaveBeenCalled();
    } finally { errorLog.mockRestore(); }
    expect(storage.send).toHaveBeenCalledOnce();
  });
  it("persists the actual worker extraction methods, including legacy Word service extraction", async () => {
    const methods = [
      "openxml_document", "spreadsheet_cached_values", "spreadsheet_cached_values",
      "spreadsheet_cached_values", "azure_document_intelligence",
    ];
    definitions.forEach(([file_name], index) => put(
      storage.results, `submission-intake/${submissionId}/${batchId}/extractions/${index}.json`,
      { file_name, extraction_method: methods[index] },
    ));
    put(storage.results, `submission-intake/${submissionId}/${batchId}/analysis.json`, analysis());
    await startIntake(bundle, { actor, archiveFileId: batchId });
    for (let index = 0; index < definitions.length; index += 1) {
      const status = await api("GET", `/api/submissions/${submissionId}/files/file-${index}/status`);
      expect(status.body.provenance.extractionMethod).toBe(methods[index]);
    }
  });
  it("keeps missing-artifact legacy Word batches attributed to Document Intelligence", async () => {
    put(storage.results, `submission-intake/${submissionId}/${batchId}/analysis.json`, analysis());
    await startIntake(bundle, { actor, archiveFileId: batchId });
    const status = await api("GET", `/api/submissions/${submissionId}/files/file-0/status`);
    expect(status.body.provenance.extractionMethod).toBe("azure_document_intelligence");
  });
  it("rejects invalid extraction metadata rather than inventing native provenance", async () => {
    put(storage.results, `submission-intake/${submissionId}/${batchId}/extractions/0.json`,
      { file_name: definitions[0][0], extraction_method: "unknown" });
    put(storage.results, `submission-intake/${submissionId}/${batchId}/analysis.json`, analysis());
    await expect(startIntake(bundle, { actor, archiveFileId: batchId })).rejects.toThrow("invalid extraction metadata");
    expect(read(storage.submissions, `${submissionId}/draft.json`).intakeResultId).toBeUndefined();
  });
  it("acknowledges browser work with 202 and publishes late results after coordinator restart", async () => {
    const response = await api("POST", `/api/submissions/${submissionId}/files/${batchId}/classify-bundle`, { fileIds: bundle.files.map(file => file.fileId) });
    expect(response).toMatchObject({ status: 202, body: { status: "processing" } });
    expect(response.body).toEqual({ status: "processing", fileIds: bundle.files.map(file => file.fileId) });
    await coordinator().runPending();
    vi.setSystemTime(Date.now() + 181_000);
    put(storage.results, `submission-intake/${submissionId}/${batchId}/analysis.json`, analysis());
    const pending = await api("GET", `/api/submissions/${submissionId}/files/file-0/status`);
    expect(pending.body.state).toBe("processing");
    await coordinator().runPending();
    const ready = await api("GET", `/api/submissions/${submissionId}/files/file-0/status`);
    expect(ready.body).toMatchObject({ state: "ready", documentType: "broker_slip", confidence: 0.98, intakeResult: { status: "INTAKE_COMPLETE" } });
    expect(Object.keys(ready.body.intakeResult.normalizedArtifacts)).toHaveLength(5);
    await coordinator().runPending();
    expect(storage.send).toHaveBeenCalledOnce();
    expect(read(storage.submissions, `${submissionId}/draft.json`).intakeResultVersion).toBe(1);
  });
  it("recovers a legacy timed-out ZIP at startup without another worker request", async () => {
    await startIntake(bundle, { actor, archiveFileId: batchId });
    const draft = read(storage.submissions, `${submissionId}/draft.json`);
    draft.treatyDetails.cedent = "Manually supplied cedent";
    draft.fieldExtractions = { cedent: { state: "edited" } };
    put(storage.submissions, `${submissionId}/draft.json`, draft);
    const result = analysis();
    result.documents[0].extracted = { cedent: "AI cedent", inceptionDate: "2027-01-01" };
    put(storage.results, `submission-intake/${submissionId}/${batchId}/analysis.json`, result);
    const stop = startEmailIntakeWorker();
    try {
      await vi.waitFor(() => expect(storage.submissions.has(`.intake/jobs/${submissionId}/${batchId}.json`)).toBe(true));
      await vi.advanceTimersByTimeAsync(2000);
      await vi.waitFor(() => expect(read(storage.submissions, `${submissionId}/draft.json`).intakeStatus).toBe("INTAKE_COMPLETE"));
      const completed = read(storage.submissions, `${submissionId}/draft.json`);
      expect(completed.treatyDetails).toMatchObject({ cedent: "Manually supplied cedent", inceptionDate: "2027-01-01" });
      expect(completed.fieldExtractions.cedent.state).toBe("edited");
      expect(storage.send).toHaveBeenCalledOnce();
    } finally {
      stop();
    }
  });
  it("reports a real analysis failure instead of completing a partial bundle", async () => {
    await api("POST", `/api/submissions/${submissionId}/files/${batchId}/classify-bundle`, { fileIds: bundle.files.map(file => file.fileId) });
    await coordinator().runPending();
    const incomplete = analysis();
    incomplete.documents.pop();
    put(storage.results, `submission-intake/${submissionId}/${batchId}/analysis.json`, incomplete);
    await coordinator().runPending();
    const failed = await api("GET", `/api/submissions/${submissionId}/files/file-0/status`);
    expect(failed.body.state).toBe("failed");
    expect(failed.body.error).toContain("Correlation:");
    expect(read(storage.submissions, `${submissionId}/draft.json`).intakeResultId).toBeUndefined();
    expect(read(storage.submissions, `.intake/jobs/${submissionId}/${batchId}.json`)).toMatchObject({ status: "failed", reconciliationFailed: true });
  });
});
