// Generated from schemas/v1.5.0/cat-model-results.schema.json. Do not edit.
export interface CatModelResultsRunsItem {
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
  businessInterruptionModelled?: boolean;
  biTivExcluded?: number;
  stochasticCatalogueYears?: number;
  tivDropped?: number;
  droppedNote?: string;
}

export interface CatModelResultsOepItem {
  returnPeriod: number;
  exceedanceProbability: number;
  vendorA: number;
  vendorB: number;
  blended: number;
}

export interface CatModelResultsAepItem {
  returnPeriod: number;
  exceedanceProbability: number;
  vendorA: number;
  vendorB: number;
  blended: number;
}

export interface CatModelResultsAalByPerilItem {
  peril: string;
  vendorA: number;
  vendorB: number;
  blended: number;
  vendorBBasis: string;
}

export interface CatModelResultsAalTotal {
  vendorA: number;
  vendorB: number;
  blended: number;
}

export interface CatModelResultsLayerLossCostItem {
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
}

export interface CatModelResults {
  id: string;
  docType: "CatModelResults";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  usedForPricing: boolean;
  blendWeightVendorA: number;
  lossPerspective: string;
  currency: string;
  runs: Array<CatModelResultsRunsItem>;
  oep: Array<CatModelResultsOepItem>;
  aep: Array<CatModelResultsAepItem>;
  aalByPeril: Array<CatModelResultsAalByPerilItem>;
  aalTotal: CatModelResultsAalTotal;
  layerLossCost: Array<CatModelResultsLayerLossCostItem>;
}
