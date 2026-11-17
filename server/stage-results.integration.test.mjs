// @vitest-environment node
import { Readable } from "node:stream";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const blobs = vi.hoisted(() => new Map());
vi.mock("@azure/storage-blob", () => ({
  BlobServiceClient: class {
    getContainerClient(container) {
      return {
        getBlobClient(name) {
          return {
            async download() {
              const key = `${container}/${name}`;
              if (!blobs.has(key)) throw Object.assign(new Error("Not found"), { statusCode: 404 });
              return { readableStreamBody: Readable.from([JSON.stringify(blobs.get(key))]) };
            },
          };
        },
        async *listBlobsFlat({ prefix }) {
          for (const key of blobs.keys()) {
            if (key.startsWith(`${container}/${prefix}`)) yield { name: key.slice(container.length + 1) };
          }
        },
      };
    }
  },
}));
vi.mock("@azure/service-bus", () => ({
  ServiceBusClient: class { createSender() { return {}; } },
}));

import { handleSubmissionApi } from "./submission-api.mjs";
import { materializeTechnicalPricingResult, recordLayerDecision } from "./pricing-workflow.mjs";
import { materializeTermsDraft } from "./terms-workflow.mjs";

const actor = { userId: "usr-underwriter", email: "reviewer@alpenkreuz.ch" };
const submissionId = "SUB-PENDING";

async function get(path, user = actor, identity) {
  const request = Object.assign(Readable.from([]), {
    method: "GET", headers: { "x-atlas-demo-session": JSON.stringify(user),
      ...(identity ? { "x-ms-client-principal": identity } : {}) },
  });
  const result = {};
  const response = {
    writeHead(status) { result.status = status; },
    end(body) { result.body = JSON.parse(body); },
  };
  expect(await handleSubmissionApi(request, response, path)).toBe(true);
  return result;
}

