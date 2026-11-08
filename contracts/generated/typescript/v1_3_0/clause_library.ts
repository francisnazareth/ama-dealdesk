// Generated from schemas/v1.3.0/clause-library.schema.json. Do not edit.
export interface ClauseLibrary {
  id: string;
  docType: "ClauseLibrary";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0";
  version: string;
  effectiveFrom: string;
  owner: string;
  approvalRef: string;
  note: string;
  clauses: Array<{
  clauseId: string;
  title: string;
  category: string;
  version: string;
  status: string;
  mandatory: boolean;
  standard: boolean;
  text: string;
  parameters?: {
  windstorm_hours?: {
  standardMax: number;
};
  flood_hours?: {
  standardMax: number;
};
  earthquake_hours?: {
  standardMax: number;
};
  threshold_m?: {
  standard: number;
};
  days?: {
  standard: number;
};
  min_rating?: {
  standard: string;
};
};
  replacedBy?: string;
  notes?: string;
  variantOf?: string;
}>;
}
