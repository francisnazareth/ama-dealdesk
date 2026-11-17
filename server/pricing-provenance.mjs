import { createHash } from "node:crypto";
import { validateContract } from "./contract-validator.mjs";
import { createAuditEvent, hashCanonicalJson } from "./governance-workflow.mjs";
import { recordProgrammeParticipation } from "./pricing-workflow.mjs";

export class PricingProvenanceError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 409;
  }
}

export async function reconcilePricingProvenance({ worker, publish, readResult }, treatyId) {
  const engine = await worker.load(treatyId);
  const findings = worker.state(treatyId).openFindings.filter(finding =>
    finding.policyId === "GOV-008" && /^pricing-result-[A-Za-z0-9._-]+-decision-v[1-9]\d*$/.test(finding.key ?? ""));
  for (const finding of findings) {
    const consumer = engine.events.find(event => event.eventId === finding.eventId);
    if (consumer?.type !== "LayerDecisionRecorded") continue;
    const result = await readResult(finding.key);
    if (!result || result.resultId !== finding.key || result.treatyId !== treatyId ||
        !result.programmeParticipation || !result.supersedesResultId) {
      throw new PricingProvenanceError("The historical pricing participation version could not be verified; the governance hold remains.");
    }
    validateContract("technical-pricing-result", result);
    const hash = hashCanonicalJson(result);
    const consumed = consumer.inputs?.filter(input => input.ref === finding.key) ?? [];
    if (consumed.length !== 1 || consumed[0].hash !== hash ||
        (engine.outputs[finding.key] !== undefined && engine.outputs[finding.key] !== hash)) {
      throw new PricingProvenanceError("The saved pricing version conflicts with the consumed or producing hash; the governance hold remains.");
    }
    const producers = engine.events.filter(event =>
      event.eventId === `participation-${result.resultId}` && event.type === "ProgrammeParticipationRecorded");
    const producer = producers.length === 1 ? producers[0] : null;
    const participation = result.programmeParticipation;
    if (!producer || producer.treatyId !== treatyId || producer.correlationId !== result.correlationId ||
        producer.actor?.type !== "user" || producer.actor.userId !== participation.decidedBy.userId ||
        hashCanonicalJson(producer.payload?.participation) !== hashCanonicalJson(participation) ||
        hashCanonicalJson(producer.payload?.authenticatedActor) !== hashCanonicalJson(participation.decidedBy) ||
        !participation.decidedBy.roles.includes("Underwriter") || producer.outputs?.length) {
      throw new PricingProvenanceError("The original human participation audit does not prove a missing producer link; the governance hold remains.");
    }
    const source = await readResult(result.supersedesResultId);
    if (!source || source.resultId !== result.supersedesResultId || source.treatyId !== treatyId ||
        engine.outputs[source.resultId] !== hashCanonicalJson(source)) {
      throw new PricingProvenanceError("The prior pricing version and its producing hash could not be verified; the governance hold remains.");
    }
    validateContract("technical-pricing-result", source);
    const expected = recordProgrammeParticipation({
      result: source,
      input: { ourLinePct: participation.ourLinePct, placementRole: participation.placementRole },
      actor: participation.decidedBy,
      occurredAt: participation.decidedAt,
    });
    const recorded = result.auditEvents.at(-1);
    if (expected.unchanged || typeof recorded?.eventId !== "string") {
      throw new PricingProvenanceError("The stored version is not a verifiable participation-only change; the governance hold remains.");
    }
    expected.updated.auditEvents.at(-1).eventId = recorded.eventId;
    if (hashCanonicalJson(expected.updated) !== hash) {
      throw new PricingProvenanceError("The stored version contains changes beyond the recorded participation; the governance hold remains.");
    }
    await publish(createAuditEvent({
      eventId: `pricing-participation-reconciled-${createHash("sha256").update(finding.findingId).digest("hex")}`,
      treatyId, correlationId: consumer.correlationId,
      type: "PricingParticipationProvenanceReconciled",
      actor: { type: "system", name: "pricing-provenance-verifier" },
      payload: {
        remediates: finding.findingId,
        sourceEventId: producer.eventId,
        sourceEventHash: hashCanonicalJson(producer),
        sourceResultId: source.resultId,
        resultId: result.resultId,
        reason: "Verified immutable prior and consumed pricing versions, the original human audit and the participation-only change. Missing output linkage repaired; original records retained.",
      },
      inputs: [{ ref: source.resultId, hash: hashCanonicalJson(source) }],
      outputs: [{ ref: result.resultId, hash }],
    }));
  }
}
