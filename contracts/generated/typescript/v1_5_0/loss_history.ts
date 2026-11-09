// Generated from schemas/v1.5.0/loss-history.schema.json. Do not edit.
export interface LossHistoryEventsItem {
  accidentYear: number;
  event: string;
  dateOfLoss: string;
  peril: string;
  grossIncurredNominal?: number;
  grossIncurredIndexed: number;
  keyAccountShareIndexed?: Record<string, number>;
}

export interface LossHistoryIncurredTriangleItem {
  accidentYear: number;
  cumulative: Array<number> | Array<number> | Array<number> | Array<number> | null | Array<number> | Array<number> | Array<number> | Array<number> | Array<number> | Array<number>;
  status?: string;
}

export interface LossHistoryPaidTriangleItem {
  accidentYear: number;
  cumulative: Array<number> | Array<number> | Array<number> | Array<number> | null | Array<number> | Array<number> | Array<number> | Array<number> | Array<number> | Array<number>;
  status?: string;
}

export interface LossHistory {
  id: string;
  docType: "LossHistory";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  valuationDate: string;
  indexBasisYear: number;
  currency: string;
  lossBasis: string;
  eventThreshold: number;
  events: Array<LossHistoryEventsItem>;
  yearsWithNoEventAboveThreshold: Array<number>;
  developmentAgesMonths: Array<number>;
  incurredTriangle: Array<LossHistoryIncurredTriangleItem>;
  paidTriangle: Array<LossHistoryPaidTriangleItem>;
  missingAccidentYears?: Array<number>;
}
