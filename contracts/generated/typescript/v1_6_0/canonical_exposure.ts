// Generated from schemas/v1.6.0/canonical-exposure.schema.json. Do not edit.
import type { Confidence, Currency, Issue } from "./common.js";

export interface SourceFile {
  fileId: string;
  fileName: string;
  sha256: string;
  documentType: "exposure_schedule";
}

export interface SourceReference {
  fileId: string;
  sheet?: string;
  rowRange?: string;
  cellRange?: string;
  originalValues?: Record<string, string | number | null>;
}

export interface Region {
  name: string;
  code: string;
}

export interface ExposureRecord {
  recordId: string;
  country: "DE";
  region: Region;
  geocodeQuality: "location" | "postcode" | "city" | "region" | "country" | "unknown";
  lineOfBusiness: string;
  policyCount?: number;
  locationCount?: number;
  tivTotal: number;
  priorPeriodTivTotal: number;
  floodZoneShareHigh?: number;
  sourceRef: SourceReference;
  confidence: Confidence;
  dataStatus: "complete" | "missing_split";
}

export interface RegionTotal {
  region: Region;
  tivTotal: number;
}

export interface LineOfBusinessTotal {
  lineOfBusiness: string;
  tivTotal: number;
}

export interface ExposureTotals {
  tivTotal: number;
  priorTivTotal: number;
  byRegion: Array<RegionTotal>;
  byLineOfBusiness: Array<LineOfBusinessTotal>;
  reconciledToSourceTotal: boolean;
  reconciliationDelta: number;
}

export interface GnpiLine {
  lineOfBusiness: string;
  total: number;
  sourceRef: SourceReference;
}

export interface GnpiSummary {
  period: string;
  total: number;
  byLineOfBusiness: Array<GnpiLine>;
}

export interface DataQuality {
  completenessScore: Confidence;
  geocodingScore: Confidence;
  issues: Array<Issue>;
}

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

export interface CanonicalExposure {
  schemaName: "canonical-exposure";
  schemaVersion: "1.6.0";
  datasetId: string;
  submissionId: string;
  createdAt: string;
  sourceFiles: Array<SourceFile>;
  granularity: "location" | "aggregate_region" | "aggregate_country";
  currency: Currency;
  unitMultiplier: number;
  asAtDate: string;
  inforceBasis: "actual" | "estimated";
  records: Array<ExposureRecord>;
  totals: ExposureTotals;
  gnpi: GnpiSummary;
  dataQuality: DataQuality;
  keyAccounts?: Array<CanonicalExposureDatasetKeyAccountsItem>;
}
