// Generated from schemas/v1.6.0/treaty-terms.schema.json. Do not edit.
import type { Confidence, Currency } from "./common.js";

export interface SourceRef {
  fileName: string;
  sha256?: string;
  locator?: string;
}

export interface TreatyLayer {
  name: string;
  limit: number;
  attachment: number;
  rateOnLine: number;
  expiringRateOnLine: number;
  reinstatements: string;
  sourceRefs: Array<SourceRef>;
  confidence: Confidence;
  depositPremium100Pct: number;
}

export interface ContractPeriod {
  start: string;
  end: string;
  basis: "losses_occurring" | "risks_attaching";
  confidence: Confidence;
}

export interface HoursClause {
  perils: Array<string>;
  hours: number;
}

export interface TreatyTerms {
  schemaName: "treaty-terms";
  schemaVersion: "1.6.0";
  submissionId: string;
  sourceRefs: Array<SourceRef>;
  layers: Array<TreatyLayer>;
  period: ContractPeriod;
  perils: Array<string>;
  territory: string;
  hoursClauses: Array<HoursClause>;
  currency: Currency;
  gnpiEstimate: number;
  depositPremium: number;
  clauseRefs: Array<string>;
  confidence: Confidence;
  umr: string;
  broker: {
  name: string;
  city: string;
};
  interest?: string;
  perilsWording: string;
}
