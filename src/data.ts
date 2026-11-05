import type {
  AuditEvent,
  ExceptionCase,
  GovernanceCheck,
  PricingScenario,
  TreatySubmission,
} from "./domain";

const provenanceDate = "2026-09-28T08:42:00Z";

export const treaties: TreatySubmission[] = [
  {
    id: "TR-2026-0841",
    insured: "Alpine Mutual",
    broker: "Helvetia Risk Partners",
    territory: "DACH",
    peril: "Property Cat",
    structure: "EUR 100m xs 50m",
    owner: "Maya Chen",
    status: "Pricing review",
    premium: 8_450_000,
    currency: "EUR",
    confidence: 94,
    exceptions: 0,
    renewalDate: "01 Jan 2027",
    updatedAt: "12 min ago",
    fields: [
      { label: "Cedant", value: "Alpine Mutual", confidence: 99, source: { artifact: "Broker Slip v4.pdf", locator: "Page 1, line 8", capturedAt: provenanceDate } },
      { label: "Treaty type", value: "Property Cat XoL", confidence: 98, source: { artifact: "Broker Slip v4.pdf", locator: "Page 2, section 1", capturedAt: provenanceDate } },
      { label: "Limit", value: "EUR 100,000,000", confidence: 97, source: { artifact: "Broker Slip v4.pdf", locator: "Page 3, layer table", capturedAt: provenanceDate } },
      { label: "Attachment", value: "EUR 50,000,000", confidence: 97, source: { artifact: "Broker Slip v4.pdf", locator: "Page 3, layer table", capturedAt: provenanceDate } },
      { label: "Subject premium", value: "EUR 312,400,000", confidence: 93, source: { artifact: "Exposure Schedule.xlsx", locator: "Summary!F18", capturedAt: provenanceDate } },
      { label: "Brokerage", value: "10.0%", confidence: 95, source: { artifact: "Broker Slip v4.pdf", locator: "Page 6, line 14", capturedAt: provenanceDate } },
    ],
  },
  {
    id: "TR-2026-0837",
    insured: "Nordstern Industrie",
    broker: "Locke & Rowe",
    territory: "Germany",
    peril: "Property Cat",
    structure: "EUR 75m xs 25m",
    owner: "Jonas Keller",
    status: "Intake exception",
    premium: 6_120_000,
    currency: "EUR",
    confidence: 61,
    exceptions: 3,
    renewalDate: "01 Jan 2027",
    updatedAt: "28 min ago",
    fields: [
      { label: "Cedant", value: "Nordstern Industrie", confidence: 98, source: { artifact: "Placement Slip.pdf", locator: "Page 1", capturedAt: provenanceDate } },
      { label: "Treaty type", value: "Property Cat XoL", confidence: 91, source: { artifact: "Placement Slip.pdf", locator: "Page 2", capturedAt: provenanceDate } },
      { label: "Limit", value: "EUR 75,000,000", confidence: 94, source: { artifact: "Placement Slip.pdf", locator: "Page 3", capturedAt: provenanceDate } },
      { label: "Attachment", value: null, confidence: 0, source: { artifact: "No source supplied", locator: "Missing", capturedAt: provenanceDate } },
      { label: "Subject premium", value: null, confidence: 0, source: { artifact: "Exposure Schedule.xlsx", locator: "Summary!F18 blank", capturedAt: provenanceDate } },
      { label: "Brokerage", value: "12.5%", confidence: 88, source: { artifact: "Placement Slip.pdf", locator: "Page 6", capturedAt: provenanceDate } },
    ],
  },
  {
    id: "TR-2026-0829",
    insured: "Meridian Coastal",
    broker: "Atwood Specialty",
    territory: "United Kingdom",
    peril: "Windstorm",
    structure: "GBP 80m xs 40m",
    owner: "Amara Okafor",
    status: "Authority review",
    premium: 9_870_000,
    currency: "GBP",
    confidence: 87,
    exceptions: 2,
    renewalDate: "01 Jan 2027",
    updatedAt: "1 hr ago",
    fields: [
      { label: "Cedant", value: "Meridian Coastal", confidence: 99, source: { artifact: "MRC Slip.pdf", locator: "Page 1", capturedAt: provenanceDate } },
      { label: "Treaty type", value: "Windstorm XoL", confidence: 96, source: { artifact: "MRC Slip.pdf", locator: "Page 2", capturedAt: provenanceDate } },
      { label: "Limit", value: "GBP 80,000,000", confidence: 97, source: { artifact: "MRC Slip.pdf", locator: "Page 3", capturedAt: provenanceDate } },
      { label: "Attachment", value: "GBP 40,000,000", confidence: 97, source: { artifact: "MRC Slip.pdf", locator: "Page 3", capturedAt: provenanceDate } },
      { label: "Subject premium", value: "GBP 226,000,000", confidence: 92, source: { artifact: "Exposure 2027.xlsx", locator: "Portfolio!G44", capturedAt: provenanceDate } },
      { label: "Brokerage", value: "10.0%", confidence: 95, source: { artifact: "MRC Slip.pdf", locator: "Page 7", capturedAt: provenanceDate } },
    ],
  },
  {
    id: "TR-2026-0816",
    insured: "Bermuda Arc Re",
    broker: "Mariner Broking",
    territory: "EU / Bermuda",
    peril: "Multi-peril",
    structure: "USD 120m xs 80m",
    owner: "Maya Chen",
    status: "Ready for bind",
    premium: 14_200_000,
    currency: "USD",
    confidence: 96,
    exceptions: 0,
    renewalDate: "01 Jan 2027",
    updatedAt: "2 hrs ago",
    fields: [
      { label: "Cedant", value: "Bermuda Arc Re", confidence: 99, source: { artifact: "Final Slip.pdf", locator: "Page 1", capturedAt: provenanceDate } },
      { label: "Treaty type", value: "Multi-peril XoL", confidence: 98, source: { artifact: "Final Slip.pdf", locator: "Page 2", capturedAt: provenanceDate } },
      { label: "Limit", value: "USD 120,000,000", confidence: 98, source: { artifact: "Final Slip.pdf", locator: "Page 3", capturedAt: provenanceDate } },
      { label: "Attachment", value: "USD 80,000,000", confidence: 98, source: { artifact: "Final Slip.pdf", locator: "Page 3", capturedAt: provenanceDate } },
      { label: "Subject premium", value: "USD 455,000,000", confidence: 94, source: { artifact: "Final Exposure.xlsx", locator: "Summary!H12", capturedAt: provenanceDate } },
      { label: "Brokerage", value: "7.5%", confidence: 97, source: { artifact: "Final Slip.pdf", locator: "Page 8", capturedAt: provenanceDate } },
    ],
  },
];

