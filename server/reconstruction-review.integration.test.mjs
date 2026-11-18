// @vitest-environment node
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryReviewContainer } from "./test-fixtures/review-container.mjs";

const state = vi.hoisted(() => ({ blobs: new Map(), writes: [], governanceEvents: [], send: vi.fn(), save: vi.fn(), pricing: vi.fn(), review: null }));
vi.mock("@azure/storage-blob", () => ({
  BlobServiceClient: class {
    getContainerClient(container) {
      return {
        getBlobClient(name) {
          return { async download() {
            const value = state.blobs.get(`${container}/${name}`);
            if (!value) throw Object.assign(new Error("Not found"), { statusCode: 404 });
            return { readableStreamBody: Readable.from([JSON.stringify(value)]) };
          } };
        },
        getBlockBlobClient(name) {
          const key = `${container}/${name}`;
          return {
            url: `https://storage.example.test/${key}`,
            async upload(body, _length, options) {
              if (options.conditions?.ifNoneMatch && state.blobs.has(key)) {
                throw Object.assign(new Error("Immutable conflict"), { statusCode: 412 });
              }
              const document = JSON.parse(body);
              state.writes.push(document);
              state.blobs.set(key, document);
            },
          };
        },
        async *listBlobsFlat({ prefix }) {
          for (const key of state.blobs.keys()) {
            if (key.startsWith(`${container}/${prefix}`)) yield { name: key.slice(container.length + 1) };
          }
        },
      };
    }
  },
}));
vi.mock("@azure/service-bus", () => ({
  ServiceBusClient: class { createSender() { return { sendMessages: state.send }; } },
}));
vi.mock("./cosmos-workflow.mjs", async importOriginal => ({
  ...await importOriginal(),
  getCosmosWorkflow: async () => ({
    container: state.review, programme: async ({ treatyId }) => ({ treatyId }),
    document: async () => null, references: { readById: async () => null },
    reconstructionReviewSources: async () => ({ assumptions: { exposure: { blendWeightVendorA: .6 } } }),
    pricingRequest: state.pricing, save: state.save, governanceConfiguration: async () => ({}),
  }),
}));
vi.mock("./governance-workflow.mjs", async importOriginal => ({
  ...await importOriginal(),
  InProcessEventBus: class { async publish(event) { state.governanceEvents.push(event); return event; } },
  GovernanceWorker: class { state() { return { findings: [] }; } },
  scheduleDailyPortfolioMonitoring: vi.fn(),
}));
import { handleSubmissionApi, resumePendingPricingResult } from "./submission-api.mjs";
import { buildTechnicalPricingRequest } from "./reconstruction-workflow.mjs";
import { authorityMatrix } from "./bind-authority.mjs";

const demoActor = { userId: "usr-underwriter", email: "demo@alpenkreuz.ch" };
const authenticated = { userId: "entra-reviewer", email: authorityMatrix.profiles[0].upn, displayName: "Actual Reviewer" };
const reason = "Reviewed against the underlying submission records.";
let original;
async function post(suffix, body, identity = true) {
  const headers = { "x-atlas-demo-session": JSON.stringify(demoActor) };
  if (identity) headers["x-ms-client-principal"] = typeof identity === "string" ? identity : Buffer.from(JSON.stringify({ claims: [
    { typ: "oid", val: authenticated.userId }, { typ: "preferred_username", val: authenticated.email },
    { typ: "name", val: authenticated.displayName },
  ] })).toString("base64");
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: "POST", headers });
  const result = {};
  const response = { writeHead(status) { result.status = status; }, end(body) { result.body = JSON.parse(body); } };
  await handleSubmissionApi(request, response, `/api/exposure-reconstruction/${original.resultId}/${suffix}`);
  return result;
}
beforeEach(() => {
  vi.clearAllMocks(); state.blobs.clear(); state.writes.length = 0; state.governanceEvents.length = 0;
  state.review = memoryReviewContainer();
  for (const [name, value] of Object.entries({
    STORAGE_BLOB_ENDPOINT: "https://storage.example.test", SERVICE_BUS_NAMESPACE_FQDN: "bus.servicebus.windows.net",
    DATA_PROVIDER: "cosmos", WEBSITE_INSTANCE_ID: "test-instance",
  })) vi.stubEnv(name, value);
  original = JSON.parse(readFileSync(new URL("../contracts/examples/v1.1.0/exposure-reconstruction-result.json", import.meta.url), "utf8"));
  original.submissionId = "SUB-REVIEW";
  original.inputRefs = {
    lineage: "lineage-TR-2027-001", current_terms: "terms-current", current_model: "model-current",
    current_loss: "loss-current", prior_terms: "terms-prior", prior_model: "model-prior",
  };
  state.blobs.set(`submissions/${original.submissionId}/draft.json`, { createdBy: demoActor, submissionId: original.submissionId });
  state.blobs.set("intake-results/exposure-reconstruction/original.json", original);
  state.pricing.mockImplementation(buildTechnicalPricingRequest);
});
afterEach(() => vi.unstubAllEnvs());

