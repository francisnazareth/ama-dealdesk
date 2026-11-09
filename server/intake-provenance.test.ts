import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import {
  GovernanceWorker, InProcessEventBus, createAuditEvent, loadGovernanceSeeds,
} from "./governance-workflow.mjs";
import { createIntakeResult } from "./intake-status.mjs";
import { linkIntakeProvenance, reconcileIntakeProvenance } from "./intake-provenance.mjs";

describe("verified cross-scope intake lineage", () => {
  let directory: string;
  let bus: InProcessEventBus;
  let worker: GovernanceWorker;
  let intake: ReturnType<typeof createIntakeResult>;
  let consumer: ReturnType<typeof createAuditEvent>;
  let register: Record<string, unknown>;
  let policies: Record<string, unknown>;
  const treatyId = "TR-2027-RMV-AGR-001";
  const actor = { type: "system", name: "test" };
  const publish = (event: ReturnType<typeof createAuditEvent>) => bus.publish(event);

  function producer(hash = `sha256:${intake.sha256}`) {
    return createAuditEvent({
      treatyId: intake.submissionId, correlationId: "intake-test",
      type: "IntakeCompleted", actor,
      payload: { intakeResultId: intake.intakeResultId },
      outputs: [{ ref: intake.intakeResultId, hash }],
    });
  }

  function consume() {
    return createAuditEvent({
      treatyId, correlationId: `${intake.submissionId}:exposure-reconstruction:${intake.version}`,
      type: "ExposureReconstructionRequested", actor,
      inputs: [{ ref: intake.intakeResultId, hash: `sha256:${intake.sha256}` }],
    });
  }

  async function repair(document = intake) {
    return reconcileIntakeProvenance({
      worker, publish,
      readIntake: async (submissionId: string, version: number) => {
        expect(submissionId).toBe(intake.submissionId);
        expect(version).toBe(intake.version);
        return document;
      },
    }, treatyId);
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "atlas-intake-lineage-"));
    ({ register, policies } = await loadGovernanceSeeds());
    bus = new InProcessEventBus({ runsDirectory: directory });
    worker = new GovernanceWorker({ bus, register, policies, runsDirectory: directory });
    intake = createIntakeResult({
      submissionId: "SUB-TEST", version: 6,
      state: { treatyDetailsConfirmed: true, overallConfidence: 1 },
    });
    consumer = consume();
  });

  afterEach(async () => {
    worker.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("reproduces the false hold, verifies both original records and appends an audited repair", async () => {
    await publish(producer());
    await publish(consumer);
    expect(worker.state(treatyId).status).toBe("RED");
    const original = structuredClone(worker.engines.get(treatyId).events[0]);
    const finding = worker.state(treatyId).openFindings[0];
    await repair();
    expect(worker.state(treatyId).status).toBe("GREEN");
    expect(worker.state(treatyId).findings[0]).toMatchObject({
      findingId: finding.findingId, state: "CLEARED",
      clearedByEventId: expect.stringContaining("intake-reconciled-"),
    });
    expect(worker.engines.get(treatyId).events[0]).toEqual(original);
    expect(worker.engines.get(treatyId).outputs[intake.intakeResultId]).toBe(`sha256:${intake.sha256}`);
    const eventsBefore = worker.engines.get(treatyId).events.length;
    await repair();
    expect(worker.engines.get(treatyId).events).toHaveLength(eventsBefore);
    const persisted = JSON.parse(await readFile(join(directory, "governance", `${treatyId}.state.json`), "utf8"));
    expect(persisted.snapshot.findings[0].state).toBe("CLEARED");
  });

  it("links verified producer lineage before consuming new handoffs, without creating a hold", async () => {
    await publish(producer());
    await linkIntakeProvenance({ worker, publish }, consumer, intake);
    await publish(consumer);
    expect(worker.state(treatyId).status).toBe("GREEN");
    expect(worker.state(treatyId).findings).toEqual([]);
    expect(worker.engines.get(treatyId).events[0].type).toBe("IntakeProvenanceLinked");
  });

  it("does not clear genuinely altered intake content", async () => {
    await publish(producer());
    await publish(consumer);
    await expect(repair({ ...intake, overallConfidence: 0.1 })).rejects.toThrow("digest");
    expect(worker.state(treatyId).status).toBe("RED");
    expect(worker.engines.get(treatyId).outputs[intake.intakeResultId]).toBeUndefined();
  });

  it("rejects ambiguous consumer references instead of clearing a real mismatch", async () => {
    await publish(producer());
    consumer.inputs.push({ ref: intake.intakeResultId, hash: `sha256:${"f".repeat(64)}` });
    await publish(consumer);
    await expect(repair()).rejects.toThrow("digest");
    expect(worker.state(treatyId).status).toBe("RED");
  });

  it("requires the exact submission and historical version consumed by the handoff", async () => {
    await publish(producer());
    consumer.correlationId = `${intake.submissionId}:exposure-reconstruction:${intake.version + 1}`;
    await expect(linkIntakeProvenance({ worker, publish }, consumer, intake)).rejects.toThrow("version");
    consumer.correlationId = `SUB-DIFFERENT:exposure-reconstruction:${intake.version}`;
    await expect(linkIntakeProvenance({ worker, publish }, consumer, intake)).rejects.toThrow("version");
  });

  it("does not fabricate missing producers or accept a different original producing hash", async () => {
    await publish(consumer);
    await expect(repair()).rejects.toThrow("original producing audit event");
    await publish(producer(`sha256:${"f".repeat(64)}`));
    await expect(repair()).rejects.toThrow("different hash");
    expect(worker.state(treatyId).status).toBe("RED");
  });

  it("fails closed when the immutable version is missing or its original producer is ambiguous", async () => {
    await publish(producer());
    await publish(consumer);
    await expect(reconcileIntakeProvenance({
      worker, publish, readIntake: async () => null,
    }, treatyId)).rejects.toThrow("missing or different");
    await publish(producer());
    await expect(repair()).rejects.toThrow("ambiguous");
    expect(worker.state(treatyId).status).toBe("RED");
  });

  it("refuses to overwrite a conflicting treaty producer and preserves unrelated holds", async () => {
    await publish(producer());
    await publish(consumer);
    await publish(createAuditEvent({
      treatyId, correlationId: "conflict-test", type: "OtherProducer", actor,
      outputs: [{ ref: intake.intakeResultId, hash: `sha256:${"f".repeat(64)}` }],
    }));
    await expect(repair()).rejects.toThrow("conflicting treaty-scoped producer");
    expect(worker.state(treatyId).status).toBe("RED");
    expect(worker.engines.get(treatyId).outputs[intake.intakeResultId]).toBe(`sha256:${"f".repeat(64)}`);
  });

  it("clears only verified missing lineage and leaves every other hold intact", async () => {
    await publish(producer());
    await publish(consumer);
    await publish(createAuditEvent({
      treatyId, correlationId: "unrelated-test", type: "OtherConsumer", actor,
      inputs: [{ ref: "UNVERIFIED-ARTIFACT", hash: `sha256:${"f".repeat(64)}` }],
    }));
    await repair();
    expect(worker.state(treatyId).status).toBe("RED");
    expect(worker.state(treatyId).openFindings).toHaveLength(1);
    expect(worker.state(treatyId).openFindings[0].key).toBe("UNVERIFIED-ARTIFACT");
  });

  it("restores persisted holds and source evidence before checks after restart", async () => {
    await publish(producer());
    await publish(consumer);
    worker.close();
    bus = new InProcessEventBus({ runsDirectory: directory });
    worker = new GovernanceWorker({ bus, register, policies, runsDirectory: directory });
    const loaded = await Promise.all([worker.load(treatyId), worker.load(treatyId)]);
    expect(loaded[0]).toBe(loaded[1]);
    expect(worker.state(treatyId).status).toBe("RED");
    await repair();
    expect(worker.state(treatyId).status).toBe("GREEN");
  });

  it("repairs all verified historical submissions in the same programme without deleting findings", async () => {
    const documents = new Map<string, ReturnType<typeof createIntakeResult>>();
    for (let index = 0; index < 4; index += 1) {
      intake = createIntakeResult({
        submissionId: `SUB-${index}`, version: 6,
        state: { treatyDetailsConfirmed: true, overallConfidence: 1 },
      });
      documents.set(intake.submissionId, intake);
      await publish(producer());
      await publish(consume());
    }
    expect(worker.state(treatyId).openFindings).toHaveLength(4);
    await reconcileIntakeProvenance({
      worker, publish,
      readIntake: async (submissionId: string) => documents.get(submissionId),
    }, treatyId);
    expect(worker.state(treatyId).status).toBe("GREEN");
    expect(worker.state(treatyId).findings).toHaveLength(4);
    expect(worker.state(treatyId).findings.every((finding: { state: string }) => finding.state === "CLEARED")).toBe(true);
  });
});
