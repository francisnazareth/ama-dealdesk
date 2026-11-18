import { describe, expect, it } from "vitest";
import pricing from "../sample-documents/agravis/agravis-seed-data/95_expected_pricing_result.json";
import terms from "../sample-documents/agravis/agravis-seed-data/97_expected_terms_draft.json";
import { homeExceptions, homeSubmission } from "./home-dashboard.mjs";

const files = ["broker_slip", "exposure_schedule", "loss_triangles", "cat_model_outputs"]
  .map(documentType => ({ documentType, state: "ready" }));
const draft = {
  submissionId: "SUB-AGRAVIS", status: "draft", createdBy: { userId: "usr-underwriter", email: "maya.chen@alpenkreuz.ch" },
  createdAt: "2026-11-08T09:00:00Z", updatedAt: "2026-11-09T09:00:00Z",
  treatyDetailsConfirmed: true, exposureReconstructionRequest: { requestId: "request" },
  treatyDetails: { cedent: "Rheinland Mutual", programme: "Agri", broker: "Meridian Re",
    assignedUnderwriter: "Maya Chen", inceptionDate: "2027-01-01", umr: terms.umr },
};
const input = { draft, files, intake: { treatyDetailsConfirmed: true, overallConfidence: 0.86 },
  exposure: { status: "READY_FOR_PRICING", findings: [], summary: { currency: "EUR" } },
  pricing: { ...pricing, status: "PRICED" }, terms: null, governance: { status: "GREEN" } };

