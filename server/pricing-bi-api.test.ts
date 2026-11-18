import { Readable } from "node:stream";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { CosmosWorkflow } from "./cosmos-workflow.mjs";
import { handleSubmissionApi } from "./submission-api.mjs";
import { validateContract } from "./contract-validator.mjs";
import { buildTermsDraftingRequest } from "./pricing-workflow.mjs";
import { createAuditEvent, GovernanceEngine, hashCanonicalJson } from "./governance-workflow.mjs";
import { authorityMatrix } from "./bind-authority.mjs";
import { memoryReviewContainer } from "./test-fixtures/review-container.mjs";

const cloud = vi.hoisted(() => ({
  blobs: new Map<string, unknown>(), send: vi.fn(), workflow: vi.fn(),
  events: [] as Array<{ eventId: string; type: string }>, hold: false,
  engines: new Map<string, GovernanceEngine>(),
}));

vi.mock("@azure/storage-blob", () => ({
  BlobServiceClient: class {
    getContainerClient() {
      return {
        getBlobClient(name: string) {
          return {
            async download() {
              if (!cloud.blobs.has(name)) throw Object.assign(new Error("Missing blob"), { statusCode: 404 });
              return { readableStreamBody: Readable.from([JSON.stringify(cloud.blobs.get(name))]) };
            },
          };
        },
        getBlockBlobClient(name: string) {
          return {
            url: `https://storage.example/results/${name}`,
            async upload(body: string, _length: number, options?: { conditions?: { ifNoneMatch?: string } }) {
              if (cloud.blobs.has(name) && options?.conditions?.ifNoneMatch === "*") {
                throw Object.assign(new Error("Already exists"), { statusCode: 412 });
              }
              cloud.blobs.set(name, JSON.parse(body));
            },
          };
        },
        async *listBlobsFlat({ prefix }: { prefix: string }) {
          for (const name of cloud.blobs.keys()) if (name.startsWith(prefix)) yield { name };
        },
      };
    }
  },
}));
vi.mock("@azure/service-bus", () => ({
  ServiceBusClient: class {
    createSender() { return { sendMessages: cloud.send }; }
  },
}));
vi.mock("./cosmos-workflow.mjs", async (original) => ({
  ...await original<typeof import("./cosmos-workflow.mjs")>(),
  getCosmosWorkflow: () => cloud.workflow(),
}));
vi.mock("./governance-workflow.mjs", async (original) => ({
  ...await original<typeof import("./governance-workflow.mjs")>(),
  scheduleDailyPortfolioMonitoring: vi.fn(),
  InProcessEventBus: class {
    async publish(event: { eventId: string; type: string; treatyId: string }) {
      cloud.events.push(event);
      cloud.engines.get(event.treatyId)?.process(event);
      return event;
    }
  },
  GovernanceWorker: class {
    engines = new Map();
    async load(treatyId: string) { return cloud.engines.get(treatyId) ?? { events: [], outputs: {}, users: new Map() }; }
    state(treatyId: string) {
      const engine = cloud.engines.get(treatyId);
      if (engine) return engine.state(treatyId);
      return {
        status: cloud.hold ? "RED" : "GREEN",
        openFindings: [{ message: "Test governance hold" }],
        findings: [],
        checkpoint: { processedEventIds: cloud.events.map((event) => event.eventId) },
      };
    }
  },
}));

