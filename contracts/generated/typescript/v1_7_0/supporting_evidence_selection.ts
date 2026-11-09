// Generated from schemas/v1.7.0/supporting-evidence-selection.schema.json. Do not edit.
export interface SupportingEvidenceSelection {
  id: string;
  docType: "SupportingEvidenceSelection";
  partitionKey: string;
  schemaVersion: "1.0.0";
  scenarioId: "property-rmv" | "agri-agravis";
  treatyLineageId: string;
  treatyId: string;
  umr: string;
  underwritingYear: number;
  evidenceId: string;
  supersedesSelectionId: string | null;
  selectedAt: string;
  selectedBy: string;
  reason: string;
  usage: "demonstration";
}