beforeEach(() => {
  blobs.clear();
  vi.stubEnv("STORAGE_BLOB_ENDPOINT", "https://storage.example.test");
  vi.stubEnv("SERVICE_BUS_NAMESPACE_FQDN", "bus.servicebus.windows.net");
  vi.stubEnv("SUBMISSIONS_CONTAINER_NAME", "submissions");
  vi.stubEnv("INTAKE_RESULTS_CONTAINER_NAME", "intake-results");
  vi.stubEnv("DATA_PROVIDER", "cosmos");
  vi.stubEnv("WEBSITE_INSTANCE_ID", "test-instance");
  blobs.set(`submissions/${submissionId}/draft.json`, {
    submissionId, status: "draft", createdBy: actor,
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("contract pricing pointers", () => {
  it.each(["older", "newer"])("does not bind using %s unconfirmed pricing", async pointerAge => {
    const directory = await mkdtemp(join(tmpdir(), "atlas-bind-pointer-"));
    vi.stubEnv("DATA_PROVIDER", "json");
    vi.stubEnv("DATA_RUNS_DIR", directory);
    try {
      const read = async (directory, name) => JSON.parse(await readFile(join(directory, name), "utf8"));
      const request = await read("terms-drafting-seed", "70_terms_drafting_request.json");
      const pricingRequest = await read("technical-pricing-seed", "50_technical_pricing_request.json");
      const unconfirmed = materializeTechnicalPricingResult(pricingRequest,
        await read("technical-pricing-seed", "95_expected_pricing_result.json"));
      const user = { userId: actor.userId, upn: actor.email, email: actor.email,
        displayName: "Actual Underwriter", roles: ["Underwriter"] };
      let confirmed = unconfirmed;
      for (const decision of request.layerDecisions) {
        confirmed = recordLayerDecision({ result: confirmed, layerName: decision.layer, actor: user,
          decision: { quotedRol: decision.agreedRateOnLine, decision: "COUNTER_OFFER",
            reason: "Human reviewed quote.", programmeParticipation: { ourLinePct: .4, placementRole: "Follow" } } }).updated;
      }
      request.technicalPricingResultId = confirmed.resultId;
      request.ourProposedWrittenLinePct = .4;
      const draft = materializeTermsDraft(request, await read("terms-drafting-seed", "97_expected_terms_draft.json"), "sha256:pointer-test");
      draft.layers = draft.layers.map(layer => {
        const quote = confirmed.underwriterDecision.layers.find(item => item.layer === layer.layer);
        return { ...layer, agreedRateOnLine: quote.quotedRol, depositPremium: quote.quotedPremium,
          agreedToTechnicalRatio: quote.adequacy };
      });
      draft.premium.depositPremiumTotal = draft.layers.reduce((sum, layer) => sum + layer.depositPremium, 0);
      const pending = { ...unconfirmed,
        resultVersion: pointerAge === "older" ? unconfirmed.resultVersion : confirmed.resultVersion + 1 };
      const pendingPath = `technical-pricing/${pending.treatyId}/results/unconfirmed.json`;
      blobs.set(`intake-results/${pendingPath}`, pending);
      blobs.set(`intake-results/technical-pricing/${confirmed.treatyId}/results/confirmed.json`, confirmed);
      blobs.set(`intake-results/technical-pricing/${confirmed.requestId}/latest.json`, { blobName: pendingPath });
      blobs.set(`intake-results/terms-drafting/${draft.treatyId}/request.json`, request);
      blobs.set(`intake-results/terms-drafting/${draft.treatyId}/drafts/draft.json`, draft);
      const identity = Buffer.from(JSON.stringify({ claims: [
        { typ: "oid", val: user.userId }, { typ: "preferred_username", val: user.upn },
        { typ: "name", val: user.displayName }, { typ: "roles", val: "Underwriter" },
      ] })).toString("base64");
      const before = structuredClone([...blobs]);
      const context = await get(`/api/terms-drafts/${draft.id}/bind`, actor, identity);
      expect(context.status, JSON.stringify(context.body)).toBe(200);
      expect(context.body.referrals).toEqual(expect.arrayContaining([expect.objectContaining({ clauseId: "CL-EXC-021" })]));
      if (pointerAge === "older") {
        expect(context.body.readinessError).toBeNull();
        expect(context.body.termsHash).toMatch(/^sha256:/);
        expect(context.body.metrics.layers.map(layer => layer.quotedRol))
          .toEqual(draft.layers.map(layer => layer.agreedRateOnLine));
      } else {
        expect(context.body.readinessError).toContain("A confirmed quoted rate");
        expect(context.body.metrics).toBeNull();
        expect(context.body.termsHash).toBeNull();
      }
      expect([...blobs]).toEqual(before);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe.each([
  ["exposure-reconstruction", "exposure-reconstruction"],
  ["technical-pricing", "technical-pricing"],
  ["terms-drafts", "terms-drafting"],
])("%s result availability", (route, stage) => {
  it("returns pending for an accessible submission before a result exists", async () => {
    expect(await get(`/api/${route}/${submissionId}`)).toEqual({
      status: 202, body: { status: "PENDING", submissionId, stage },
    });
  });

  it("keeps unknown submissions as not found", async () => {
    expect((await get(`/api/${route}/SUB-UNKNOWN`)).status).toBe(404);
  });

  it("does not reveal an inaccessible submission", async () => {
    expect((await get(`/api/${route}/${submissionId}`, {
      userId: "outsider", email: "outsider@alpenkreuz.ch",
    })).status).toBe(404);
  });

  it.each([["blocked", 409], ["failed", 503]])("does not turn a %s workflow into pending", async (state, status) => {
    blobs.set(`intake-results/orchestration/${submissionId}/request.json`, {
      state, reason: "Source data requires review.",
    });
    expect(await get(`/api/${route}/${submissionId}`)).toEqual({
      status, body: { error: "Source data requires review." },
    });
  });
});
