// Generated from schemas/v1.0.0/agent-message-envelope.schema.json. Do not edit.
import type { ArtifactReference } from "./common.js";

export interface AgentMessageEnvelope {
  schemaName: "agent-message-envelope";
  schemaVersion: "1.0.0";
  messageId: string;
  messageType: "treaty.orchestration.started" | "exposure.reconstruction.requested" | "technical.pricing.requested" | "terms.drafting.requested";
  correlationId: string;
  causationId: string;
  idempotencyKey: string;
  sentAt: string;
  sender: {
  agentName: string;
  agentVersion: string;
};
  payload: {
  submissionId: string;
  treatyId: string;
  nextAgent: "exposure-reconstruction" | "technical-pricing" | "terms-drafting";
  request: ArtifactReference;
};
}
