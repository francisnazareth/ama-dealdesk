// Generated from schemas/v1.6.0/cat-model-results.schema.json. Do not edit.
import type { Confidence, Currency } from "./common.js";

export interface SourceRef {
  fileName: string;
  sha256?: string;
  sheet?: string;
  cellRange?: string;
}

export interface ModelRun {
  vendor: string;
  version: string;
  runId: string;
  perilsModelled: Array<string>;
  tivModelled: number;
  locationsModelled: number;
  sourceRefs: Array<SourceRef>;
  confidence: Confidence;
  product: string;
  floodModuleVersion?: string;
  runDate: string;
  exposureSnapshot: string;
  demandSurge: boolean;
  secondaryUncertainty: boolean;
  floodTreatment?: string;
  locationsDropped?: number;
  businessInterruptionModelled?: boolean;
  biTivExcluded?: number;
  stochasticCatalogueYears?: number;
  tivDropped?: number;
  droppedNote?: string;
}

export interface CurvePoint {
  returnPeriod: number;
  modelA: number;
  modelB: number;
  blended: number;
}

export interface PerilLoss {
  peril: string;
  modelA: number;
  modelB: number;
  blended: number;
  vendorBBasis: string;
}

export interface LayerLossCost {
  layer: string;
  limit: number;
  attachment: number;
  modelA: number;
  modelB: number;
  blended: number;
  lossOnLine: number;
  probAttachVendorA?: number;
  probAttachVendorB?: number;
  probExhaustVendorA?: number;
  probExhaustVendorB?: number;
}

export interface CatModelResults {
  schemaName: "cat-model-results";
  schemaVersion: "1.6.0";
  submissionId: string;
  sourceRefs: Array<SourceRef>;
  currency: Currency;
  runs: Array<ModelRun>;
  oep: Array<CurvePoint>;
  aep: Array<CurvePoint>;
  aalByPeril: Array<PerilLoss>;
  layerLossCost: Array<LayerLossCost>;
  confidence: Confidence;
  lossPerspective: string;
  blendWeightVendorA: number;
}
