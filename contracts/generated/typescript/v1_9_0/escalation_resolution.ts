// Generated from schemas/v1.9.0/escalation-resolution.schema.json. Do not edit.
export interface EscalationResolution {
  resolutionId: string;
  resultId: string;
  findingId: string;
  action: "ACCEPTED" | "QUERY_BROKER" | "OVERRIDDEN" | "OPEN" | "NOTED" | "LOAD_IN_PRICING" | "ASK_BROKER" | "SUBJECTIVITY";
  comment: string;
  resolvedBy: string;
  resolvedAt: string;
  oldStatus?: "OPEN" | "NOTED" | "LOAD_IN_PRICING" | "ASK_BROKER" | "SUBJECTIVITY";
  actor?: {
  userId: string;
  email: string;
  displayName?: string;
};
}
