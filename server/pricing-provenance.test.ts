import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authorityMatrix } from "./bind-authority.mjs";
import {
  GovernanceWorker, InProcessEventBus, createAuditEvent, hashCanonicalJson, loadAuditEvents, loadGovernanceSeeds,
} from "./governance-workflow.mjs";
import { materializeTechnicalPricingResult, recordProgrammeParticipation } from "./pricing-workflow.mjs";
import { reconcilePricingProvenance } from "./pricing-provenance.mjs";

describe("verified pricing participation provenance", () => {
  let directory: string;
  let worker: GovernanceWorker;
  let bus: InProcessEventBus;
  let source: ReturnType<typeof materializeTechnicalPricingResult>;
  let result: ReturnType<typeof recordProgrammeParticipation>["updated"];
  let producer: ReturnType<typeof createAuditEvent>;
  let consumer: ReturnType<typeof createAuditEvent>;
  const identity = { userId: "actual-pricing-underwriter", upn: authorityMatrix.profiles[0].upn,
    displayName: "Actual Entra Reviewer", roles: ["Underwriter"] };
  const publish = (event: ReturnType<typeof createAuditEvent>) => bus.publish(event);
  const readResult = async (reference: string) => {
    if (reference === result.resultId) return result;
    if (reference === source.resultId) return source;
    return null;
  };
  const repair = (read = readResult) => reconcilePricingProvenance({ worker, publish, readResult: read }, source.treatyId);
  const hold = async () => { await publish(producer); await publish(consumer); };

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "atlas-pricing-lineage-"));
    const { register, policies } = await loadGovernanceSeeds();
    bus = new InProcessEventBus({ runsDirectory: directory });
    worker = new GovernanceWorker({ bus, register, policies, runsDirectory: directory });
    const request = JSON.parse(await readFile(join("technical-pricing-seed", "50_technical_pricing_request.json"), "utf8"));
    request.requestId = request.id = "tpr-pricing-provenance";
    request.submissionId = "SUB-pricing-provenance";
    source = materializeTechnicalPricingResult(request,
      JSON.parse(await readFile(join("technical-pricing-seed", "95_expected_pricing_result.json"), "utf8")));
    result = structuredClone(recordProgrammeParticipation({
      result: source, input: { ourLinePct: .3051, placementRole: "Lead" }, actor: identity,
    }).updated);
    for (const document of [request, source, result]) {
      await writeFile(join(directory, `${document.id}.json`), JSON.stringify(document));
    }
    await publish(createAuditEvent({
      treatyId: source.treatyId, correlationId: source.correlationId,
      type: "PricingCompleted", actor: { type: "system", name: "test" },
      outputs: [{ ref: source.resultId, hash: hashCanonicalJson(source) }],
    }));
    producer = createAuditEvent({
      eventId: `participation-${result.resultId}`, treatyId: result.treatyId, correlationId: result.correlationId,
      type: "ProgrammeParticipationRecorded", actor: { type: "user", userId: identity.userId },
      payload: { participation: result.programmeParticipation, authenticatedActor: identity },
    });
    consumer = createAuditEvent({
      treatyId: result.treatyId, correlationId: result.correlationId,
      type: "LayerDecisionRecorded",
      actor: { type: "user", userId: authorityMatrix.profiles[0].governanceUserId },
      payload: { underwriterAction: "EDIT", reason: "Human reviewed quoted rate." },
      inputs: [{ ref: result.resultId, hash: hashCanonicalJson(result) }],
    });
  });

  afterEach(async () => {
    worker.close();
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  it("repairs only the verified missing output, preserving original records and surviving restart", async () => {
    await hold();
    const finding = worker.state(source.treatyId).openFindings[0];
    expect(finding.policyId).toBe("GOV-008");
    const original = structuredClone(worker.engines.get(source.treatyId).events);
    worker.close();
    const { register, policies } = await loadGovernanceSeeds();
    bus = new InProcessEventBus({ runsDirectory: directory });
    worker = new GovernanceWorker({ bus, register, policies, runsDirectory: directory });
    await repair();
    expect(worker.state(source.treatyId).status).toBe("GREEN");
    const engine = worker.engines.get(source.treatyId);
    expect(engine.outputs[result.resultId]).toBe(hashCanonicalJson(result));
    expect(engine.events.slice(0, original.length)).toEqual(original);
    expect(worker.state(source.treatyId).findings[0]).toMatchObject({
      findingId: finding.findingId, state: "CLEARED",
      clearedByEventId: expect.stringContaining("pricing-participation-reconciled-"),
    });
    const count = engine.events.length;
    await repair();
    expect(engine.events).toHaveLength(count);
    const saved = JSON.parse(await readFile(join(directory, "governance", `${source.treatyId}.state.json`), "utf8"));
    expect(saved.snapshot.findings[0].state).toBe("CLEARED");
  });

  it.each(["changed bytes", "unrelated pricing change", "different reviewer", "conflicting output", "unverified source"] as const)(
    "keeps the hold for %s", async problem => {
      if (problem === "changed bytes") result.layers[0].technicalPremium += 1;
      if (problem === "unrelated pricing change") {
        result.layers[0].technicalPremium += 1;
        consumer.inputs[0].hash = hashCanonicalJson(result);
      }
      if (problem === "different reviewer") producer.payload.authenticatedActor = { ...identity, userId: "someone-else" };
      if (problem === "conflicting output" || problem === "unverified source") {
        await publish(createAuditEvent({
          treatyId: source.treatyId, correlationId: source.correlationId,
          type: "OtherProducer", actor: { type: "system", name: "test" },
          outputs: [{ ref: problem === "conflicting output" ? result.resultId : source.resultId, hash: "sha256:conflict" }],
        }));
      }
      await hold();
      await expect(repair()).rejects.toThrow("hold remains");
      expect(worker.state(source.treatyId).status).toBe("RED");
      expect(worker.engines.get(source.treatyId).events.some(event =>
        event.type === "PricingParticipationProvenanceReconciled")).toBe(false);
    },
  );

  it("requires the original participation audit and both immutable versions", async () => {
    await publish(consumer);
    await expect(repair()).rejects.toThrow("original human participation audit");
    await publish(producer);
    await expect(repair(async () => null)).rejects.toThrow("historical pricing");
    await expect(repair(async reference => reference === result.resultId ? result : null)).rejects.toThrow("prior pricing");
    expect(worker.state(source.treatyId).status).toBe("RED");
  });

  it("does not clear unrelated holds", async () => {
    await hold();
    await publish(createAuditEvent({
      treatyId: source.treatyId, correlationId: source.correlationId,
      type: "OtherConsumer", actor: { type: "system", name: "test" },
      inputs: [{ ref: "UNRELATED-ARTIFACT", hash: "sha256:unverified" }],
    }));
    await repair();
    expect(worker.state(source.treatyId).status).toBe("RED");
    expect(worker.state(source.treatyId).openFindings.map(finding => finding.key)).toEqual(["UNRELATED-ARTIFACT"]);
  });

  async function call(method: string, url: string, body?: unknown) {
    const { handleSubmissionApi } = await import("./submission-api.mjs");
    const request = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      method, url, headers: { "x-ms-client-principal": Buffer.from(JSON.stringify({ claims: [
        { typ: "oid", val: identity.userId }, { typ: "preferred_username", val: identity.upn },
        { typ: "name", val: "Current principal name" }, { typ: "roles", val: "Underwriter.Write" },
      ] })).toString("base64") },
    });
    let status = 0;
    let data;
    const response = { writeHead(code: number) { status = code; }, end(text: string) { data = JSON.parse(text); } };
    expect(await handleSubmissionApi(request, response, new URL(url, "http://localhost").pathname)).toBe(true);
    return { status, data };
  }

  function useSavedApiState() {
    worker.close();
    vi.resetModules();
    vi.stubEnv("DATA_PROVIDER", "json");
    vi.stubEnv("DATA_RUNS_DIR", directory);
    vi.stubEnv("STORAGE_BLOB_ENDPOINT", "");
  }

  it.each(["GET", "POST"])("reconciles an existing persisted HOLD on pricing %s through the API", async method => {
    for (const event of await loadAuditEvents(join("model-governance-seed", "87_event_stream.jsonl"))) {
      await worker.process(event);
    }
    await hold();
    const findingId = worker.state(source.treatyId).openFindings[0].findingId;
    useSavedApiState();
    const layer = result.layers[0];
    const response = method === "GET"
      ? await call("GET", `/api/technical-pricing/${result.resultId}`)
      : await call("POST", `/api/technical-pricing/${result.resultId}/layers/${encodeURIComponent(layer.layer)}/decision`,
        { quotedRol: layer.technicalRateOnLine, decision: "COUNTER_OFFER", reason: "Human reviewed quote." });
    expect(response.status, JSON.stringify(response.data)).toBe(200);
    const saved = JSON.parse(await readFile(join(directory, "governance", `${source.treatyId}.state.json`), "utf8"));
    expect(saved.status).toBe("GREEN");
    expect(saved.findings.find(finding => finding.findingId === findingId).state).toBe("CLEARED");
    if (method === "POST") expect(response.data.underwriterDecision.layers[0].decidedBy).toBe(identity.upn);
    else expect(response.data.resultId).toBe(result.resultId);
  }, 15_000);

  it("retries missing audit delivery without changing the saved line or requiring an extra pricing GET", async () => {
    useSavedApiState();
    const response = await call("PUT", `/api/technical-pricing/${result.resultId}/participation`,
      { ourLinePct: result.programmeParticipation.ourLinePct, placementRole: result.programmeParticipation.placementRole });
    expect(response.status, JSON.stringify(response.data)).toBe(200);
    expect(response.data.resultId).toBe(result.resultId);
    expect(response.data.programmeParticipation.decidedBy).toEqual(identity);
    const layer = result.layers[0];
    const quote = await call("POST",
      `/api/technical-pricing/${result.resultId}/layers/${encodeURIComponent(layer.layer)}/decision`,
      { quotedRol: layer.technicalRateOnLine, decision: "COUNTER_OFFER", reason: "Human reviewed quote." });
    expect(quote.status, JSON.stringify(quote.data)).toBe(200);
    const saved = JSON.parse(await readFile(join(directory, "governance", `${source.treatyId}.state.json`), "utf8"));
    expect(saved.status).toBe("GREEN");
    expect(saved.snapshot.events.filter(event => event.eventId === producer.eventId)).toHaveLength(1);
    expect(saved.snapshot.outputs[result.resultId]).toBe(hashCanonicalJson(result));
  }, 15_000);
});
