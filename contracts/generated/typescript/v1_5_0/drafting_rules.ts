// Generated from schemas/v1.5.0/drafting-rules.schema.json. Do not edit.
export interface DraftingRulesStandardVariants {
  terrorism: string;
}

export interface DraftingRulesEscalateWhenItem {
  rule: string;
  when: string;
}

export interface DraftingRulesNotifyOnlyItem {
  rule: string;
  when: string;
}

export interface DraftingRulesSubjectivityRulesItem {
  whenOpenIssue?: string;
  text: string;
  whenImputedYear?: boolean;
}

export interface DraftingRulesPremium {
  minimumAndDepositPct: number;
  adjustableOn: string;
  roundRatesTo: number;
}

export interface DraftingRules {
  id: string;
  docType: "DraftingRules";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  version: string;
  clauseLibraryRef: string;
  mandatoryClauses: Array<string>;
  standardVariants: DraftingRulesStandardVariants;
  autoActions: Array<string>;
  escalateWhen: Array<DraftingRulesEscalateWhenItem>;
  notifyOnly: Array<DraftingRulesNotifyOnlyItem>;
  subjectivityRules: Array<DraftingRulesSubjectivityRulesItem>;
  premium: DraftingRulesPremium;
  neverDo: Array<string>;
  changeLog?: Array<string>;
}
