// Generated from schemas/v1.9.0/reconstruction-audit-event.schema.json. Do not edit.
export interface ReconstructionAuditEvent {
  eventId: string;
  eventType: "er_request_received" | "prior_resolved" | "rule_evaluated" | "action_taken" | "escalation_created" | "escalation_resolved" | "result_saved" | "pricing_handoff_published" | "FindingStatusChanged" | "ExposureBasisConfirmed";
  occurredAt: string;
  treatyId: string;
  requestId: string;
  findingId?: string | null;
  agent: {
  name: string;
  version: string;
};
  details?: Record<string, unknown>;
}
