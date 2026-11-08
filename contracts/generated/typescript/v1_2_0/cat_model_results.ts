// Generated from schemas/v1.2.0/cat-model-results.schema.json. Do not edit.
export interface CatModelResults {
  id: string;
  docType: "CatModelResults";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0";
  usedForPricing: boolean;
  blendWeightVendorA: number;
  lossPerspective: string;
  currency: string;
  runs: Array<{
  vendor: string;
  product: string;
  version: string;
  floodModuleVersion?: string;
  runId: string;
  runDate: string;
  exposureSnapshot: string;
  tivModelled: number;
  locationsModelled: number;
  perilsModelled: Array<string>;
  demandSurge: boolean;
  secondaryUncertainty: boolean;
  floodTreatment?: string;
  locationsDropped?: number;
}>;
  oep: Array<{
  returnPeriod: number;
  exceedanceProbability: number;
  vendorA: number;
  vendorB: number;
  blended: number;
}>;
  aep: Array<{
  returnPeriod: number;
  exceedanceProbability: number;
  vendorA: number;
  vendorB: number;
  blended: number;
}>;
  aalByPeril: Array<{
  peril: string;
  vendorA: number;
  vendorB: number;
  blended: number;
  vendorBBasis: string;
}>;
  aalTotal: {
  vendorA: number;
  vendorB: number;
  blended: number;
};
  layerLossCost: Array<{
  layer: string;
  limit: number;
  attachment: number;
  expectedLossVendorA: number;
  expectedLossVendorB: number;
  expectedLossBlended: number;
  lossOnLineBlended: number;
  probAttachVendorA: number;
  probAttachVendorB: number;
  probExhaustVendorA: number;
  probExhaustVendorB: number;
}>;
}
