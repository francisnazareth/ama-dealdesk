// Generated from schemas/v1.5.0/bound-treaty-terms.schema.json. Do not edit.
export interface BoundTreatyTermsCedent {
  name: string;
  country: string;
  city: string;
  division?: string;
}

export interface BoundTreatyTermsBroker {
  name: string;
  city: string;
}

export interface BoundTreatyTermsPeriod {
  inception: string;
  expiry: string;
  basis: string;
}

export interface BoundTreatyTermsLayersItem {
  name: string;
  limit: number;
  attachment: number;
  exhaustion: number;
  rateOnLine: number;
  depositPremium100Pct: number;
  reinstatements: string;
}

export interface BoundTreatyTermsGnpi {
  estimateAtBinding: number;
  actualFinal: number;
}

export interface BoundTreatyTermsHoursClauses {
  windstorm: number;
  hail: number;
  tornado: number;
  flood: number;
  earthquake: number;
}

export interface BoundTreatyTermsPricingBasis {
  exposureDatasetId: string;
  catModelResultsId: string;
  lossHistoryId: string;
}

export interface BoundTreatyTerms {
  id: string;
  docType: "BoundTreatyTerms";
  partitionKey: string;
  treatyLineageId: string;
  treatyId: string;
  underwritingYear: number;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.5.0";
  umr: string;
  cedent: BoundTreatyTermsCedent;
  broker: BoundTreatyTermsBroker;
  status: string;
  boundDate: string;
  leadReinsurer: string;
  ourSignedLinePct: number;
  period: BoundTreatyTermsPeriod;
  currency: string;
  layers: Array<BoundTreatyTermsLayersItem>;
  programmeLimit: number;
  programmeAttachment: number;
  programmeTop: number;
  gnpi: BoundTreatyTermsGnpi;
  depositPremiumTotal100Pct: number;
  hoursClauses: BoundTreatyTermsHoursClauses;
  pricingBasis: BoundTreatyTermsPricingBasis;
}
