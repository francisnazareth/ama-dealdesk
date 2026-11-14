import type { BindDecision, DemoUser, TreatySubmission } from "./domain";

export type WorkflowState =
  | "RECEIVED"
  | "INTAKE_EXCEPTION"
  | "PRICING_REVIEW"
  | "AUTHORITY_REVIEW"
  | "READY_FOR_BIND_DECISION"
  | "BOUND_BY_HUMAN"
  | "DECLINED_BY_HUMAN";

export function routeSubmission(submission: TreatySubmission): WorkflowState {
  if (submission.fields.some((field) => field.value === null) || submission.confidence === null || submission.confidence < 70) {
    return "INTAKE_EXCEPTION";
  }
  if (submission.status === "Authority review") return "AUTHORITY_REVIEW";
  if (submission.status === "Ready for bind") return "READY_FOR_BIND_DECISION";
  return "PRICING_REVIEW";
}

export function recordBindDecision(
  submission: TreatySubmission,
  actor: DemoUser,
  rationale: string,
  coApprover?: string,
): BindDecision {
  if (submission.status !== "Ready for bind") {
    throw new Error("Treaty is not ready for a human bind decision.");
  }
  if (actor.role !== "Treaty Underwriter") {
    throw new Error("Only a treaty underwriter can record the final bind decision.");
  }
  if (!rationale.trim()) {
    throw new Error("An authenticated actor and rationale are required.");
  }
  if (submission.premium === null) {
    throw new Error("Proposed premium is required before a human bind decision.");
  }
  if (submission.premium > 12_000_000 && !coApprover?.trim()) {
    throw new Error("Four-eyes approval is required above delegated authority.");
  }
  return {
    treatyId: submission.id,
    decision: "Bound by human",
    actor: `${actor.name} (${actor.email})`,
    rationale,
    timestamp: new Date().toISOString(),
    coApprover,
  };
}