describe("reconstruction review API", () => {
  it("rejects missing reasons and missing production identities without saving a review", async () => {
    expect(await post("findings/finding-1/resolve", { action: "NOTED", comment: "short" }))
      .toMatchObject({ status: 400, body: { error: expect.stringContaining("10 characters") } });
    expect((await post("findings/finding-1/resolve", { action: "NOTED", comment: reason }, false)).status).toBe(401);
    expect((await post("findings/finding-1/resolve", { action: "NOTED", comment: reason }, "invalid-principal")).status).toBe(401);
    expect((await post("findings/finding-1/resolve", { action: "NOTED", comment: reason }, Buffer.from("null").toString("base64"))).status).toBe(401);
    expect(state.writes).toHaveLength(0);
    expect(state.send).not.toHaveBeenCalled();
  });

  it("blocks confirmation of open warnings, then sends the exact authenticated basis to live pricing", async () => {
    const basis = { baseline: "BROKER_STATED_EXPIRING", modelWeights: { modelA: 70, modelB: 30 }, loadings: [], reason };
    expect((await post("confirm-basis", basis)).status).toBe(400);
    const review = await post("findings/finding-1/resolve", { action: "NOTED", comment: reason });
    expect(review.status).toBe(200);
    expect(review.body.reviewConfig.modelWeights).toEqual({ modelA: 60, modelB: 40 });
    expect(state.send).not.toHaveBeenCalled();
    expect(review.body.auditEvents.at(-1).details).toMatchObject({ actor: authenticated, oldStatus: "OPEN", newStatus: "NOTED", reason });
    original = review.body;
    const confirmation = await post("confirm-basis", basis);
    expect(confirmation.status).toBe(200);
    const request = state.writes.find(document => document.docType === "TechnicalPricingRequest");
    const confirmed = state.writes.find(document => document.exposureBasis && document.docType === "ExposureReconstructionResult");
    expect(request.exposureBasis).toEqual(confirmation.body.exposureBasis);
    expect(request.exposureBasis).toMatchObject({ ...basis, actor: authenticated, baselineTiv: original.summary.brokerStatedPriorTiv });
    expect(confirmed.auditEvents.some(event => event.eventType === "ExposureBasisConfirmed")).toBe(true);
    expect(state.governanceEvents).toHaveLength(2);
    for (const event of state.governanceEvents) {
      expect(event.actor).toEqual({ type: "user", userId: "uw.charlotte.waltson" });
      expect(event.payload.authenticatedActor).toEqual(authenticated);
    }
    expect(state.writes.indexOf(confirmed)).toBeLessThan(state.writes.indexOf(request));
    expect(state.send).toHaveBeenCalledOnce();
    expect(state.save).toHaveBeenCalledWith(request, "technical-pricing-request");
    const savedRequest = [...state.blobs.entries()].find(([, document]) => document.docType === "TechnicalPricingRequest");
    state.blobs.delete(savedRequest[0]);
    const { BlobServiceClient } = await import("@azure/storage-blob");
    const publish = vi.fn();
    await resumePendingPricingResult(new BlobServiceClient().getContainerClient("intake-results"), original.submissionId, publish);
    expect(publish.mock.calls[0][0]).toEqual(request);
  });

  it("rejects a stale version instead of replacing its immutable audit history", async () => {
    expect((await post("findings/finding-1/resolve", { action: "NOTED", comment: reason })).status).toBe(200);
    expect((await post("findings/finding-1/resolve", { action: "ASK_BROKER", comment: reason })).status).toBe(409);
    expect(state.writes.filter(document => document.docType === "ExposureReconstructionResult")).toHaveLength(1);
    expect(state.blobs.get("intake-results/exposure-reconstruction/original.json")).toEqual(original);
  });
});
