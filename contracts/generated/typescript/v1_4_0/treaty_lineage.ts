// Generated from schemas/v1.4.0/treaty-lineage.schema.json. Do not edit.
export interface TreatyLineage {
  id: string;
  docType: "TreatyLineage";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: null;
  underwritingYear: null;
  schemaVersion: "1.0.0" | "1.1.0";
  cedent: {
  name: string;
  country: string;
  city: string;
};
  programme: string;
  territory: string;
  currency: string;
  treaties: Array<{
  underwritingYear: number;
  treatyId: string;
  umr: string;
  status: string;
  inception: string;
  expiry: string;
  priorTreatyId: null | string;
}>;
  notes: string;
}
