// Generated from schemas/v1.1.0/escalation-resolution.schema.json. Do not edit.
export interface EscalationResolution {
  resolutionId: string;
  resultId: string;
  findingId: string;
  action: "ACCEPTED" | "QUERY_BROKER" | "OVERRIDDEN";
  comment: string;
  resolvedBy: string;
  resolvedAt: string;
}
