// Generated from schemas/v1.6.0/common.schema.json. Do not edit.
export type Confidence = number;

export type Currency = string;

export interface Money {
  amount: number;
  currency: Currency;
}

export interface ProvenanceReference {
  documentId: string;
  locator: string;
  sourceHash: string;
  extractedText?: string;
  confidence?: Confidence;
}

export interface Fact {
  name: string;
  value: string | number | boolean | null;
  valueKind: "source_fact" | "normalized_fact" | "calculated_value";
  unit?: string;
  confidence?: Confidence;
  provenance: Array<ProvenanceReference>;
}

export interface Issue {
  id: string;
  severity: "info" | "warning" | "critical";
  category: string;
  message: string;
  blocking: boolean;
  fieldPath?: string;
  evidenceRefs?: Array<string>;
}

export interface ArtifactReference {
  artifactId: string;
  schemaName: string;
  schemaVersion: "1.0.0" | "1.6.0" | "1.8.0";
  uri: string;
  sha256: string;
}
