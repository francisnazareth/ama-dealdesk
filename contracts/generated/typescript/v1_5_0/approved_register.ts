// Generated from schemas/v1.5.0/approved-register.schema.json. Do not edit.
export interface ApprovedRegisterLlmDeploymentsItem {
  deployment: string;
  model: string;
  region: string;
  approvedRef: string;
  approvedFrom: string;
  uses: Array<string>;
}

export interface ApprovedRegisterKnownUnapprovedDeploymentsItem {
  deployment: string;
  region: string;
  note: string;
}

export interface ApprovedRegisterPromptVersionsItem {
  agent: string;
  promptVersion: string;
  approvedRef: string;
}

export interface ApprovedRegisterAgentVersionsItem {
  agent: string;
  version: string;
  autonomyLevel: "L1" | "L2" | "L3" | "L4";
}

export interface ApprovedRegisterRulesetsAndAssumptionsItem {
  kind: "ExposureRules" | "PricingEngine" | "PricingAssumptions" | "ClauseLibrary" | "DraftingRules";
  version: string;
  approvedRef: string;
  effectiveFrom: string;
}

export interface ApprovedRegisterCatModelsItem {
  vendor: string;
  version: string;
  approvedRef: string;
  approvedFrom: string;
  retiredFrom?: string;
}

export interface ApprovedRegisterUsersItem {
  userId: string;
  name: string;
  roles: Array<"Underwriter" | "SeniorUnderwriter" | "GroupLegal" | "ModelRiskOfficer">;
}

export interface ApprovedRegisterKnownUnapprovedPromptVersionsItem {
  agent: string;
  promptVersion: string;
  note: string;
}

export interface ApprovedRegister {
  id: string;
  docType: "ApprovedRegister";
  partitionKey: "config";
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  version: string;
  owner: string;
  note: string;
  allowedRegions: Array<string>;
  llmDeployments: Array<ApprovedRegisterLlmDeploymentsItem>;
  knownUnapprovedDeployments: Array<ApprovedRegisterKnownUnapprovedDeploymentsItem>;
  promptVersions: Array<ApprovedRegisterPromptVersionsItem>;
  agentVersions: Array<ApprovedRegisterAgentVersionsItem>;
  rulesetsAndAssumptions: Array<ApprovedRegisterRulesetsAndAssumptionsItem>;
  catModels: Array<ApprovedRegisterCatModelsItem>;
  users: Array<ApprovedRegisterUsersItem>;
  knownUnapprovedPromptVersions?: Array<ApprovedRegisterKnownUnapprovedPromptVersionsItem>;
  changeLog?: Array<string>;
}
