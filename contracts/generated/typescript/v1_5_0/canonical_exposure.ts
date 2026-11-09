// Generated from schemas/v1.5.0/canonical-exposure.schema.json. Do not edit.
export interface CanonicalExposureDatasetSourceFilesItem {
  fileName: string;
  sha256: string;
  documentType: string;
}

export interface CanonicalExposureDatasetRecordsItem {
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
  lineOfBusinessLabel?: string;
}

export interface CanonicalExposureDatasetTotalsByRegionItem {
  regionCode: string;
  tivTotal: number;
}

export interface CanonicalExposureDatasetTotalsByLineOfBusinessItem {
  lineOfBusiness: string;
  tivTotal: number;
}

export interface CanonicalExposureDatasetTotals {
  tivTotal: number;
  byRegion: Array<CanonicalExposureDatasetTotalsByRegionItem>;
  byLineOfBusiness: Array<CanonicalExposureDatasetTotalsByLineOfBusinessItem>;
  reconciledToSourceTotal: boolean;
  reconciliationDelta: number;
  priorTivTotalBrokerStated?: number;
  biTivIncluded?: number;
}

export interface CanonicalExposureDatasetGnpiByLineOfBusinessItem {
  lineOfBusiness: string;
  gnpi: number;
}

export interface CanonicalExposureDatasetGnpi {
  period: number;
  total: number;
  byLineOfBusiness: Array<CanonicalExposureDatasetGnpiByLineOfBusinessItem>;
}

export interface CanonicalExposureDatasetDataQualityIssuesItemVariant2 {
  id: string;
  severity: "info" | "warning" | "error" | "blocking";
  category: string;
  message: string;
  documentRefs: Array<string>;
}

export interface CanonicalExposureDatasetDataQuality {
  completenessScore: number;
  geocodingScore: number;
  issues: Array<string | CanonicalExposureDatasetDataQualityIssuesItemVariant2>;
}

export interface CanonicalExposureDatasetKeyAccountsItemByRegionItem {
  regionCode: string;
  tivTotal: number;
  locationCount: number;
}

export interface CanonicalExposureDatasetKeyAccountsItemTopSitesItem {
  siteId: string;
  siteType: string;
  regionCode: string;
  pdTiv: number;
  biTiv: number;
  floodZone: string;
  geocodeQuality: "street" | "postcode_centroid";
  note: string | null;
}

export interface CanonicalExposureDatasetKeyAccountsItem {
  accountId: string;
  name: string;
  description: string;
  disclaimer: string;
  tivTotal: number;
  locationCount: number;
  byRegion: Array<CanonicalExposureDatasetKeyAccountsItemByRegionItem>;
  priorPeriodTivTotal?: number;
  priorLocationCount?: number;
  ungeocodedLocations?: number;
  topSites?: Array<CanonicalExposureDatasetKeyAccountsItemTopSitesItem>;
  biTivAllSites?: number;
}

export interface CanonicalExposureDataset {
  id: string;
  docType: "CanonicalExposureDataset";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  datasetId: string;
  source: string;
  granularity: string;
  currency: string;
  unitMultiplier: number;
  asAtDate: string;
  inforceBasis: string;
  sourceFiles: Array<CanonicalExposureDatasetSourceFilesItem>;
  records: Array<CanonicalExposureDatasetRecordsItem>;
  totals: CanonicalExposureDatasetTotals;
  gnpi: CanonicalExposureDatasetGnpi;
  dataQuality: CanonicalExposureDatasetDataQuality;
  submissionId?: string;
  keyAccounts?: Array<CanonicalExposureDatasetKeyAccountsItem>;
}
