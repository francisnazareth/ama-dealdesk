// Generated from schemas/v1.3.0/model-governance-request.schema.json. Do not edit.
export interface ModelGovernanceRequest {
  id: string;
  docType: "ModelGovernanceRequest";
  partitionKey: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0";
  treatyId: string;
  correlationId: string;
  createdAt: string;
  status: string;
  results: Array<{
  agent: string;
  resultId: string;
  version: string;
  hash: string;
  documentId: null | string;
  documentHash: null | string;
}>;
}