describe("persisted Home summary", () => {
  it("uses the saved programme title and cedent short name without repeating the year", () => {
    const result = homeSubmission({ ...input, draft: { ...draft,
      treatyDetails: { ...draft.treatyDetails, cedent: "Weserstein Versicherung AG (Agricultural Division), Bremen" },
      submissionBrief: { status: "briefReady", submissionId: draft.submissionId, programme: { name: "Weserstein Agri 2027" } },
    } });
    expect(result).toMatchObject({ treatyName: "Weserstein Agri 2027", cedentShortName: "Weserstein" });
    expect(homeSubmission({ ...input, draft: { ...draft, treatyDetails: {
      ...draft.treatyDetails, programmeName: "Confirmed programme 2027", cedentShortName: "Rheinland",
    } } })).toMatchObject({ treatyName: "Confirmed programme 2027", cedentShortName: "Rheinland" });
  });
  it("does not display another submission's brief or an unfinished programme title", () => {
    for (const brief of [
      { status: "processing", programme: { name: "Not ready" } },
      { status: "briefReady", submissionId: "SUB-OTHER", programme: { name: "Other programme" } },
    ]) {
      expect(homeSubmission({ ...input, draft: { ...draft, submissionBrief: brief } }).treatyName)
        .toBe("Rheinland Mutual Agri 2027");
    }
  });
  it("provides one assigned unresolved-finding total for the card and sidebar, excluding governance holds", () => {
    const row = { ownerId: "usr-underwriter", ownerName: "Charlotte Waltson",
      exposureEscalations: 2, pricingEscalations: 3, termsEscalations: 1, releaseBlocked: true };
    const rows = [row, { ...row, ownerId: null, ownerName: "CHARLOTTEW@CALDOVA27253403.ONMICROSOFT.COM", termsEscalations: 0 },
      { ...row, ownerId: "other", ownerName: "Other owner", exposureEscalations: 99 }];
    expect(homeExceptions(rows, { userId: "usr-underwriter", email: "CharlotteW@Caldova27253403.onmicrosoft.com" }))
      .toEqual({ total: 11, exposure: 4, pricing: 6, terms: 1 });
    expect(homeExceptions([], { userId: "usr-underwriter", email: "underwriter@example.test" }))
      .toEqual({ total: 0, exposure: 0, pricing: 0, terms: 0 });
    expect(homeExceptions([{ ...row, ownerId: null, ownerName: "Actual User" }], {
      userId: "actual-oid", email: "actual@example.test", displayName: "Actual User (Insurer)",
    }).total).toBe(6);
  });
  it("does not infer an assignment from the creator and resolves saved directory owners", () => {
    expect(homeSubmission({ ...input, draft: { ...draft,
      treatyDetails: { ...draft.treatyDetails, assignedUnderwriter: "" } } }))
      .toMatchObject({ ownerId: null, ownerName: "Unassigned" });
    expect(homeSubmission({ ...input, draft: { ...draft,
      treatyDetails: { ...draft.treatyDetails, assignedUnderwriter: "Colin Ballinger" } } }))
      .toMatchObject({ ownerId: "usr-colin", ownerName: "Colin Ballinger" });
  });
  it("preserves email origin and receipt evidence while defaulting older drafts to Upload", () => {
    const origin = { source: "email", receivedAt: "2026-12-07T13:05:00Z",
      sender: { address: "andre@example.invalid", displayName: "Andre Lawson", company: "Wharfside Re Brokers" },
      intakeTimeline: [{ id: "receipt", source: "email", message: "Submission received", evidenceRef: "<email-1>", occurredAt: "2026-12-07T13:05:00Z" }] };
    expect(homeSubmission({ ...input, draft: { ...draft, ...origin } })).toMatchObject(origin);
    expect(homeSubmission(input)).toMatchObject({ source: "upload", receivedAt: draft.createdAt, intakeTimeline: [] });
  });
  it("uses the actual priced programme and unresolved layer decisions, not seed display constants", () => {
    const result = homeSubmission(input);
    expect(result).toMatchObject({
      treatyName: "Rheinland Mutual Agri 2027", grossPremium: pricing.programme.proposedPremium,
      confidence: 0.86, pricingEscalations: 1, exposureEscalations: 0, status: "Exceptions", canDelete: false,
    });
    expect(homeSubmission({ ...input, pricing: {
      ...pricing, underwriterDecision: { status: "COMPLETE", layers: pricing.layers.map(layer => ({ layer: layer.layer })) },
    } })).toMatchObject({ pricingEscalations: 0, pricingComplete: true, status: "InReview" });
  });
  it("counts open warnings, including non-escalated rows, but treats broker queries as decided", () => {
    expect(homeSubmission({ ...input, pricing: null, exposure: {
      findings: [
        { escalate: true, status: "ACCEPTED" }, { escalate: true, status: "OVERRIDDEN" },
        { escalate: true, status: "OPEN" }, { escalate: true, status: "QUERY_BROKER" },
        { severity: "warning", escalate: false, status: "OPEN" },
        { severity: "warning", escalate: true, status: "ASK_BROKER" },
        { severity: "info", escalate: false, status: "OPEN" },
      ],
    } })).toMatchObject({ exposureEscalations: 2, status: "Exceptions", grossPremium: null });
  });
  it("requires exposure-basis confirmation for the pricing handoff while preserving historical priced work", () => {
    expect(homeSubmission({ ...input, pricing: null })).toMatchObject({ exposureReady: false, pricingStarted: false });
    expect(homeSubmission({ ...input, pricing: null, exposure: { ...input.exposure, exposureBasis: { confirmedAt: draft.updatedAt } } }))
      .toMatchObject({ exposureReady: true });
    expect(homeSubmission(input)).toMatchObject({ pricingStarted: true });
  });
  it("derives terms premium and release gates from saved terms and governance", () => {
    expect(homeSubmission({ ...input, pricing: null, terms, governance: { status: "RED" } }))
      .toMatchObject({ grossPremium: terms.premium.depositPremiumTotal, termsDrafted: true, releaseBlocked: true, status: "Exceptions" });
    expect(homeSubmission({ ...input, pricing: null, terms: { ...terms, escalations: [], status: "RELEASED" } }))
      .toMatchObject({ termsReleased: true, releaseBlocked: false, status: "Ready" });
  });
  it("does not fabricate confidence or a price for an unprocessed draft", () => {
    expect(homeSubmission({ draft: { ...draft, exposureReconstructionRequest: null }, files: [], intake: null }))
      .toMatchObject({ confidence: null, grossPremium: null, missingDocuments: true, intakeConfirmed: false, canDelete: true, status: "Draft" });
  });
  it("uses saved decision times rather than a hard-coded relative update label", () => {
    expect(homeSubmission({ ...input, pricing: { ...pricing, underwriterDecision: {
      layers: [{ layer: "Layer 1", decidedAt: "2027-01-05T13:10:00Z" }],
    } } }).updatedAt).toBe("2027-01-05T13:10:00Z");
  });
});
