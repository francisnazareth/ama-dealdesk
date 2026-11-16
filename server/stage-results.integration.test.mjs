// @vitest-environment node
import { Readable } from "node:stream";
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

const actor = { userId: "usr-underwriter", email: "reviewer@alpenkreuz.ch" };
const submissionId = "SUB-PENDING";

async function get(path, user = actor) {
  const request = Object.assign(Readable.from([]), {
    method: "GET", headers: { "x-atlas-demo-session": JSON.stringify(user) },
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