describe("BI approval HTTP and queued rerun", () => {
  let source: Record<string, unknown>;
  let blocked: Record<string, unknown>;
  let runtime: Map<string, Record<string, unknown>>;
  const session = JSON.stringify({ userId: "usr-underwriter", email: "maya.chen@alpenkreuz.ch" });

  async function call(method: string, path: string, body?: unknown, serializedSession: string | null = session, identity?: string) {
    const quotedDecision = path.endsWith("/decision") && path.includes("/layers/");
    if (quotedDecision && body && typeof body === "object" && !Array.isArray(body)) {
      body = { programmeParticipation: { ourLinePct: .4, placementRole: "Lead" }, ...body };
    }
    if (quotedDecision && !identity && !process.env.WEBSITE_INSTANCE_ID) identity = Buffer.from(JSON.stringify({ claims: [
      { typ: "oid", val: "actual-underwriter" }, { typ: "preferred_username", val: authorityMatrix.profiles[0].upn },
      { typ: "name", val: "Actual Underwriter" }, { typ: "roles", val: "Underwriter" },
    ] })).toString("base64");
    if (!identity && serializedSession && !["GET", "HEAD"].includes(method) && !process.env.WEBSITE_INSTANCE_ID) {
      const actor = JSON.parse(serializedSession);
      identity = Buffer.from(JSON.stringify({ claims: [
        { typ: "oid", val: actor.userId }, { typ: "preferred_username", val: actor.email },
        { typ: "name", val: "Authenticated test user" },
        { typ: "roles", val: actor.userId === "usr-model-risk" ? "ModelRiskOfficer" : actor.userId === "usr-pricing" ? "PricingActuary" : "Underwriter" },
      ] })).toString("base64");
    }
    const request = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      method, headers: { ...(serializedSession ? { "x-atlas-demo-session": serializedSession } : {}),
        ...(identity ? { "x-ms-client-principal": identity } : {}) },
    });
    let status = 0;
    let data: Record<string, unknown> = {};
    const response = {
      writeHead(value: number) { status = value; },
      end(value?: string) { data = value ? JSON.parse(value) : {}; },
    };
    expect(await handleSubmissionApi(request, response, path)).toBe(true);
    return { status, data };
  }

  async function approvalInput() {
    const review = await call("GET", "/api/technical-pricing/blocked-result/bi-adjustment");
    expect(review.status, JSON.stringify(review.data)).toBe(200);
    return {
      modelHash: review.data.modelHash, sourceRequestHash: review.data.sourceRequestHash,
      method: "PRO_RATA_ADDITIONAL", confirmAdditional: true,
      comment: "Test-only evidence confirms separate BI exposure.",
    };
  }

  beforeEach(async () => {
    vi.stubEnv("DATA_PROVIDER", "cosmos");
    vi.stubEnv("STORAGE_BLOB_ENDPOINT", "https://storage.example");
    vi.stubEnv("SERVICE_BUS_NAMESPACE_FQDN", "servicebus.example");
    vi.stubEnv("WEBSITE_INSTANCE_ID", "");
    cloud.blobs.clear();
    cloud.send.mockReset().mockResolvedValue(undefined);
    cloud.events.length = 0;
    cloud.engines.clear();
    cloud.hold = false;
    const directory = join("sample-documents", "agravis", "agravis-seed-data");
    const request = JSON.parse(await readFile(join(directory, "50_technical_pricing_request.json"), "utf8"));
    delete request.adjustmentsFromExposureReconstruction.vendorBBiGrossUp;
    request.escalationResolutions = request.escalationResolutions.filter((item: { rule: string }) => item.rule !== "model_coverage_gap");
    source = request;
    const model = JSON.parse(await readFile(join(directory, "22_current_2027_cat_model_results_from_intake.json"), "utf8"));
    runtime = new Map([[model.id, model]]);
    const review = memoryReviewContainer();
    const container = {
      item(id: string, partitionKey: string) {
        if (partitionKey.startsWith("review:")) return review.item(id, partitionKey);
        return { async read() {
          const resource = runtime.get(id);
          if (!resource || resource.partitionKey !== partitionKey) {
            throw Object.assign(new Error("Missing Cosmos document"), { code: 404 });
          }
          return { resource: structuredClone(resource) };
        } };
      },
      items: {
        async create(document: Record<string, unknown>) {
          if (String(document.partitionKey).startsWith("review:")) return review.items.create(document);
          if (runtime.has(String(document.id))) throw Object.assign(new Error("Conflict"), { code: 409 });
          runtime.set(String(document.id), structuredClone(document));
        },
        query: review.items.query,
        batch: review.items.batch,
      },
    };
    const workflow = new CosmosWorkflow({ container, readById: async () => null });
    vi.spyOn(workflow, "programme").mockResolvedValue({
      treatyId: String(source.treatyId), treatyLineageId: String(source.partitionKey),
    });
    vi.spyOn(workflow, "template").mockResolvedValue(JSON.parse(await readFile(join(directory, "70_terms_drafting_request.json"), "utf8")));
    vi.spyOn(workflow, "governanceConfiguration").mockResolvedValue({ register: {}, policies: {}, config: {} });
    cloud.workflow.mockReturnValue(workflow);
    const at = "2026-11-09T19:00:00Z";
    const reason = "Vendor B excluded business interruption requires an explicitly approved BI adjustment matching the live model.";
    blocked = {
      id: "blocked-result", docType: "TechnicalPricingResult", partitionKey: source.partitionKey,
      schemaVersion: "1.0.0", resultId: "blocked-result", resultVersion: 1,
      supersedesResultId: null, requestId: source.requestId, correlationId: source.correlationId,
      treatyId: source.treatyId, underwritingYear: 2027, createdAt: at, completedAt: at,
      status: "BLOCKED_PRECONDITION", engineVersion: "1.0.0", assumptionsVersion: "2027.1",
      blockedReasons: [reason], reasons: [reason], preconditionFailures: [reason],
      layers: [], underwriterDecision: null, auditEvents: [],
      provenance: {
        agentVersion: "1.0.0", engineVersion: "1.0.0", assumptionsVersion: "2027.1",
        narrative: { llmDeployment: "test", promptVersion: "test" },
        timestamps: { requestedAt: at, completedAt: at },
      },
    };
    validateContract("technical-pricing-result", blocked);
    const blobName = `technical-pricing/${source.treatyId}/results/1-blocked-result.json`;
    cloud.blobs.set(blobName, blocked);
    cloud.blobs.set(`technical-pricing/${source.submissionId}/latest.json`, { blobName });
    cloud.blobs.set(`technical-pricing/${source.treatyId}/${source.requestId}.json`, source);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("opens BI review after verifying and correcting the signed-in reviewer's historical attribution hold", async () => {
    const seed = join(process.cwd(), "model-governance-seed");
    const [register, policies] = await Promise.all([
      readFile(join(seed, "86_approved_register.json"), "utf8").then(JSON.parse),
      readFile(join(seed, "85_governance_policies.json"), "utf8").then(JSON.parse),
    ]);
    const reviewer = { userId: "entra-reviewer", email: authorityMatrix.profiles[0].upn };
    const reason = "Reviewed against the underlying submission records.";
    const result = {
      resultId: "exposure-review-v2", treatyId: source.treatyId, supersedesResultId: "exposure-v1",
      auditEvents: [{
        eventType: "FindingStatusChanged", findingId: "finding-1",
        details: { actor: reviewer, reason, newStatus: "NOTED", priorResultId: "exposure-v1" },
      }],
    };
    cloud.blobs.set(`exposure-reconstruction/${source.treatyId}/results/2-${result.resultId}.json`, result);
    const engine = new GovernanceEngine(register, policies);
    const original = createAuditEvent({
      treatyId: source.treatyId, correlationId: "reconstruction-review", type: "ExposureEscalationResolved",
      actor: { type: "user", userId: reviewer.userId },
      payload: { reason, findingIds: ["finding-1"], underwriterAction: "NOTED" },
      outputs: [{ ref: result.resultId, hash: hashCanonicalJson(result) }],
    });
    engine.process(original);
    cloud.engines.set(String(source.treatyId), engine);
    expect(engine.state(source.treatyId).status).toBe("RED");
    const identity = Buffer.from(JSON.stringify({ claims: [
      { typ: "oid", val: reviewer.userId }, { typ: "preferred_username", val: reviewer.email },
      { typ: "name", val: "Actual Underwriter" }, { typ: "roles", val: "Underwriter" },
    ] })).toString("base64");
    const url = "/api/technical-pricing/blocked-result/bi-adjustment";
    expect((await call("GET", url, undefined, session)).status).toBe(409);
    const review = await call("GET", url, undefined, session, identity);
    expect(review.status, JSON.stringify(review.data)).toBe(200);
    expect(engine.state(source.treatyId).status).toBe("GREEN");
    expect(engine.findings[0]).toMatchObject({ state: "CLEARED" });
    expect(original.actor.userId).toBe(reviewer.userId);
    expect(cloud.events).toHaveLength(1);
    const approval = await call("POST", url, {
      modelHash: review.data.modelHash, sourceRequestHash: review.data.sourceRequestHash,
      method: "PRO_RATA_ADDITIONAL", confirmAdditional: true, comment: reason,
    }, session, identity);
    expect(approval.status, JSON.stringify(approval.data)).toBe(202);
    expect(cloud.events).toContainEqual(expect.objectContaining({ type: "PricingBiAdjustmentApproved" }));
    expect(cloud.send).toHaveBeenCalledOnce();
  });

  it("builds the Home queue from the actor's saved submissions and submission-scoped pointers without dispatching work", async () => {
    const submissionId = String(source.submissionId);
    cloud.blobs.set(`${submissionId}/draft.json`, {
      submissionId, status: "draft", createdBy: { userId: "usr-underwriter" },
      treatyDetails: { cedent: "Rheinland Mutual", programme: "Agri", inceptionDate: "2027-01-01",
        assignedUnderwriter: "Maya Chen", umr: "B9999MRB2701301" },
      treatyDetailsConfirmed: true, savedAt: "2026-11-09T19:00:00Z",
      createdAt: "2026-11-09T18:00:00Z", updatedAt: "2026-11-09T19:00:00Z",
      exposureReconstructionRequest: { requestId: "reconstruction-request" },
    });
    cloud.blobs.set("SUB-OTHER/draft.json", {
      submissionId: "SUB-OTHER", status: "draft", createdBy: { userId: "someone-else" }, savedAt: "2026-11-09",
    });
    const result = await call("GET", "/api/home-dashboard");
    expect(result.status).toBe(200);
    expect(result.data.submissions).toEqual([expect.objectContaining({
      id: submissionId, treatyName: "Rheinland Mutual Agri 2027",
      status: "Exceptions", pricingEscalations: 1, missingDocuments: true,
      confidence: null, grossPremium: null,
    })]);
    expect(cloud.send).not.toHaveBeenCalled();
    expect(cloud.events).toHaveLength(0);
    expect((await call("GET", "/api/home-dashboard", undefined, null)).status).toBe(401);
    cloud.blobs.set(`terms-drafting/${submissionId}/latest.json`, {
      docType: "TermsDraft", treatyId: source.treatyId, requestId: "another-terms-request",
    });
    cloud.blobs.set(`terms-drafting/${source.treatyId}/another-terms-request.json`, {
      docType: "TermsDraftingRequest", requestId: "another-terms-request", submissionId: "SUB-OTHER",
    });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const conflictingTerms = await call("GET", "/api/home-dashboard");
      expect(conflictingTerms.status).toBe(500);
      expect(conflictingTerms.data).not.toHaveProperty("submissions");
      expect(errorLog).toHaveBeenCalledWith(
        "Submission API failure", expect.objectContaining({ message: "Dashboard terms source belongs to another submission." }),
      );
    } finally {
      errorLog.mockRestore();
    }
  });

  it("authenticates, records approval in Cosmos, queues an immutable artifact and exposes pending work", async () => {
    const input = await approvalInput();
    const approved = await call("POST", "/api/technical-pricing/blocked-result/bi-adjustment", input);
    expect(approved.status, JSON.stringify(approved.data)).toBe(202);
    const id = String(approved.data.requestId);
    const request = runtime.get(id);
    expect(validateContract("technical-pricing-request", request)).toBe(request);
    expect(cloud.blobs.get(`technical-pricing/${source.treatyId}/${id}.json`)).toEqual(request);
    expect(cloud.events.filter((event) => event.type === "PricingBiAdjustmentApproved")).toHaveLength(1);
    expect(cloud.send).toHaveBeenCalledTimes(1);
    const envelope = JSON.parse(cloud.send.mock.calls[0][0].body.toString("utf8"));
    expect(envelope.payload.nextAgent).toBe("technical-pricing");
    expect(envelope.payload.request.artifactId).toBe(id);
    const pending = await call("GET", `/api/technical-pricing/${source.submissionId}`);
    expect(pending.status).toBe(202);
    expect(pending.data.requestId).toBe(id);
    expect(blocked.status).toBe("BLOCKED_PRECONDITION");
    const completed = JSON.parse(await readFile(join("contracts", "examples", "v1.3.0", "technical-pricing-result.json"), "utf8"));
    Object.assign(completed, {
      id: "repriced", resultId: "repriced", resultVersion: 2,
      requestId: id, treatyId: source.treatyId, partitionKey: source.partitionKey,
    });

    validateContract("technical-pricing-result", completed);
    const completedPath = `technical-pricing/${source.treatyId}/results/2-repriced.json`;
    cloud.blobs.set(completedPath, completed);
    cloud.blobs.set(`technical-pricing/${id}/latest.json`, { blobName: completedPath });
    const fetched = await call("GET", `/api/technical-pricing/${source.submissionId}`);
    expect(fetched.status).toBe(200);
    expect(fetched.data.resultId).toBe("repriced");
  });

  it("persists owner changes across team reloads without changing creator, confirmation or downstream state", async () => {
    const id = "SUB-ASSIGNMENT";
    const draft = {
      submissionId: id, status: "draft", createdBy: { userId: "usr-underwriter", email: "charloette@alpenkreuz.ch" },
      treatyDetails: { cedent: "Assignment test", assignedUnderwriter: "" },
      treatyDetailsConfirmed: true, detailsConfirmed: { by: "Charlotte", at: "2026-11-13T21:00:00Z" },
      exposureReconstructionRequest: { requestId: "existing-request" },
      savedAt: "2026-11-13T21:00:00Z", createdAt: "2026-11-13T21:00:00Z", updatedAt: "2026-11-13T21:00:00Z",
    };
    cloud.blobs.set(`${id}/draft.json`, draft);
    const pending = await call("GET", "/api/home-dashboard");
    expect(pending.data.submissions).toContainEqual(expect.objectContaining({ id, ownerId: null, ownerName: "Unassigned" }));
    const assigned = await call("PATCH", `/api/submissions/${id}/owner`, { userId: "usr-colin" });
    expect(assigned).toMatchObject({ status: 200, data: { ownerId: "usr-colin", ownerName: "Colin Ballinger" } });
    const saved = cloud.blobs.get(`${id}/draft.json`);
    expect(saved).toMatchObject({
      createdBy: draft.createdBy, treatyDetailsConfirmed: true,
      detailsConfirmed: draft.detailsConfirmed, exposureReconstructionRequest: draft.exposureReconstructionRequest,
      treatyDetails: { assignedUnderwriter: "Colin Ballinger" },
      assignmentHistory: [expect.objectContaining({
        previousOwner: null, owner: expect.objectContaining({ id: "usr-colin" }), assignedBy: JSON.parse(session),
      })],
    });
    const colin = JSON.stringify({ userId: "usr-colin", email: "ColinB@Caldova27253403.OnMicrosoft.com" });
    const reloaded = await call("GET", "/api/home-dashboard", undefined, colin);
    expect(reloaded.data.submissions).toContainEqual(expect.objectContaining({ id, ownerId: "usr-colin", ownerName: "Colin Ballinger" }));
    expect((await call("PATCH", `/api/submissions/${id}/owner`, { userId: "usr-aisha-west" }, colin)).status).toBe(200);
    expect((await call("PATCH", `/api/submissions/${id}/owner`, { userId: null }, colin)).data.ownerName).toBe("Unassigned");
    expect((await call("PATCH", `/api/submissions/${id}`, {
      treatyDetails: { assignedUnderwriter: "Charlotte Waltson" },
    }, colin)).status).toBe(204);
    expect(cloud.blobs.get(`${id}/draft.json`)).toMatchObject({
      treatyDetails: { assignedUnderwriter: "Charlotte Waltson" },
      treatyDetailsConfirmed: true, exposureReconstructionRequest: draft.exposureReconstructionRequest,
    });
    expect(cloud.send).not.toHaveBeenCalled();
    expect(cloud.events).toHaveLength(0);
  });

  it("rejects unknown owners, unauthenticated assignment and non-underwriter assignment without writing", async () => {
    const id = "SUB-ASSIGNMENT";
    const draft = { submissionId: id, status: "draft", createdBy: { userId: "usr-underwriter" }, treatyDetails: {} };
    cloud.blobs.set(`${id}/draft.json`, draft);
    expect((await call("PATCH", `/api/submissions/${id}/owner`, { userId: "not-a-directory-user" })).status).toBe(400);
    expect((await call("PATCH", `/api/submissions/${id}/owner`, { userId: "usr-colin" }, null)).status).toBe(401);
    expect((await call("PATCH", `/api/submissions/${id}/owner`, { userId: "usr-colin" },
      JSON.stringify({ userId: "usr-pricing", email: "noah.williams@alpenkreuz.ch" }))).status).toBe(403);
    expect(cloud.blobs.get(`${id}/draft.json`)).toEqual(draft);
  });

  it("rejects unauthenticated, non-underwriter, stale and incomplete approvals", async () => {
    const input = await approvalInput();
    const path = "/api/technical-pricing/blocked-result/bi-adjustment";
    expect((await call("POST", path, input, null)).status).toBe(401);
    expect((await call("POST", path, input, JSON.stringify({ userId: "usr-model-risk", email: "risk@alpenkreuz.ch" }))).status).toBe(403);
    expect((await call("POST", path, { ...input, modelHash: "stale" })).status).toBe(409);
    expect((await call("POST", path, { ...input, confirmAdditional: false })).status).toBe(400);
    expect(cloud.send).not.toHaveBeenCalled();
    expect(runtime.size).toBe(1);
  });

  it("recovers saved approvals after a queue failure without fabricating a result or duplicating approval", async () => {
    const input = await approvalInput();
    cloud.send.mockRejectedValueOnce(new Error("Service Bus unavailable."));
    expect((await call("POST", "/api/technical-pricing/blocked-result/bi-adjustment", input)).status).toBe(500);
    const savedCount = runtime.size;
    expect((await call("GET", `/api/technical-pricing/${source.submissionId}`)).status).toBe(202);
    expect(runtime.size).toBe(savedCount);
    expect(cloud.send).toHaveBeenCalledTimes(2);
    expect(cloud.events.filter((event) => event.type === "PricingBiAdjustmentApproved")).toHaveLength(1);
    expect((await call("POST", "/api/technical-pricing/blocked-result/bi-adjustment", input)).status).toBe(202);
    expect(runtime.size).toBe(savedCount);
    expect((await call("POST", "/api/technical-pricing/blocked-result/bi-adjustment", { ...input, comment: "A conflicting decision." })).status).toBe(409);
  });

  it("respects governance holds and refuses superseded pricing results", async () => {
    const input = await approvalInput();
    cloud.hold = true;
    expect((await call("GET", "/api/technical-pricing/blocked-result/bi-adjustment")).status).toBe(409);
    expect((await call("POST", "/api/technical-pricing/blocked-result/bi-adjustment", input)).status).toBe(409);
    cloud.hold = false;
    cloud.blobs.set(`technical-pricing/${source.submissionId}/latest.json`, { ...blocked, resultId: "newer-result" });
    expect((await call("POST", "/api/technical-pricing/blocked-result/bi-adjustment", input)).status).toBe(409);
    expect(cloud.send).not.toHaveBeenCalled();
  });

  it("reports persisted worker failures instead of showing an endless queued rerun", async () => {
    const input = await approvalInput();
    const approved = await call("POST", "/api/technical-pricing/blocked-result/bi-adjustment", input);
    const envelope = JSON.parse(cloud.send.mock.calls[0][0].body.toString("utf8"));
    cloud.blobs.set(`orchestration/${source.submissionId}/${envelope.messageId}.json`, {
      state: "failed", reason: "technical-pricing execution failed: KeyError: flood",
    });
    const response = await call("GET", `/api/technical-pricing/${source.submissionId}`);
    expect(response.status).toBe(503);
    expect(response.data.error).toContain("KeyError: flood");
    expect(runtime.has(String(approved.data.requestId))).toBe(true);
    expect(cloud.send).toHaveBeenCalledTimes(2);
  });

  it("does not display another submission's treaty-wide draft while its own wording is pending", async () => {
    const otherDraft = JSON.parse(await readFile(join("contracts", "examples", "v1.3.0", "terms-draft.json"), "utf8"));
    otherDraft.treatyId = source.treatyId;
    const blobName = `terms-drafting/${source.treatyId}/drafts/other-submission.json`;
    cloud.blobs.set(blobName, otherDraft);
    cloud.blobs.set(`terms-drafting/${source.treatyId}/latest.json`, { blobName });
    const response = await call("GET", `/api/terms-drafts/${source.submissionId}`);
    expect(response.status).toBe(404);
    expect(response.data.error).toBe("No terms draft was found.");
  });

  async function quotedPricingFixture(singleLayer = false) {
    const priced = JSON.parse(await readFile(join("contracts", "examples", "v1.2.0", "technical-pricing-result.json"), "utf8"));
    priced.treatyId = source.treatyId;
    priced.requestId = source.requestId;
    priced.partitionKey = source.partitionKey;
    if (singleLayer) priced.layers = [priced.layers[0]];
    const blobName = `technical-pricing/${source.treatyId}/results/1-${priced.resultId}.json`;
    cloud.blobs.set(blobName, priced);
    cloud.blobs.set(`technical-pricing/${source.submissionId}/latest.json`, { blobName });
    cloud.blobs.set(`${source.submissionId}/draft.json`, { submissionId: source.submissionId,
      createdBy: { userId: "usr-underwriter", email: "maya.chen@alpenkreuz.ch" } });
    const template = JSON.parse(await readFile(join("terms-drafting-seed", "70_terms_drafting_request.json"), "utf8"));
    vi.spyOn(cloud.workflow(), "termsRequest").mockImplementation(async (result, submissionId) =>
      buildTermsDraftingRequest(result, undefined, { ...template, submissionId }));
    return priced;
  }
  const quotePath = (resultId: string, layer: string) =>
    `/api/technical-pricing/${encodeURIComponent(resultId)}/layers/${encodeURIComponent(layer)}/decision`;

  it("waits for the current Terms request instead of surfacing the superseded BI block", async () => {
    const originalRequestId = source.requestId;
    const biApproval = await call("POST", "/api/technical-pricing/blocked-result/bi-adjustment", await approvalInput());
    expect(biApproval.status, JSON.stringify(biApproval.data)).toBe(202);
    const approvedRequest = runtime.get(String(biApproval.data.requestId));
    if (!approvedRequest) throw new Error("The approved BI pricing request was not persisted.");
    source = approvedRequest;
    const priced = await quotedPricingFixture(true);
    const layer = priced.layers[0];
    cloud.blobs.set(`orchestration/${source.submissionId}/original-bi-block.json`, {
      state: "blocked", nextAgent: "technical-pricing", requestId: originalRequestId,
      reason: blocked.blockedReasons[0],
    });
    const confirmed = await call("POST", quotePath(priced.resultId, layer.layer), {
      quotedRol: layer.technicalRateOnLine * 1.01, decision: "COUNTER_OFFER",
      reason: "Commercial margin reviewed and confirmed.",
    });
    expect(confirmed.status, JSON.stringify(confirmed.data)).toBe(200);
    expect(confirmed.data).toMatchObject({ underwriterDecision: { status: "COMPLETE" } });
    const originalPricing = structuredClone(confirmed.data);
    const termsEnvelope = JSON.parse(cloud.send.mock.calls.at(-1)![0].body.toString("utf8"));
    const currentStatePath = `orchestration/${source.submissionId}/${termsEnvelope.messageId}.json`;
    cloud.blobs.set(currentStatePath, { state: "running", nextAgent: "terms-drafting" });
    const response = await call("GET", `/api/terms-drafts/${source.submissionId}`);
    expect(response.status, JSON.stringify(response.data)).toBe(202);
    expect(response.data).toMatchObject({ status: "PENDING", stage: "terms-drafting" });
    expect(cloud.blobs.get(`orchestration/${source.submissionId}/original-bi-block.json`))
      .toMatchObject({ state: "blocked", reason: blocked.blockedReasons[0] });
    expect([...cloud.blobs.values()]).toContainEqual(originalPricing);
    cloud.send.mockClear();
    cloud.blobs.set(currentStatePath, { state: "blocked", reason: "Current clause library is missing." });
    const currentBlock = await call("GET", `/api/terms-drafts/${source.submissionId}`);
    expect(currentBlock).toMatchObject({ status: 409, data: { error: "Current clause library is missing." } });
    expect(cloud.send).not.toHaveBeenCalled();
    cloud.blobs.set(currentStatePath, { state: "failed", reason: "Current Terms execution failed." });
    const currentFailure = await call("GET", `/api/terms-drafts/${source.submissionId}`);
    expect(currentFailure).toMatchObject({ status: 503, data: { error: "Current Terms execution failed." } });
  });

  it("quoted pricing API validates rates and reasons, recomputes figures, and retries idempotently", async () => {
    const priced = await quotedPricingFixture();
    cloud.blobs.set(`technical-pricing/${priced.requestId}/latest.json`,
      cloud.blobs.get(`technical-pricing/${source.submissionId}/latest.json`));
    const layer = priced.layers[0];
    const path = quotePath(priced.resultId, layer.layer);
    for (const quotedRol of [0, -1, null]) {
      expect((await call("POST", path, { quotedRol, decision: "COUNTER_OFFER", reason: "Invalid rate." })).status).toBe(400);
    }
    expect(await call("POST", path, { quotedRol: layer.technicalRateOnLine * 1.1, decision: "COUNTER_OFFER", reason: "" }))
      .toMatchObject({ status: 400, data: { error: expect.stringContaining("reason") } });
    const input = { quotedRol: layer.technicalRateOnLine * 1.1, decision: "COUNTER_OFFER",
      reason: "Commercial rate selected.", quotedPremium: 1, adequacy: 1000 };
    const first = await call("POST", path, input);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    expect(first.data).toMatchObject({ underwriterDecision: { layers: [{
      quotedPremium: input.quotedRol * layer.limit, adequacy: input.quotedRol / layer.technicalRateOnLine, status: "CONFIRMED",
    }] } });
    const retry = await call("POST", path, input);
    expect(retry.status, JSON.stringify(retry.data)).toBe(200);
    expect(retry.data).toEqual(first.data);
    expect(cloud.events.filter(item => item.type === "LayerDecisionRecorded")).toHaveLength(1);
    expect((await call("POST", path, { ...input, quotedRol: input.quotedRol + .01 })).status).toBe(409);
    const latest = await call("GET", `/api/technical-pricing/${priced.requestId}`);
    expect(latest.status, JSON.stringify(latest.data)).toBe(200);
    expect(latest.data.resultId).toBe(first.data.resultId);
    expect(latest.data.underwriterDecision).toEqual(first.data.underwriterDecision);
  });

  it("quoted pricing API enforces the 0.95 escalation boundary and routes quoted rates into Terms", async () => {
    const priced = await quotedPricingFixture(true);
    const layer = priced.layers[0];
    const quotedRol = layer.technicalRateOnLine * .9499;
    const response = await call("POST", quotePath(priced.resultId, layer.layer), {
      quotedRol, decision: "COUNTER_OFFER", reason: "Senior review of commercial concession.",
    });
    expect(response.status, JSON.stringify(response.data)).toBe(200);
    expect(response.data).toMatchObject({ underwriterDecision: { status: "ESCALATED", completedAt: null, layers: [{
      status: "ESCALATED", quotedRol, quotedPremium: quotedRol * layer.limit,
    }] } });
    expect(response.data.auditEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ eventType: "PricingEscalated", details: expect.objectContaining({ requiredRole: "SeniorUnderwriter" }) }),
    ]));
    const request = [...cloud.blobs.values()].find((item: { docType?: string }) => item.docType === "TermsDraftingRequest");
    expect(request).toMatchObject({ layerDecisions: [{ agreedRateOnLine: quotedRol }] });
    const before = cloud.events.length;
    expect((await call("POST", quotePath(priced.resultId, layer.layer), {
      quotedRol, decision: "COUNTER_OFFER", reason: "Senior review of commercial concession.",
    })).status).toBe(200);
    expect(cloud.events).toHaveLength(before);
  });

  it("quoted pricing API does not escalate at exactly 0.95 and records the authenticated identity", async () => {
    const priced = await quotedPricingFixture(true);
    const layer = priced.layers[0];
    vi.stubEnv("WEBSITE_INSTANCE_ID", "production-test");
    const path = quotePath(priced.resultId, layer.layer);
    const input = { quotedRol: layer.technicalRateOnLine * .95, decision: "COUNTER_OFFER", reason: "Within delegated authority." };
    expect((await call("POST", path, input)).status).toBe(401);
    const identity = Buffer.from(JSON.stringify({ claims: [
      { typ: "oid", val: "actual-underwriter" }, { typ: "preferred_username", val: "actual@alpenkreuz.ch" },
      { typ: "name", val: "Actual Underwriter" }, { typ: "roles", val: "Underwriter" },
    ] })).toString("base64");
    cloud.blobs.set(`${source.submissionId}/draft.json`, { submissionId: source.submissionId,
      createdBy: { userId: "actual-underwriter", email: "actual@alpenkreuz.ch" } });
    const response = await call("POST", path, input, session, identity);
    expect(response.status, JSON.stringify(response.data)).toBe(200);
    expect(response.data).toMatchObject({ underwriterDecision: { status: "COMPLETE", layers: [{
      status: "CONFIRMED", decidedBy: "actual@alpenkreuz.ch",
    }] } });
  });

  it("quoted pricing API recovers the same immutable decision after a persistence interruption", async () => {
    const priced = await quotedPricingFixture(true);
    const layer = priced.layers[0];
    vi.spyOn(cloud.workflow(), "save").mockRejectedValueOnce(new Error("Temporary database outage."));
    const path = quotePath(priced.resultId, layer.layer);
    const input = { quotedRol: layer.technicalRateOnLine * 1.01, decision: "COUNTER_OFFER", reason: "Commercial margin reviewed." };
    expect((await call("POST", path, input)).status).toBe(500);
    const retry = await call("POST", path, input);
    expect(retry.status, JSON.stringify(retry.data)).toBe(200);
    const stored = [...cloud.blobs.values()].filter(item => typeof item === "object" && item !== null &&
      "docType" in item && item.docType === "TechnicalPricingResult" && "underwriterDecision" in item && item.underwriterDecision);
    expect(stored).toHaveLength(1);
    expect(cloud.events.filter(item => item.type === "PricingDecisionRecorded")).toHaveLength(1);
  });
});
