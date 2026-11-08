// Generated from schemas/v1.1.0/test-expectations.schema.json. Do not edit.
export interface TestExpectations {
  id: string;
  docType: "TestExpectations";
  partitionKey: string;
  treatyId: string;
  findings: Array<{
  rule: string;
  level?: string;
  brokerStated?: number;
  bound?: number;
  deltaPct?: number;
  escalate: boolean;
  regionCode?: string;
  current?: number | number | number | number | number | number | number | number | number | number | number | number | number | number | number | string | string;
  priorBound?: number;
  deltaPctVsBrokerStated?: number;
  lineOfBusiness?: string;
  vendor?: string;
  tivModelled?: number;
  scheduleTiv?: number;
  metric?: string;
  prior?: number | number | string | string;
  tivDeltaPct?: number;
  note?: string;
  layer?: string;
  priorLimit?: number;
  currentLimit?: number;
  programmeTopPrior?: number;
  programmeTopCurrent?: number;
  event?: string;
  priorIndexedRestated?: number;
  currentIndexed?: number;
  accidentYear?: number;
  action?: string;
  priorIncurredLatest?: number;
  restated?: number;
}>;
}
