import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GovernanceEngine,
  createAuditEvent,
  loadAuditEvents,
  replayGovernance,
} from "./governance-workflow.mjs";

const seed = join(process.cwd(), "model-governance-seed");

async function fixture() {
  const [register, policies, events, expected] = await Promise.all([
    readFile(join(seed, "86_approved_register.json"), "utf8").then(JSON.parse),
    readFile(join(seed, "85_governance_policies.json"), "utf8").then(JSON.parse),
    loadAuditEvents(join(seed, "87_event_stream.jsonl")),
    readFile(join(seed, "99_expected_governance_result.json"), "utf8").then(JSON.parse),
  ]);
  return { register, policies, events, expected };
}

describe("model governance workflow", () => {
  it("governs BI adjustments as attributed human underwriting decisions with a mandatory rationale", async () => {
    const { register, policies } = await fixture();
    const approved = createAuditEvent({
      treatyId: "TR-2027-RMV-001", correlationId: "bi-approval-test",
      timestamp: "2026-11-09T19:00:00Z", type: "PricingBiAdjustmentApproved",
      actor: { type: "user", userId: "uw.anna.keller" },
      payload: { reason: "Additional BI treatment supported by evidence.", requiredRole: "Underwriter" },
    });
    expect(new GovernanceEngine(register, policies).process(approved)).toEqual([]);
    for (const invalid of [
      { ...approved, actor: { type: "user", userId: "unknown" } },
      { ...approved, actor: { type: "user", userId: "mrm.lukas.huber" } },
      { ...approved, payload: { ...approved.payload, reason: "" } },
    ]) {
      expect(new GovernanceEngine(register, policies).process(invalid)).toEqual(
        expect.arrayContaining([expect.objectContaining({ policyId: "GOV-007", severity: "RED" })]),
      );
    }
  });
  it("matches the golden replay exactly", async () => {
    const { register, policies, events, expected } = await fixture();
    const engine = await replayGovernance(events, register, policies);
    expect(engine.findings).toEqual(expected.findings);
    expect(engine.statusTimeline).toEqual(expected.statusTimeline);
    expect(engine.releaseGate).toEqual(expected.releaseGate);
    expect(engine.record()).toEqual(expected.governanceRecord);
  });

  it("is idempotent by event ID", async () => {
    const { register, policies, events } = await fixture();
    const engine = new GovernanceEngine(register, policies);
    for (const event of [...events, ...events]) engine.process(event);
    expect(engine.record().eventsProcessed).toBe(events.length);
    expect(engine.findings).toHaveLength(5);
  });

  it("detects hash, LLM numeric, and future-effective assumption mutations", async () => {
    const { register, policies, events } = await fixture();
    const hashEngine = new GovernanceEngine(register, policies);
    hashEngine.process(events[2]);
    const request = structuredClone(events[3]);
    request.inputs[0].hash = "sha256:tampered";
    expect(hashEngine.process(request)).toEqual(
      expect.arrayContaining([expect.objectContaining({ policyId: "GOV-008", severity: "RED" })]),
    );

    const numericEngine = new GovernanceEngine(register, policies);
    const pricing = structuredClone(events.find((event) => event.type === "PricingCompleted"));
    pricing.payload.llmNumericOutput = true;
    expect(numericEngine.process(pricing)).toEqual(
      expect.arrayContaining([expect.objectContaining({ policyId: "GOV-006", severity: "RED" })]),
    );

    const future = structuredClone(register);
    future.rulesetsAndAssumptions.find(
      (item) => item.kind === "PricingAssumptions",
    ).effectiveFrom = "2027-01-01";
    const versionEngine = new GovernanceEngine(future, policies);
    expect(versionEngine.process(pricing)).toEqual(
      expect.arrayContaining([expect.objectContaining({ policyId: "GOV-004", severity: "RED" })]),
    );
  });
});
