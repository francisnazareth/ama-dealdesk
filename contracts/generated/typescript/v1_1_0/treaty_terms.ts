// Generated from schemas/v1.1.0/treaty-terms.schema.json. Do not edit.
export interface TreatyTerms {
  id: string;
  docType: "TreatyTerms";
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
  proposedRateOnLine: number;
  expiringRateOnLineBrokerStated: number;
  depositPremium100Pct: number;
  reinstatements: string;
}>;
  programmeLimit: number;
  programmeAttachment: number;
  programmeTop: number;
  gnpiEstimate: number;
  depositPremiumTotal100Pct: number;
  hoursClauses: {
  windstorm: number;
  hail: number;
  tornado: number;
  flood: number;
  earthquake: number;
};
  sourceRef: {
  fileName: string;
  section: string;
};
}
