// Generated from schemas/v1.3.0/agent-config.schema.json. Do not edit.
export interface AgentConfig {
  id: string;
  docType: "AgentConfig";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0";
  agentName: string;
  autonomyLevel: string;
  autonomyMeaning: string;
  llm: {
  use: string;
  deployment: string;
  promptVersion: string;
  rules: Array<string>;
};
  preconditions: Array<string>;
  document: {
  format: string;
  trackedChanges: boolean;
  comments: boolean;
  commentAuthor: string;
  watermark: string;
  appendix: string;
};
  releaseGate: string;
}
