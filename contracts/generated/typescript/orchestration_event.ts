// Generated from schemas/v1.0.0/orchestration-event.schema.json. Do not edit.
import type { ArtifactReference, Issue } from "./common.js";

export interface EventActor {
  type: "agent" | "service" | "human";
  id: string;
}

export interface EventPayload {
  artifact?: ArtifactReference;
  issues?: Array<Issue>;
  message?: string;
}

export interface OrchestrationEvent {
  schemaName: "orchestration-event";
  schemaVersion: "1.0.0";
  eventId: string;
  eventType: "intake.completed" | "intake.blocked" | "reconstruction.requested" | "reconstruction.completed" | "human.review_required";
  submissionId: string;
  correlationId: string;
  causationId: string;
  idempotencyKey: string;
  occurredAt: string;
  actor: EventActor;
  payload: EventPayload;
}
