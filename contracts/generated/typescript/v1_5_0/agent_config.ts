// Generated from schemas/v1.5.0/agent-config.schema.json. Do not edit.
export interface ExposureReconstructionAgentConfigThresholds {
  exposureDeltaPct: number;
  cellMaterialityMinTiv: number;
  brokerVsBoundTolerancePct: number;
  modelVsScheduleTivTolerancePct: number;
  modelledLossDeltaPct: number;
  lossDevelopmentDeltaPct: number;
  layerStructureChange: string;
  keyAccountDeltaPct?: number;
  keyAccountShareOfTivMax?: number;
}

export interface ExposureReconstructionAgentConfigBaseline {
  primary: string;
  secondary: string;
  rule: string;
}

export interface ExposureReconstructionAgentConfigIndexing {
  lossIndexFactor2026to2027: number;
}

export interface ExposureReconstructionAgentConfig {
  id: string;
  docType: "AgentConfig";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  agentName: "exposure-reconstruction";
  autonomyLevel: "L3";
  thresholds: ExposureReconstructionAgentConfigThresholds;
  levelsCompared: Array<string>;
  baseline: ExposureReconstructionAgentConfigBaseline;
  indexing: ExposureReconstructionAgentConfigIndexing;
  allowedActions: Array<string>;
  mustEscalate: Array<string>;
  neverDo: Array<string>;
  changeLog?: Array<string>;
}

export interface TechnicalPricingAgentConfigEngineTolerance {
  money: number;
  ratio: number;
}

export interface TechnicalPricingAgentConfigEngine {
  name: string;
  version: string;
  deterministic: boolean;
  tolerance: TechnicalPricingAgentConfigEngineTolerance;
  changeLog?: Array<string>;
}

export interface TechnicalPricingAgentConfigLlm {
  use: string;
  deployment: string;
  promptVersion: string;
  rules: Array<string>;
}

export interface TechnicalPricingAgentConfig {
  id: string;
  docType: "AgentConfig";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  agentName: "technical-pricing";
  autonomyLevel: "L2";
  neverDo: Array<string>;
  autonomyMeaning: string;
  engine: TechnicalPricingAgentConfigEngine;
  llm: TechnicalPricingAgentConfigLlm;
  preconditions: Array<string>;
  mustFlag: Array<string>;
}

export interface TermsDraftingAgentConfigLlm {
  use: string;
  deployment: string;
  promptVersion: string;
  rules: Array<string>;
}

export interface TermsDraftingAgentConfigDocument {
  format: string;
  trackedChanges: boolean;
  comments: boolean;
  commentAuthor: string;
  watermark: string;
  appendix: string;
}

export interface TermsDraftingAgentConfig {
  id: string;
  docType: "AgentConfig";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  agentName: "terms-drafting";
  autonomyLevel: "L3";
  autonomyMeaning: string;
  llm: TermsDraftingAgentConfigLlm;
  preconditions: Array<string>;
  document: TermsDraftingAgentConfigDocument;
  releaseGate: string;
}

export interface ModelGovernanceAgentConfigMode {
  stream: string;
  scheduled: string;
}

export interface ModelGovernanceAgentConfigLlm {
  use: "governance_record_summary_only";
  deployment: string;
  rules: Array<string>;
}

export interface ModelGovernanceAgentConfigPortfolioMonitoringItemVariant1 {
  metric: "underwriter_override_rate" | "agreed_below_technical_rate" | "low_confidence_rate";
  alertAbove: number;
}

export interface ModelGovernanceAgentConfigPortfolioMonitoringItemVariant2 {
  metric: "ict_incidents_per_week";
  alertAbove: number;
}

export interface ModelGovernanceAgentConfig {
  id: string;
  docType: "AgentConfig";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  agentName: "model-governance";
  autonomyLevel: "L4";
  autonomyMeaning: string;
  mode: ModelGovernanceAgentConfigMode;
  llm: ModelGovernanceAgentConfigLlm;
  portfolioMonitoring: Array<ModelGovernanceAgentConfigPortfolioMonitoringItemVariant1 | ModelGovernanceAgentConfigPortfolioMonitoringItemVariant2>;
  neverDo: Array<string>;
}

export type AgentConfig = ExposureReconstructionAgentConfig | TechnicalPricingAgentConfig | TermsDraftingAgentConfig | ModelGovernanceAgentConfig;
