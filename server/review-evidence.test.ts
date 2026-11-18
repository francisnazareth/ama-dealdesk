import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { ReviewStore, reviewCsv } from "./review-store.mjs";
import { captureReviewArtifact, createReviewApi, linkSubmissionReview, registerReviewRun } from "./review-service.mjs";
import { capturedActor, captureArtifactValues, deterministicModel, normalizeTrailEvent } from "./value-provenance.mjs";

const directories: string[] = [];
async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "atlas-review-"));
  directories.push(directory);
  return new ReviewStore({ directory });
}
const actor = capturedActor({ userId: "oid-1", upn: "reviewer@example.test", displayName: "Reviewer", roles: ["Underwriter"] });
const event = (id: string, runId = "SUB-1", action = "PricingDecisionRecorded") => ({
  eventId: id, runId, occurredAt: "2026-11-18T04:30:00.000Z", actor, action, objectId: "Upper flood",
  before: 0.02, after: 0.03, reason: "Reviewed the loss basis.", model: deterministicModel(), governance: [], valueIds: [], legacy: false,
});
afterEach(async () => { for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true }); });

describe("durable treaty review evidence", () => {
  it("registers the same run concurrently without accepting a changed submission", async () => {
    const store = await fixture();
    await Promise.all(Array.from({ length: 5 }, () => registerReviewRun(store, "treaty", "SUB-one", "SUB-one")));
    expect(await store.list("treaty", "ReviewRun", "run-")).toHaveLength(1);
    await expect(registerReviewRun(store, "treaty", "SUB-one", "SUB-other")).rejects.toMatchObject({ status: 409 });
  });

  it("uses atomic Cosmos batches and verifies the captured head, not a later concurrent append", async () => {
    type Document = { id: string; partitionKey: string; docType: string; body: Record<string, unknown>; _etag?: string };
    const records = new Map<string, Document>();
    let revision = 0;
    let onQuery: (() => Promise<void>) | undefined;
    const container = {
      item(id: string, partition: string) {
        return { async read() { return { resource: structuredClone(records.get(`${partition}/${id}`)) }; } };
      },
      items: {
        async batch(operations: { operationType: string; resourceBody: Document; id?: string; ifMatch?: string }[], partition: string) {
          for (const operation of operations) {
            const existing = records.get(`${partition}/${operation.resourceBody.id}`);
            if (operation.operationType === "Create" ? existing : existing?._etag !== operation.ifMatch) return { code: 412 };
          }
          for (const operation of operations) {
            const value = { ...structuredClone(operation.resourceBody), _etag: String(++revision) };
            records.set(`${partition}/${value.id}`, value);
          }
          return { code: 200, result: operations.map(() => ({ statusCode: 201 })) };
        },
        query(spec: { parameters: { name: string; value: unknown }[] }, options: { partitionKey: string }) {
          return { async fetchAll() {
            const callback = onQuery; onQuery = undefined;
            await callback?.();
            const max = spec.parameters.find(parameter => parameter.name === "@head")!.value as number;
            return { resources: [...records.values()].filter(document => document.partitionKey === options.partitionKey &&
              document.docType === "ReviewEvent" && Number(document.body.sequence) <= max).map(document => ({ body: document.body })) };
          } };
        },
      },
    };
    const store = new ReviewStore({ container });
    await Promise.all([store.append("treaty", event("one")), store.append("treaty", event("two"))]);
    onQuery = async () => { await store.append("treaty", event("three")); };
    expect((await store.trail("treaty")).verification).toMatchObject({ verified: true, eventCount: 2 });
    expect((await store.trail("treaty")).verification).toMatchObject({ verified: true, eventCount: 3 });
    records.delete(`review:treaty/event-${(await store.trail("treaty")).events[1].eventHash.slice(7)}`);
    expect((await store.trail("treaty")).verification.verified).toBe(false);
  });

  it("conditionally advances the Blob head while preserving concurrent decisions and ignoring uncommitted events", async () => {
    const records = new Map<string, { bytes: Buffer; etag: string }>();
    let revision = 0;
    const blobs = {
      async *listBlobsFlat({ prefix }: { prefix: string }) {
        for (const name of records.keys()) if (name.startsWith(prefix)) yield { name };
      },
      getBlobClient(name: string) {
        return { async download() {
          const value = records.get(name);
          if (!value) throw Object.assign(new Error("Missing"), { statusCode: 404 });
          return { readableStreamBody: Readable.from([value.bytes]), etag: value.etag };
        } };
      },
      getBlockBlobClient(name: string) {
        return { async uploadData(bytes: Buffer, options: { conditions: { ifMatch?: string; ifNoneMatch?: string } }) {
          const existing = records.get(name), condition = options.conditions;
          if ((condition.ifNoneMatch && existing) || (condition.ifMatch && condition.ifMatch !== existing?.etag)) {
            throw Object.assign(new Error("Changed"), { statusCode: 412 });
          }
          records.set(name, { bytes: Buffer.from(bytes), etag: String(++revision) });
        } };
      },
    };
    const store = new ReviewStore({ blobs });
    await Promise.all([store.append("treaty", event("one")), store.append("treaty", event("two"))]);
    expect((await new ReviewStore({ blobs }).trail("treaty")).verification).toMatchObject({ verified: true, eventCount: 2 });
    expect([...records.keys()].filter(name => name.includes("/event-")).length).toBeGreaterThanOrEqual(2);
    const first = (await store.trail("treaty")).events[0];
    const head = records.get(store.blobName("treaty", "head"))!;
    records.delete(store.blobName("treaty", "head"));
    expect((await store.trail("treaty")).verification.verified).toBe(false);
    records.set(store.blobName("treaty", "head"), head);
    records.delete(store.blobName("treaty", `event-${first.eventHash.slice(7)}`));
    expect((await store.trail("treaty")).verification.verified).toBe(false);
  });

  it("serializes concurrent appends, survives restart, deduplicates retries and rejects reused event IDs", async () => {
    const store = await fixture();
    await Promise.all(Array.from({ length: 5 }, (_, i) => store.append("treaty", event(`decision-${i}`))));
    const restarted = new ReviewStore({ directory: store.directory.slice(0, -"review".length) });
    expect((await restarted.trail("treaty")).verification).toMatchObject({ verified: true, eventCount: 5 });
    await restarted.append("treaty", event("decision-2"));
    expect((await store.trail("treaty")).events).toHaveLength(5);
    await expect(store.append("treaty", { ...event("decision-2"), after: 0.05 })).rejects.toMatchObject({ status: 409 });
  });

  it("detects edited, missing and truncated chains using the persisted head, and refuses further writes", async () => {
    const store = await fixture();
    await store.append("treaty", event("one"));
    const last = await store.append("treaty", event("two"));
    const path = store.fileName("treaty", `event-${last.eventHash.slice(7)}`);
    const original = await readFile(path, "utf8");
    await writeFile(path, JSON.stringify({ ...JSON.parse(original), after: 9 }));
    expect((await store.trail("treaty")).verification.verified).toBe(false);
    await expect(store.append("treaty", event("three"))).rejects.toMatchObject({ status: 409 });
    await rm(path);
    expect((await store.trail("treaty")).verification).toMatchObject({ verified: false });
  });

  it("retains two runs for the same treaty and preserves decisions through DemoReset", async () => {
    const store = await fixture();
    await store.append("SUB-first", event("upload", "SUB-first"));
    await linkSubmissionReview(store, "same-umr-treaty", "SUB-first");
    await store.append("same-umr-treaty", event("approved", "SUB-first", "FourEyesApproved"));
    await store.append("same-umr-treaty", event("reset", "SUB-first", "DemoReset"));
    await store.append("SUB-second", event("upload", "SUB-second"));
    await linkSubmissionReview(store, "same-umr-treaty", "SUB-second");
    const trail = await store.trail("same-umr-treaty");
    expect(trail.verification.verified).toBe(true);
    expect(trail.events.map(item => item.runId)).toEqual(["SUB-first", "SUB-first", "SUB-first", "SUB-second"]);
    expect(trail.events.some(item => item.action === "FourEyesApproved")).toBe(true);
    await expect(linkSubmissionReview(store, "different-treaty", "SUB-first")).rejects.toMatchObject({ status: 409 });
  });

  it("captures only supplied document evidence, keeps zero confidence and separates identical UMR runs", async () => {
    const snapshot = (id: string) => ({ intakeResultId: id, createdAt: "2026-11-18T04:30:00Z",
      treatyDetails: { umr: "SAME-UMR", inceptionDate: "2027-01-01" },
      fieldExtractions: { umr: { sourceFile: "slip.pdf", confidence: 0 } } });
    const one = captureArtifactValues({ artifact: snapshot("intake-one"), treatyId: "treaty", runId: "SUB-one" });
    const two = captureArtifactValues({ artifact: snapshot("intake-two"), treatyId: "treaty", runId: "SUB-two" });
    expect(one.find(value => value.path === "/treatyDetails/umr")).toMatchObject({
      sourceStatus: "PARTIAL", source: { fileName: "slip.pdf" }, confidence: 0,
    });
    expect(one.find(value => value.path === "/treatyDetails/umr")?.source).not.toHaveProperty("excerpt");
    expect(one.find(value => value.path === "/treatyDetails/inceptionDate")).toMatchObject({ sourceType: null, sourceStatus: "NOT_CAPTURED" });
    expect(one[0].valueId).not.toBe(two[0].valueId);
  });

  it("stores quoted ROL as human input and follows the exact premium input chain without claiming an LLM call", async () => {
    const store = await fixture();
    const artifact = {
      id: "pricing-one", resultId: "pricing-one", requestId: "request-one", treatyId: "treaty", docType: "TechnicalPricingResult",
      createdAt: "2026-11-18T04:30:00Z", engineVersion: "1.0", assumptionsVersion: "2027.1",
      provenance: { narrative: { llmDeployment: "configured-but-not-called", promptVersion: "p1" } },
      layers: [{ layer: "Flood upper", limit: 1_000_000, proposedRateOnLine: .03, technicalRateOnLine: .04,
        technicalPremium: 40_000, expectedLoss: 20_000, riskLoad: 5_000, credibilityZ: .5,
        experience: { burningCost: 10_000 }, exposure: { elBlendedAdjusted: 30_000 } }],
      underwriterDecision: { layers: [{ layer: "Flood upper", quotedRol: .035, quotedPremium: 35_000, adequacy: .875,
        decidedBy: "reviewer@example.test", decidedAt: "2026-11-18T04:30:00Z", reason: "Independent case review." }] },
      auditEvents: [],
    };
    const context = { artifact, treatyId: "treaty", runId: "SUB-one", submissionId: "SUB-one" };
    const values = await captureReviewArtifact(store, context);
    const premium = values.find(value => value.path.endsWith("/quotedPremium"))!;
    const quoted = values.find(value => value.path.endsWith("/quotedRol"))!;
    expect(premium.source.inputs).toContain(quoted.valueId);
    expect(quoted).toMatchObject({ sourceType: "UNDERWRITER_INPUT", human: { actor: { upn: "reviewer@example.test" } } });
    expect(values.find(value => value.path.endsWith("/technicalRateOnLine"))?.model.kind).toBe("DETERMINISTIC");
    expect((await store.values("treaty")).length).toBe(values.length);
    await captureReviewArtifact(store, context);
    expect((await store.trail("treaty")).events).toHaveLength(1);
  });

  it("exports the full trail despite display filters and preserves quoted CSV data safely", async () => {
    const store = await fixture();
    await store.append("treaty", event("one", "SUB-one"));
    await store.append("treaty", { ...event("two", "SUB-two"), reason: "=HYPERLINK(\"bad\")\nquoted, text" });
    const api = createReviewApi({ getStore: async () => store, loadContext: async () => ({ treatyId: "treaty" }), authorize: () => actor });
    let data = "";
    const response = { writeHead() {}, end(body: string) { data = body; } };
    await api({ method: "GET", url: "/api/treaties/treaty/decision-trail/export?format=json&runId=SUB-one" }, response,
      "/api/treaties/treaty/decision-trail/export");
    expect(JSON.parse(data).events).toHaveLength(2);
    expect(JSON.parse(data).verification.verified).toBe(true);
    const csv = reviewCsv((await store.trail("treaty")).events);
    expect(csv).toContain("schemaVersion,eventId,treatyId,sequence");
    expect(csv).toContain("eventHash");
    expect(csv).toContain(`"'=HYPERLINK(""bad"")\nquoted, text"`);
    for (const method of ["DELETE", "PUT", "PATCH", "POST"]) {
      await expect(api({ method, url: "/api/treaties/treaty/decision-trail" }, response,
        "/api/treaties/treaty/decision-trail")).rejects.toMatchObject({ status: 405 });
    }
    await api({ method: "GET", url: "/api/treaties/treaty/decision-trail/export?format=csv" }, response,
      "/api/treaties/treaty/decision-trail/export");
    expect(data).toContain("trailVerified,trailHeadHash,trailBrokenAt,trailScope");
    expect(data).toContain('"true"');
  });

  it("returns all requested intake, exposure, pricing and clause values with resolvable engine inputs", async () => {
    const store = await fixture();
    const createdAt = "2026-11-18T04:30:00Z";
    const stages = [
      {
        artifact: { intakeResultId: "intake-all", createdAt, treatyDetails: {
          umr: "GENERIC-UMR", inceptionDate: "2027-01-01", quoteDeadline: "2026-12-01",
        }, fieldExtractions: { umr: { sourceFile: "slip.pdf", location: "Page 1", excerpt: "UMR GENERIC-UMR" } },
        layers: [{ name: "Primary layer" }], tiv: 100_000_000 },
        sources: {},
        paths: ["/treatyDetails/umr", "/treatyDetails/inceptionDate", "/treatyDetails/quoteDeadline", "/layers/0", "/tiv"],
      },
      {
        artifact: { id: "exposure-all", docType: "ExposureReconstructionResult", createdAt, engineVersion: "1",
          summary: { currentTiv: 100_000_000, priorBoundTiv: 80_000_000, deltaPct: .25, currency: "EUR" },
          findings: [
            { rule: "R2", title: "Regional exposure", baseline: 80_000_000, current: 100_000_000, deltaPct: .25, currency: "EUR" },
            { rule: "R4", title: "Modelled loss 1-in-100", metric: "OEP100", baseline: 20_000_000, current: 25_000_000, currency: "EUR" },
          ] },
        sources: {},
        paths: ["/summary/currentTiv", "/summary/priorBoundTiv", "/summary/deltaPct",
          "/findings/0/baseline", "/findings/0/current", "/findings/0/deltaPct", "/findings/1/current"],
      },
      {
        artifact: { id: "pricing-all", resultId: "pricing-all", docType: "TechnicalPricingResult", createdAt,
          engineVersion: "1", assumptionsVersion: "approved-assumptions", layers: [{
            layer: "Primary layer", limit: 195_000_000, proposedRateOnLine: .3, technicalRateOnLine: .3175,
            technicalPremium: 61_912_500, expectedLoss: 40_000_000, riskLoad: 5_000_000, credibilityZ: .5,
            experience: { burningCost: 30_000_000 }, exposure: { elBlendedAdjusted: 50_000_000 },
          }], underwriterDecision: { layers: [{ layer: "Primary layer", quotedRol: .3175, quotedPremium: 61_912_500,
            adequacy: 1, decidedBy: "reviewer@example.test", decidedAt: createdAt, reason: "Reviewed the engine basis." }] } },
        sources: { terms: { id: "terms-all", currency: "EUR",
          sourceRef: { fileName: "slip.pdf", location: "Page 2", excerpt: "Primary layer broker rate: 30%." } } },
        paths: ["/layers/0/technicalRateOnLine", "/layers/0/expectedLoss", "/layers/0/proposedRateOnLine",
          "/underwriterDecision/layers/0/quotedRol", "/underwriterDecision/layers/0/quotedPremium", "/underwriterDecision/layers/0/adequacy"],
      },
      {
        artifact: { id: "draft-all", docType: "TermsDraft", createdAt,
          clauses: [{ clauseId: "CL-001", version: "2", title: "Approved condition", source: "mandatory_added" }] },
        sources: { clauseLibrary: { id: "library-all", docType: "ClauseLibrary", approvalRef: "approval-all",
          clauses: [{ clauseId: "CL-001", version: "2", approvedBy: "Legal reviewer" }] } },
        paths: ["/clauses/0"],
      },
    ];
    const api = createReviewApi({ getStore: async () => store, loadContext: async () => ({ treatyId: "treaty" }), authorize: () => actor });
    async function get(query: string) {
      let status = 0;
      let data;
      const url = `/api/treaties/treaty/provenance${query}`;
      await api({ method: "GET", url }, { writeHead(code: number) { status = code; }, end(body: string) { data = JSON.parse(body); } },
        new URL(url, "http://localhost").pathname);
      expect(status).toBe(200);
      return data;
    }
    for (const stage of stages) {
      const values = await captureReviewArtifact(store, { artifact: stage.artifact, sources: stage.sources,
        treatyId: "treaty", runId: "SUB-all" });
      for (const path of stage.paths) {
        const value = values.find(item => item.path === path);
        expect(value, path).toBeDefined();
        const returned = await get(`?${new URLSearchParams({ artifactId: value!.artifactId, path })}`);
        expect(returned).toEqual(value);
        for (const valueId of returned.source.inputs ?? []) {
          expect((await get(`/${valueId}`)).valueId).toBe(valueId);
        }
      }
    }
    const deadline = await get(`?${new URLSearchParams({ artifactId: "intake-all", path: "/treatyDetails/quoteDeadline" })}`);
    expect(deadline).toMatchObject({ sourceStatus: "NOT_CAPTURED", sourceType: null, source: {} });
    const clause = await get(`?${new URLSearchParams({ artifactId: "draft-all", path: "/clauses/0" })}`);
    expect(clause.source).toMatchObject({ recordId: "library-all/CL-001@2", approvedBy: "Legal reviewer", approvalRef: "approval-all" });
  });

  it("does not mistake requestedBy for the senior who actually decided", () => {
    const result = normalizeTrailEvent({ eventId: "senior", timestamp: "2026-11-18T04:30:00Z", type: "FourEyesApproved",
      actor: { type: "user", userId: "senior" }, payload: { requestedBy: { userId: "requester" },
        actor: { userId: "senior", displayName: "Independent reviewer", roles: ["SeniorUnderwriter"] } } });
    expect(result.actor).toMatchObject({ userId: "senior", name: "Independent reviewer", roles: ["SeniorUnderwriter"] });
  });

  it("does not claim configured governance models ran or attribute edited intake values to their old source", () => {
    expect(normalizeTrailEvent({ eventId: "engine", timestamp: "2026-11-18T04:30:00Z", type: "TermsDraftCreated",
      actor: { type: "agent", agent: "terms-drafting" }, llm: { deployment: "configured", promptVersion: "configured-prompt" },
    }).model.kind).toBe("NOT_CAPTURED");
    const values = captureArtifactValues({ artifact: {
      intakeResultId: "edited-intake", treatyDetails: { umr: "NEW-UMR" },
      fieldExtractions: { umr: { state: "edited", originalValue: "OLD-UMR", sourceFile: "old-slip.pdf", confidence: .9 } },
    }, treatyId: "treaty", runId: "SUB-one" });
    expect(values[0]).toMatchObject({ sourceType: "UNDERWRITER_INPUT", sourceStatus: "PARTIAL", source: {},
      human: { before: "OLD-UMR", after: "NEW-UMR", actor: { upn: null, userId: null } } });
  });
});
