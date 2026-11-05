// Generated from schemas/v1.0.0/cat-model-results.schema.json. Do not edit.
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
}

export interface LayerLossCost {
  layer: string;
  limit: number;
  attachment: number;
  modelA: number;
  modelB: number;
  blended: number;
  lossOnLine: number;
}

export interface CatModelResults {
  schemaName: "cat-model-results";
  schemaVersion: "1.0.0";
  submissionId: string;
  sourceRefs: Array<SourceRef>;
  currency: Currency;
  runs: Array<ModelRun>;
  oep: Array<CurvePoint>;
  aep: Array<CurvePoint>;
  aalByPeril: Array<PerilLoss>;
  layerLossCost: Array<LayerLossCost>;
  confidence: Confidence;
}