export const pricingScenarios: PricingScenario[] = [
  { name: "Conservative", expectedLoss: 4.12, capitalLoad: 1.75, expenseLoad: 0.92, technicalPremium: 8.96, rateOnLine: 8.96 },
  { name: "Base case", expectedLoss: 3.64, capitalLoad: 1.52, expenseLoad: 0.85, technicalPremium: 8.45, rateOnLine: 8.45, selected: true },
  { name: "Competitive", expectedLoss: 3.31, capitalLoad: 1.28, expenseLoad: 0.78, technicalPremium: 7.82, rateOnLine: 7.82 },
];

export const exceptions: ExceptionCase[] = [
  { id: "EX-204", treatyId: "TR-2026-0837", title: "Missing attachment point", detail: "The broker slip and schedule do not provide an attachment value.", severity: "critical", owner: "Jonas Keller", due: "Today, 16:00", status: "Open" },
  { id: "EX-203", treatyId: "TR-2026-0837", title: "Subject premium unavailable", detail: "Required pricing input is blank in the submitted schedule.", severity: "warning", owner: "Jonas Keller", due: "Today, 16:00", status: "Open" },
  { id: "EX-199", treatyId: "TR-2026-0829", title: "Exposure changed by 17.8%", detail: "Current total insured value exceeds prior year above the configured 10% threshold.", severity: "warning", owner: "Amara Okafor", due: "Tomorrow", status: "In review" },
  { id: "EX-198", treatyId: "TR-2026-0829", title: "Delegated authority exceeded", detail: "Proposed signed line creates a maximum exposure above the underwriter authority limit.", severity: "critical", owner: "Elena Rossi", due: "Today, 17:30", status: "In review" },
];

export const auditEvents: AuditEvent[] = [
  { id: "AE-901", treatyId: "TR-2026-0841", actor: "Submission Intake Agent", actorType: "Agent", action: "Bundle normalized", detail: "4 artifacts classified; 38 fields passed schema validation.", timestamp: "28 Sep, 08:42", modelVersion: "doc-extract-2.4.1", confidence: 94 },
  { id: "AE-902", treatyId: "TR-2026-0841", actor: "Exposure Reconstruction Agent", actorType: "Agent", action: "Reconciliation completed", detail: "124 exposure records matched; aggregate TIV delta +6.4%.", timestamp: "28 Sep, 08:44", modelVersion: "reconcile-rules-1.8", confidence: 97 },
  { id: "AE-903", treatyId: "TR-2026-0841", actor: "Approved Pricing Engine", actorType: "System", action: "Scenarios calculated", detail: "Three deterministic scenarios produced using pricing adapter 3.2.0.", timestamp: "28 Sep, 08:47", modelVersion: "cat-xol-adapter-3.2.0", confidence: 96 },
  { id: "AE-904", treatyId: "TR-2026-0841", actor: "Maya Chen", actorType: "Human", action: "Base scenario selected", detail: "Selected 8.45% rate-on-line for underwriting review.", timestamp: "28 Sep, 09:02" },
  { id: "AE-905", treatyId: "TR-2026-0841", actor: "Terms Drafting Agent", actorType: "Agent", action: "Draft terms generated", detail: "6 approved clauses selected; 2 variables require confirmation.", timestamp: "28 Sep, 09:04", modelVersion: "terms-assist-1.6.0", confidence: 91 },
];

export const governanceChecks: GovernanceCheck[] = [
  { control: "Approved model versions", status: "Passing", evidence: "12 / 12 invocations approved", lastRun: "2 min ago" },
  { control: "Provenance coverage", status: "Passing", evidence: "99.2% of extracted facts linked", lastRun: "2 min ago" },
  { control: "Human bind enforcement", status: "Passing", evidence: "No automated bind transitions", lastRun: "2 min ago" },
  { control: "Open authority breaches", status: "Attention", evidence: "1 treaty requires four-eyes review", lastRun: "2 min ago" },
  { control: "Clause library integrity", status: "Passing", evidence: "Library v2026.3 checksum verified", lastRun: "2 min ago" },
  { control: "Audit chain integrity", status: "Passing", evidence: "1,284 events verified", lastRun: "2 min ago" },
];
