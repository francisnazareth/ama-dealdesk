// @vitest-environment node
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ blobs: new Map(), revisions: new Map(), published: [] }));
vi.mock("@azure/storage-blob", () => ({
  BlobServiceClient: class {
    getContainerClient(container) {
      const client = name => ({
        async download() {
          const value = state.blobs.get(`${container}/${name}`);
          if (!value) throw Object.assign(new Error("Not found"), { statusCode: 404 });
          return { readableStreamBody: Readable.from([JSON.stringify(value)]), etag: String(state.revisions.get(`${container}/${name}`) ?? 0) };
        },
        async upload(body, _size, options) {
          const key = `${container}/${name}`;
          if (options?.conditions?.ifNoneMatch === "*" && state.blobs.has(key)) {
            throw Object.assign(new Error("Already exists"), { statusCode: 412 });
          }
          if (options?.conditions?.ifMatch && options.conditions.ifMatch !== String(state.revisions.get(key) ?? 0)) {
            throw Object.assign(new Error("Changed"), { statusCode: 412 });
          }
          state.blobs.set(key, JSON.parse(body));
          state.revisions.set(key, (state.revisions.get(key) ?? 0) + 1);
          return { etag: String(state.revisions.get(key)) };
        },
        async uploadData(bytes, options) { return this.upload(bytes.toString("utf8"), bytes.length, options); },
      });
      return {
        getBlobClient: client, getBlockBlobClient: client,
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
  ServiceBusClient: class { createSender() { return {}; } },
}));
vi.mock("./governance-workflow.mjs", async importOriginal => {
  const original = await importOriginal();
  return {
    ...original,
    loadGovernanceSeeds: async () => ({ register: {}, policies: {}, config: {} }),
    loadAuditEvents: async () => [],
    scheduleDailyPortfolioMonitoring: () => {},
    InProcessEventBus: class {
      sequences = new Map();
      async publish(event) { state.published.push(event); return event; }
    },
    GovernanceWorker: class { engines = new Map(); state() { return { findings: [] }; } },
  };
});

import { handleSubmissionApi } from "./submission-api.mjs";

const actor = { userId: "usr-underwriter", email: "reviewer@alpenkreuz.ch" };
const principal = Buffer.from(JSON.stringify({ claims: [
  { typ: "name", val: "Entra Reviewer" },
  { typ: "oid", val: "actual-entra-id" },
  { typ: "preferred_username", val: "entra@example.test" },
] })).toString("base64");
const headers = {
  "x-atlas-demo-session": JSON.stringify(actor),
  "x-ms-client-principal": principal,
  "x-ms-token-aad-access-token": "delegated-graph-token",
};

async function call(action, input, requestHeaders = headers) {
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(input))]), { method: "POST", headers: requestHeaders });
  const result = {};
  const response = {
    writeHead(status) { result.status = status; },
    end(body) { result.body = JSON.parse(body); },
  };
  expect(await handleSubmissionApi(request, response, `/api/submissions/SUB-real-api/broker-query/${action}`)).toBe(true);
  return result;
}

