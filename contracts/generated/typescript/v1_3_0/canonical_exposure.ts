// Generated from schemas/v1.3.0/canonical-exposure.schema.json. Do not edit.
export interface CanonicalExposureDataset {
  id: string;
  docType: "CanonicalExposureDataset";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0";
  datasetId: string;
  source: string;
  granularity: string;
  currency: string;
  unitMultiplier: number;
  asAtDate: string;
  inforceBasis: string;
  sourceFiles: Array<{
  fileName: string;
  sha256: string;
  documentType: string;
}>;
  records: Array<{
  recordId: string;
  country: string;
  region: string;
  regionCode: string;
  lineOfBusiness: string;
  geocodeQuality: string;
  policyCount: number;
  locationCount: number;
  tivTotal: number;
  floodZoneShareHigh: number | number | number | number | number | number | number | number | number | null | number | number | number | number | number | number | number | number | number | number | number | number | number | number | number | number | number | number | number | number;
  dataStatus: string;
  confidence: number;
  priorPeriodTivTotal?: number;
  priorPeriodSource?: string;
  notes?: string;
}>;
  totals: {
  tivTotal: number;
  byRegion: Array<{
  regionCode: string;
  tivTotal: number;
}>;
  byLineOfBusiness: Array<{
  lineOfBusiness: string;
  tivTotal: number;
}>;
  reconciledToSourceTotal: boolean;
  reconciliationDelta: number;
  priorTivTotalBrokerStated?: number;
};
  gnpi: {
  period: number;
  total: number;
  byLineOfBusiness: Array<{
  lineOfBusiness: string;
  gnpi: number;
}>;
};
  dataQuality: {
  completenessScore: number;
  geocodingScore: number;
  issues: Array<unknown | {
  id: string;
  severity: string;
  category: string;
  message: string;
  documentRefs: Array<string>;
}>;
};
  submissionId?: string;
}
