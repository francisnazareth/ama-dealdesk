// Generated from schemas/v1.1.0/loss-history.schema.json. Do not edit.
export interface LossHistory {
  id: string;
  docType: "LossHistory";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0";
  valuationDate: string;
  indexBasisYear: number;
  currency: string;
  lossBasis: string;
  eventThreshold: number;
  events: Array<{
  accidentYear: number;
  event: string;
  dateOfLoss: string;
  peril: string;
  grossIncurredNominal: number;
  grossIncurredIndexed: number;
}>;
  yearsWithNoEventAboveThreshold: Array<number>;
  developmentAgesMonths: Array<number>;
  incurredTriangle: Array<{
  accidentYear: number;
  cumulative: Array<number> | Array<number> | Array<number> | Array<number> | null | Array<number> | Array<number> | Array<number> | Array<number> | Array<number> | Array<number>;
  status?: string;
}>;
  paidTriangle: Array<{
  accidentYear: number;
  cumulative: Array<number> | Array<number> | Array<number> | Array<number> | null | Array<number> | Array<number> | Array<number> | Array<number> | Array<number> | Array<number>;
  status?: string;
}>;
  missingAccidentYears?: Array<number>;
}
