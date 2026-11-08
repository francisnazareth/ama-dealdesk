// Generated from schemas/v1.2.0/agent-config.schema.json. Do not edit.
export interface AgentConfig {
  id: string;
  docType: "AgentConfig";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0";
  agentName: string;
  autonomyLevel: string;
  thresholds?: {
  exposureDeltaPct: number;
  cellMaterialityMinTiv: number;
  brokerVsBoundTolerancePct: number;
  modelVsScheduleTivTolerancePct: number;
  modelledLossDeltaPct: number;
  lossDevelopmentDeltaPct: number;
  layerStructureChange: string;
};
  levelsCompared?: Array<string>;
  baseline?: {
  primary: string;
  secondary: string;
  rule: string;
};
  indexing?: {
  lossIndexFactor2026to2027: number;
};
  allowedActions?: Array<string>;
  mustEscalate?: Array<string>;
  neverDo: Array<string>;
  autonomyMeaning?: string;
  engine?: {
  name: string;
  version: string;
  deterministic: boolean;
  tolerance: {
  money: number;
  ratio: number;
};
};
  llm?: {
  use: string;
  deployment: string;
  promptVersion: string;
  rules: Array<string>;
};
  preconditions?: Array<string>;
  mustFlag?: Array<string>;
}
