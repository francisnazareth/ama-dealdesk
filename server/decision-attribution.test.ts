import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { DecisionAttributionError, reconcileDecisionAttribution } from "./decision-attribution.mjs";
import { createAuditEvent, GovernanceEngine, hashCanonicalJson } from "./governance-workflow.mjs";

async function fixture(confirmation = false) {
  const seed = join(process.cwd(), "model-governance-seed");
  const [register, policies] = await Promise.all([
    readFile(join(seed, "86_approved_register.json"), "utf8").then(JSON.parse),
    readFile(join(seed, "85_governance_policies.json"), "utf8").then(JSON.parse),
  ]);
  const identity = { userId: "authenticated-entra-object-id", email: "reviewer@example.test" };
  const reason = "Reviewed against the current source evidence.";
  const confirmedAt = "2026-11-16T12:00:00Z";
  const result = {
    resultId: "review-2", treatyId: "TR-1", supersedesResultId: "review-1",
    exposureBasis: confirmation ? { actor: identity, confirmedAt } : null,
    auditEvents: [{
      eventType: confirmation ? "ExposureBasisConfirmed" : "FindingStatusChanged",
      findingId: "finding-1", occurredAt: confirmedAt,
      details: { actor: identity, reason, newStatus: "NOTED", priorResultId: "review-1" },
    }],
  };
  const original = createAuditEvent({
    treatyId: result.treatyId, correlationId: "submission:reconstruction", type: "ExposureEscalationResolved",
    actor: { type: "user", userId: identity.userId },
    payload: { reason, findingIds: confirmation ? [] : ["finding-1"],
      underwriterAction: confirmation ? "EXPOSURE_BASIS_CONFIRMED" : "NOTED" },
    outputs: [{ ref: result.resultId, hash: hashCanonicalJson(result) }],
  });
  const engine = new GovernanceEngine(register, policies);
  engine.process(original);
  const publish = vi.fn(async event => engine.process(event));
  const readResult = vi.fn(async () => structuredClone(result));
  const context = {
    worker: { load: async () => engine, state: (treatyId: string) => engine.state(treatyId) },
    publish, readResult, identity, actor: { type: "user", userId: "uw.charlotte.waltson" },
  };
  return { context, engine, result, original };
}

describe("reconstruction decision attribution", () => {
  it.each([false, true])("repairs verified %s confirmation evidence without changing the historical actor or decisions", async confirmation => {
    const { context, engine, original, result } = await fixture(confirmation);
    expect(engine.state("TR-1").status).toBe("RED");
    const before = structuredClone(original);
    await reconcileDecisionAttribution(context, "TR-1");
    expect(engine.state("TR-1").status).toBe("GREEN");
    expect(engine.findings[0]).toMatchObject({ state: "CLEARED" });
    expect(original).toEqual(before);
    expect(context.publish).toHaveBeenCalledWith(expect.objectContaining({
      actor: context.actor,
      payload: expect.objectContaining({
        authenticatedActor: context.identity, sourceEventId: original.eventId,
        sourceEventHash: hashCanonicalJson(original), remediates: engine.findings[0].findingId,
      }),
      outputs: [{ ref: result.resultId, hash: hashCanonicalJson(result) }],
    }));
    await reconcileDecisionAttribution(context, "TR-1");
    expect(context.publish).toHaveBeenCalledTimes(1);
  });

  it("does not attribute another person's decisions or accept an unregistered governance identity", async () => {
    for (const change of [
      { identity: { userId: "another-user", email: "reviewer@example.test" } },
      { identity: null },
      { actor: { type: "user", userId: "unregistered-user" } },
    ]) {
      const { context, engine } = await fixture();
      await reconcileDecisionAttribution({ ...context, ...change }, "TR-1");
      expect(context.publish).not.toHaveBeenCalled();
      expect(engine.state("TR-1").status).toBe("RED");
    }
  });

  it("retains the hold when immutable evidence is missing, changed or belongs to a different email", async () => {
    for (const change of ["missing", "hash", "email"]) {
      const { context, engine, result } = await fixture();
      if (change === "email") context.identity = { ...context.identity, email: "different@example.test" };
      else context.readResult.mockResolvedValue(change === "missing" ? null : { ...result, supersedesResultId: "tampered" });
      await expect(reconcileDecisionAttribution(context, "TR-1")).rejects.toBeInstanceOf(DecisionAttributionError);
      expect(context.publish).not.toHaveBeenCalled();
      expect(engine.state("TR-1").status).toBe("RED");
    }
  });

  it("does not clear unrelated governance violations", async () => {
    const { context, engine } = await fixture();
    engine.process(createAuditEvent({
      treatyId: "TR-1", type: "PricingCompleted", correlationId: "pricing",
      actor: { type: "agent", agent: "technical-pricing", version: "1.0.0", autonomyLevel: "L2" },
      payload: { llmNumericOutput: true },
    }));
    await reconcileDecisionAttribution(context, "TR-1");
    expect(engine.state("TR-1").status).toBe("RED");
    expect(engine.state("TR-1").openFindings).toEqual([
      expect.objectContaining({ policyId: "GOV-006", message: "Pricing numbers produced by an LLM" }),
    ]);
  });
});
