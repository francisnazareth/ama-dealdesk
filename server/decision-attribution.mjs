import { createHash } from "node:crypto";
import { createAuditEvent, hashCanonicalJson } from "./governance-workflow.mjs";

export class DecisionAttributionError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 409;
  }
}

export async function reconcileDecisionAttribution({ worker, publish, readResult, actor, identity }, treatyId) {
  if (!identity?.userId || !identity.email) return;
  const engine = await worker.load(treatyId);
  if (actor.type !== "user" || !engine.users.has(actor.userId)) return;
  const findings = worker.state(treatyId).openFindings.filter(item =>
    item.policyId === "GOV-007" && item.message === "Decision not made by a named human user");
  for (const finding of findings) {
    const original = engine.events.find(event => event.eventId === finding.eventId);
    if (original?.type !== "ExposureEscalationResolved" ||
        original.actor?.type !== "user" || original.actor.userId !== identity.userId) continue;
    const output = original.outputs?.length === 1 ? original.outputs[0] : null;
    const result = output ? await readResult(output.ref) : null;
    if (!result || result.resultId !== output.ref || result.treatyId !== treatyId || !Array.isArray(result.auditEvents) ||
        hashCanonicalJson(result) !== output.hash) {
      throw new DecisionAttributionError("The original finding-decision evidence could not be verified; the governance hold remains.");
    }
    const sameActor = value => value?.userId === identity.userId &&
      value.email?.toLowerCase() === identity.email.toLowerCase();
    const source = result.auditEvents.filter(event =>
      sameActor(event.details?.actor) && event.details.reason === original.payload.reason);
    const confirmedBasis = original.payload.underwriterAction === "EXPOSURE_BASIS_CONFIRMED";
    const ids = original.payload.findingIds;
    const verified = confirmedBasis
      ? sameActor(result.exposureBasis?.actor) &&
        source.some(event => event.eventType === "ExposureBasisConfirmed" &&
          event.occurredAt === result.exposureBasis.confirmedAt)
      : Array.isArray(ids) && ids.length > 0 && ids.every(id => source.some(event =>
        event.eventType === "FindingStatusChanged" && event.findingId === id &&
        event.details.priorResultId === result.supersedesResultId &&
        event.details.newStatus === original.payload.underwriterAction));
    if (!verified || typeof original.payload.reason !== "string" || original.payload.reason.trim().length < 10) {
      throw new DecisionAttributionError("The saved decisions do not prove this authenticated user's review; the governance hold remains.");
    }
    await publish(createAuditEvent({
      eventId: `decision-attribution-${createHash("sha256").update(finding.findingId).digest("hex")}`,
      treatyId, correlationId: original.correlationId,
      type: original.type, actor,
      payload: {
        ...original.payload,
        remediates: finding.findingId,
        authenticatedActor: identity,
        sourceEventId: original.eventId,
        sourceEventHash: hashCanonicalJson(original),
        attributionCorrection: "Verified the original authenticated reviewer and immutable decision output; linked the configured governance identity. Original records retained.",
      },
      inputs: original.inputs,
      outputs: original.outputs,
    }));
  }
}