beforeEach(() => {
  state.blobs.clear();
  state.revisions.clear();
  state.published.length = 0;
  vi.stubEnv("STORAGE_BLOB_ENDPOINT", "https://storage.example.test");
  vi.stubEnv("SERVICE_BUS_NAMESPACE_FQDN", "bus.servicebus.windows.net");
  vi.stubEnv("SUBMISSIONS_CONTAINER_NAME", "submissions");
  vi.stubEnv("INTAKE_RESULTS_CONTAINER_NAME", "intake-results");
  vi.stubEnv("DATA_PROVIDER", "json");
  vi.stubEnv("WEBSITE_INSTANCE_ID", "test-instance");
  vi.stubEnv("AZURE_OPENAI_ANALYSIS_ENDPOINT", "");
  vi.stubEnv("ATLAS_GRAPH_DRAFTS", "true");
  vi.stubEnv("ATLAS_COMPANY_NAME", "Configured Re");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  state.blobs.set("submissions/SUB-real-api/draft.json", {
    submissionId: "SUB-real-api", source: "email", status: "draft",
    createdBy: { userId: "actual-entra-id", email: "entra@example.test" },
    treatyDetails: { cedent: "Test Treaty", umr: "B1234", quoteDeadline: "2026-12-11" },
    sender: { displayName: "Alex Broker", address: "alex@example.test" },
  });
  state.blobs.set("submissions/SUB-real-api/files/file-1.json", {
    fileId: "file-1", fileName: "loss.xlsx",
    issues: [{ severity: "warning", message: "Missing or unclear loss history." }],
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("registered broker-query API with submission storage", () => {
  it("limits 29 warnings to ten issues without network calls even when an analysis model is configured", async () => {
    vi.stubEnv("AZURE_OPENAI_ANALYSIS_ENDPOINT", "https://analysis.openai.azure.com");
    vi.stubEnv("FOUNDRY_MODEL_DEPLOYMENT_NAME", "existing-analysis");
    const fetcher = vi.fn(async () => { throw new Error("Unexpected network call during draft preparation"); });
    vi.stubGlobal("fetch", fetcher);
    state.blobs.get("submissions/SUB-real-api/files/file-1.json").issues = Array.from({ length: 29 }, (_, index) => ({
      severity: "warning", message: `Missing or unclear location ${String(index + 1).padStart(2, "0")}.`,
    }));
    const loaded = await call("draft", { timeZone: "Europe/Zurich" });
    expect(loaded.status).toBe(200);
    expect(loaded.body.warnings).toHaveLength(29);
    expect(loaded.body.issues).toHaveLength(10);
    expect(loaded.body.notice).toBe("");
    expect(loaded.body.body).toContain("These are the first 10 items that I would like to be addressed.");
    expect(loaded.body.body).toContain("10. Please clarify: Missing or unclear location 10.");
    expect(loaded.body.body).not.toContain("location 11.");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("persists draft and clipboard audit events with actual Entra identity and timestamps, never the email body", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      id: "graph-actual", webLink: "https://outlook.office.com/mail/drafts/id/graph-actual",
    }), { status: 201, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetcher);
    const loaded = await call("draft", { timeZone: "Europe/Zurich" });
    expect(loaded.status).toBe(200);
    expect(loaded.body.template.to).toBe("alex@example.test");
    const input = {
      warningsHash: loaded.body.warningsHash, issueIds: loaded.body.issues.map(issue => issue.id),
      to: loaded.body.template.to, cc: "", subject: "Reviewed subject", body: "Confidential edited email body",
    };
    expect((await call("outlook-draft", input)).status).toBe(201);
    const reopened = await call("draft", { timeZone: "Europe/Zurich" });
    expect(reopened.body.outlookDraft.id).toBe("graph-actual");
    expect((await call("outlook-draft", input)).status).toBe(200);
    expect((await call("copied", input)).status).toBe(200);
    const events = [...state.blobs.entries()].filter(([name]) => name.startsWith("intake-results/SUB-real-api/audit/")).map(([, event]) => event);
    expect(events.map(event => event.eventType).sort()).toEqual(["BrokerQueryCopied", "BrokerQueryDraftCreated"]);
    for (const event of events) {
      expect(event.actor).toEqual({ type: "user", userId: "actual-entra-id", email: "entra@example.test" });
      expect(event.submissionId).toBe("SUB-real-api");
      expect(event.details.umr).toBe("B1234");
      expect(event.details.issueIds).toEqual(input.issueIds);
      expect(Number.isFinite(Date.parse(event.occurredAt))).toBe(true);
      expect(JSON.stringify(event)).not.toContain(input.body);
    }
    expect(events.find(event => event.eventType === "BrokerQueryDraftCreated").details.graphMessageId).toBe("graph-actual");
    expect(state.published).toHaveLength(2);
    expect(JSON.stringify(state.published)).not.toContain(input.body);
    expect(fetcher.mock.calls.map(call => call[0])).toEqual(["https://graph.microsoft.com/v1.0/me/messages"]);
  });

  it("authorizes the actual Entra owner, never the client-supplied demo identity", async () => {
    const outsider = Buffer.from(JSON.stringify({ claims: [
      { typ: "oid", val: "outsider" }, { typ: "preferred_username", val: "outsider@example.test" },
      { typ: "name", val: "Different User" },
    ] })).toString("base64");
    const response = await call("draft", { timeZone: "UTC" }, {
      ...headers, "x-ms-client-principal": outsider,
    });
    expect(response.status).toBe(404);
    expect(state.published).toHaveLength(0);
    expect([...state.blobs.keys()].some(name => name.includes("/broker-query/"))).toBe(false);
    expect((await call("draft", { timeZone: "UTC" }, {
      ...headers, "x-atlas-demo-session": JSON.stringify({ userId: "outsider", email: "outsider@alpenkreuz.ch" }),
    })).status).toBe(200);
  });
});
