import { createHash } from "node:crypto";
import { validateContract } from "./contract-validator.mjs";
import { hashCanonicalJson as intakeHash } from "./intake-status.mjs";
import { createAuditEvent, hashCanonicalJson } from "./governance-workflow.mjs";

export class IntakeProvenanceError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 409;
  }
}

export function intakeOrigin(consumer) {
  const match = /^([A-Za-z0-9._-]{1,128}):exposure-reconstruction:([1-9]\d*)$/.exec(
    consumer.correlationId ?? "",
  );
  if (consumer.type !== "ExposureReconstructionRequested" || !match ||
      !Number.isSafeInteger(Number(match[2]))) {
    throw new IntakeProvenanceError("The intake consumer has no verifiable submission/version lineage.");
  }
  return { submissionId: match[1], version: Number(match[2]) };
}

export function verifyIntakeProvenance({ consumer, intake, sourceEvents, existingHash }) {
  const origin = intakeOrigin(consumer);
  validateContract("intake-result", intake);
  const { sha256, ...content } = intake;
  const hash = `sha256:${sha256}`;
  const references = consumer.inputs?.filter((input) => input.ref === intake.intakeResultId) ?? [];
  if (intake.submissionId !== origin.submissionId || intake.version !== origin.version ||
      intakeHash(content) !== sha256 || references.length !== 1 || references[0].hash !== hash) {
    throw new IntakeProvenanceError(`Stored intake ${intake.intakeResultId} does not match the consumed version and digest.`);
  }
  const producers = sourceEvents.filter((event) =>
    event.type === "IntakeCompleted" && event.treatyId === origin.submissionId &&
    event.payload?.intakeResultId === intake.intakeResultId &&
    event.outputs?.some((output) => output.ref === intake.intakeResultId),
  );
  if (producers.length !== 1 ||
      producers[0].outputs.filter((output) => output.ref === intake.intakeResultId).length !== 1 ||
      producers[0].outputs.find((output) => output.ref === intake.intakeResultId).hash !== hash) {
    throw new IntakeProvenanceError(`The original producing audit event for ${intake.intakeResultId} is missing, ambiguous or has a different hash.`);
  }
  if (existingHash !== undefined && existingHash !== hash) {
    throw new IntakeProvenanceError(`A conflicting treaty-scoped producer exists for ${intake.intakeResultId}; the hold must remain.`);
  }
  return { ...origin, ref: intake.intakeResultId, hash, producer: producers[0] };
}

export async function linkIntakeProvenance({ worker, publish }, consumer, intake) {
  const origin = intakeOrigin(consumer);
  const [target, source] = await Promise.all([
    worker.load(consumer.treatyId), worker.load(origin.submissionId),
  ]);
  const proof = verifyIntakeProvenance({
    consumer, intake, sourceEvents: source.events,
    existingHash: target.outputs[intake.intakeResultId],
  });
  if (target.outputs[proof.ref] === proof.hash) return proof;
  await publish(createAuditEvent({
    eventId: `intake-linked-${createHash("sha256").update(`${consumer.treatyId}:${proof.ref}`).digest("hex")}`,
    treatyId: consumer.treatyId, correlationId: consumer.correlationId,
    type: "IntakeProvenanceLinked",
    actor: { type: "system", name: "intake-provenance-verifier" },
    payload: {
      sourceSubmissionId: proof.submissionId, sourceIntakeVersion: proof.version,
      sourceEventId: proof.producer.eventId,
      sourceEventHash: hashCanonicalJson(proof.producer),
      reason: "Verified immutable intake content and original submission-scoped producing event before linking treaty lineage.",
    },
    outputs: [{ ref: proof.ref, hash: proof.hash }],
  }));
  if (target.outputs[proof.ref] !== proof.hash) {
    throw new IntakeProvenanceError("The verified intake producer link was not recorded.");
  }
  return proof;
}

export async function reconcileIntakeProvenance({ worker, publish, readIntake }, treatyId) {
  const engine = await worker.load(treatyId);
  const findings = worker.state(treatyId).openFindings.filter((finding) =>
    finding.policyId === "GOV-008" && finding.key?.startsWith("INTAKE-"),
  );
  for (const finding of findings) {
    const consumer = engine.events.find((event) => event.eventId === finding.eventId);
    if (!consumer || consumer.type !== "ExposureReconstructionRequested") continue;
    const origin = intakeOrigin(consumer);
    const intake = await readIntake(origin.submissionId, origin.version);
    if (!intake || intake.intakeResultId !== finding.key) {
      throw new IntakeProvenanceError(`The immutable intake version for ${finding.key} is missing or different.`);
    }
    const proof = await linkIntakeProvenance({ worker, publish }, consumer, intake);
    await publish(createAuditEvent({
      eventId: `intake-reconciled-${createHash("sha256").update(finding.findingId).digest("hex")}`,
      treatyId, correlationId: consumer.correlationId,
      type: "IntakeProvenanceReconciled",
      actor: { type: "system", name: "intake-provenance-verifier" },
      payload: {
        remediates: finding.findingId, sourceEventId: proof.producer.eventId,
        sourceSubmissionId: proof.submissionId, sourceIntakeVersion: proof.version,
        reason: "Missing cross-scope producer linkage repaired after verifying the original content, version and producing hash. Original finding retained.",
      },
      inputs: [{ ref: proof.ref, hash: proof.hash }],
    }));
  }
}
