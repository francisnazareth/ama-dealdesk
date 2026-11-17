// Generated from schemas/v1.12.0/delegated-authority-matrix.schema.json. Do not edit.
export interface DelegatedAuthorityMatrix {
  id: string;
  docType: "DelegatedAuthorityMatrix";
  schemaVersion: "1.12.0";
  version: string;
  effectiveFrom: string;
  authorities: Array<{
  role: "Underwriter";
  upn?: string;
  maxLinePerProgrammeEur: number;
  minAdequacyRatio: number;
}>;
  approvers: Array<{
  role: "SeniorUnderwriter";
  displayName: string;
  upn: string;
}>;
  profiles: Array<{
  upn: string;
  profileId: string;
  governanceUserId: string;
}>;
  demoResetAdministratorUpns: Array<string>;
  demoTreatyIds: Array<string>;
  participationDefaults: {
  ourLinePct: number;
  placementRole: "Lead" | "Follow";
};
}
