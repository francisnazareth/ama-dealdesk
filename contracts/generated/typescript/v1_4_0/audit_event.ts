// Generated from schemas/v1.4.0/audit-event.schema.json. Do not edit.
export type references = Array<{
  ref: string;
  hash: string;
}>;

export interface AuditEvent {
  eventId: string;
  seq: number;
  timestamp: string;
  treatyId: string;
  correlationId: string;
  type: string;
  actor: unknown;
  agent: string | null;
  payload: Record<string, unknown>;
  llm?: {
  deployment: string;
  region: string;
  promptVersion: string;
};
  versions?: Record<string, string>;
  catModels?: Array<{
  vendor: string;
  version: string;
}>;
  inputs?: references;
  outputs?: references;
}
