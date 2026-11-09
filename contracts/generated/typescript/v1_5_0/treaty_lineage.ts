// Generated from schemas/v1.5.0/treaty-lineage.schema.json. Do not edit.
export interface TreatyLineageCedent {
  name: string;
  country: string;
  city: string;
  division?: string;
}

export interface TreatyLineageTreatiesItem {
  underwritingYear: number;
  treatyId: string;
  umr: string;
  status: string;
  inception: string;
  expiry: string;
  priorTreatyId: null | string;
}

export interface TreatyLineage {
  id: string;
  docType: "TreatyLineage";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: null;
  underwritingYear: null;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  cedent: TreatyLineageCedent;
  programme: string;
  territory: string;
  currency: string;
  treaties: Array<TreatyLineageTreatiesItem>;
  notes: string;
}
