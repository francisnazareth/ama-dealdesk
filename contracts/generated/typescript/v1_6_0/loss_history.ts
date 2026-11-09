// Generated from schemas/v1.6.0/loss-history.schema.json. Do not edit.
import type { Confidence, Currency } from "./common.js";

export interface SourceRef {
  fileName: string;
  sha256?: string;
  sheet?: string;
  rowRange?: string;
}

export interface LossEvent {
  eventId: string;
  accidentYear: number;
  name: string;
  dateOfLoss: string;
  peril: string;
  regions: Array<string>;
  grossIncurred: number;
  sourceRef: SourceRef;
  confidence: Confidence;
  grossIncurredNominal: number;
  grossIncurredIndexed: number;
  indexFactor: number;
  keyAccountShareIndexed: number;
}

export interface LossTriangle {
  accidentYears: Array<number>;
  developmentAges: Array<number>;
  values: Array<Array<number | null>>;
  sourceRef: SourceRef;
  confidence: Confidence;
}

export interface LossTriangles {
  incurred: LossTriangle;
  paid: LossTriangle;
}

export interface LossHistory {
  schemaName: "loss-history";
  schemaVersion: "1.6.0";
  submissionId: string;
  sourceRefs: Array<SourceRef>;
  currency: Currency;
  events: Array<LossEvent>;
  triangles: LossTriangles;
  valuationDate: string;
  missingYears: Array<number>;
  confidence: Confidence;
  indexBasisYear: number;
  eventThreshold: number;
  lossBasis: string;
  yearsWithNoEventAboveThreshold: Array<number>;
}
