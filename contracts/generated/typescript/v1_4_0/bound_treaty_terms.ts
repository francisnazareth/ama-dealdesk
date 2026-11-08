// Generated from schemas/v1.4.0/bound-treaty-terms.schema.json. Do not edit.
export interface BoundTreatyTerms {
  id: string;
  docType: "BoundTreatyTerms";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0";
  umr: string;
  cedent: {
  name: string;
  country: string;
  city: string;
};
  broker: {
  name: string;
  city: string;
};
  status: string;
  boundDate: string;
  leadReinsurer: string;
  ourSignedLinePct: number;
  period: {
  inception: string;
  expiry: string;
  basis: string;
};
  currency: string;
  layers: Array<{
  name: string;
  limit: number;
  attachment: number;
  exhaustion: number;
  rateOnLine: number;
  depositPremium100Pct: number;
  reinstatements: string;
}>;
  programmeLimit: number;
  programmeAttachment: number;
  programmeTop: number;
  gnpi: {
  estimateAtBinding: number;
  actualFinal: number;
};
  depositPremiumTotal100Pct: number;
  hoursClauses: {
  windstorm: number;
  hail: number;
  tornado: number;
  flood: number;
  earthquake: number;
};
  pricingBasis: {
  exposureDatasetId: string;
  catModelResultsId: string;
  lossHistoryId: string;
};
}
