// Generated from schemas/v1.4.0/drafting-rules.schema.json. Do not edit.
export interface DraftingRules {
  id: string;
  docType: "DraftingRules";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0";
  version: string;
  clauseLibraryRef: string;
  mandatoryClauses: Array<string>;
  standardVariants: {
  terrorism: string;
};
  autoActions: Array<string>;
  escalateWhen: Array<{
  rule: string;
  when: string;
}>;
  notifyOnly: Array<{
  rule: string;
  when: string;
}>;
  subjectivityRules: Array<{
  whenOpenIssue?: string;
  text: string;
  whenImputedYear?: boolean;
}>;
  premium: {
  minimumAndDepositPct: number;
  adjustableOn: string;
  roundRatesTo: number;
};
  neverDo: Array<string>;
}
