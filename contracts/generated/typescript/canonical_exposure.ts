// Generated from schemas/v1.0.0/canonical-exposure.schema.json. Do not edit.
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
  lineOfBusiness: "residential" | "commercial" | "industrial" | "agricultural" | "unknown";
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
  lineOfBusiness: "residential" | "commercial" | "industrial" | "agricultural" | "unknown";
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
  lineOfBusiness: "residential" | "commercial" | "industrial" | "agricultural" | "unknown";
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

export interface CanonicalExposure {
  schemaName: "canonical-exposure";
  schemaVersion: "1.0.0";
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
}
