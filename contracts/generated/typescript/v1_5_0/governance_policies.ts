// Generated from schemas/v1.5.0/governance-policies.schema.json. Do not edit.
export interface GovernancePoliciesSeverityToStatus {
  RED: "HOLD";
  AMBER: "ATTENTION";
  INFO: "OK";
}

export interface GovernancePoliciesPoliciesItem {
  policyId: string;
  title: string;
  severity: "RED" | "AMBER" | "INFO";
  appliesTo: string;
  regulatoryBasis?: Array<string>;
  threshold?: number;
  escalatedSeverity?: "RED" | "AMBER" | "INFO";
}

export interface GovernancePoliciesHoldRules {
  RED: string;
  AMBER: string;
  INFO: string;
}

export interface GovernancePoliciesStatusRules {
  GREEN: string;
  AMBER: string;
  RED: string;
}

export interface GovernancePolicies {
  id: string;
  docType: "GovernancePolicies";
  partitionKey: "config";
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  version: string;
  severityToStatus: GovernancePoliciesSeverityToStatus;
  policies: Array<GovernancePoliciesPoliciesItem>;
  holdRules: GovernancePoliciesHoldRules;
  statusRules: GovernancePoliciesStatusRules;
}
