import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { bindService } from "../bind/bindService";
import { demoUsers, serializeDemoSession, SESSION_STORAGE_KEY } from "../auth";
import { I18nProvider } from "../i18n";
import { NewSubmissionPage } from "../submission/NewSubmissionPage";
import { auditEvents, exceptions, governanceChecks, pricingScenarios, treaties } from "../data";
import { nativeSubmissionFixtures, type NativeSubmissionFixture } from "../submission/nativeSubmission.test-fixtures";
import { submissionCard } from "../submission/submissionCard";
import { submissionService } from "../submission/submissionService";
import { EMPTY_TREATY_DETAILS, type SubmissionDraft, type SubmissionResult } from "../submission/types";
import type { TreatySubmission } from "../domain";

vi.mock("../home/homeService", () => ({
  loadHomeData: vi.fn().mockResolvedValue({ submissions: [], drafts: [] }),
  assignOwner: vi.fn(),
}));
vi.mock("../bind/bindService", () => ({ bindService: { principal: vi.fn() } }));
vi.mock("../bind/ApprovalsView", () => ({ ApprovalsView: () => <h1>Awaiting my approval</h1> }));
vi.mock("../governance/GovernanceBadge", () => ({
  GovernanceBadge: ({ treatyId }: { treatyId: string }) => <span data-governance-treaty={treatyId} />,
}));
vi.mock("../submission/submissionService", () => ({
  submissionService: { getDraft: vi.fn(), deleteDraft: vi.fn(), connectInbox: vi.fn(() => () => {}) },
}));
vi.mock("../submission/NewSubmissionPage", () => ({
  NewSubmissionPage: vi.fn(() => <div>Saved intake editor</div>),
}));
vi.mock("../submission/BrokerQueryDialog", () => ({
  BrokerQueryDialog: ({ submissionId }: { submissionId: string }) =>
    <div role="dialog" aria-label="Draft broker query">{submissionId}</div>,
}));
vi.mock("../reconstruction/ExposureReconstructionView", () => ({
  ExposureReconstructionView: () => <div>Saved reconstruction</div>,
}));
vi.mock("../pricing/TechnicalPricingView", () => ({
  TechnicalPricingView: () => <div>Saved pricing</div>,
}));
vi.mock("../terms/TermsDraftingView", () => ({
  TermsDraftingView: () => <div>Saved terms</div>,
}));
vi.mock("../terms/ContractFinalizationView", () => ({
  ContractFinalizationView: ({ treaty }: { treaty: TreatySubmission }) => <div>Saved contract: {treaty.id} · {treaty.insured}</div>,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let fixtures: ReturnType<typeof nativeSubmissionFixtures>;
beforeAll(() => { fixtures = nativeSubmissionFixtures(); }, 35_000);

function completion(fixture: NativeSubmissionFixture): SubmissionResult {
  const submissionId = fixture.brief.submissionId;
  if (!submissionId) throw new Error("Native fixture did not produce a submission ID.");
  return {
    submissionId, details: EMPTY_TREATY_DETAILS(), needsReviewCount: 0, auditRecords: [],
    workflowStatus: "exposure_reconstruction",
    draft: {
      submissionId, status: "draft", source: "email", treatyDetails: {},
      receivedAt: "2026-12-07T13:05:00Z", createdAt: "2026-12-07T13:05:00Z", updatedAt: "2026-12-07T13:06:00Z",
      fileCount: fixture.files.length, submissionBrief: fixture.brief,
      files: fixture.files.map((fileName, index) => ({
        fileId: `file-${index}`, fileName, size: 123, contentType: "application/octet-stream", sha256: "a".repeat(64),
        documentType: fileName.includes("Broker Slip") ? "broker_slip" : "supporting",
        state: "ready", facts: [], issues: [],
      })),
      intakeResult: {
        schemaName: "intake-result", schemaVersion: "1.0.0", intakeResultId: "INTAKE-CARD", submissionId,
        version: 3, status: "READY_FOR_EXPOSURE_RECONSTRUCTION", statusReasons: [], treatyDetailsConfirmed: true,
        overallConfidence: .873, createdAt: "2026-12-07T13:06:00Z", sha256: "b".repeat(64),
      },
    },
  };
}

function savedDraft(submissionId: string, fixture = fixtures.primary): SubmissionDraft {
  return completion({ ...fixture, brief: { ...fixture.brief, submissionId } }).draft!;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}

describe("saved submission workflow navigation", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(bindService.principal).mockReset().mockResolvedValue(null);
    vi.mocked(submissionService.getDraft).mockReset().mockResolvedValue(savedDraft("SUB-NAVIGATION"));
    localStorage.setItem(SESSION_STORAGE_KEY, serializeDemoSession(demoUsers[0]));
    window.history.replaceState({}, "", "/treaties/SUB-NAVIGATION/contract");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("uses the trusted principal name and role and lands a SeniorUnderwriter in the approval inbox", async () => {
    window.history.replaceState({}, "", "/");
    const senior = demoUsers.find(item => item.role === "Senior Underwriter")!;
    vi.mocked(bindService.principal).mockResolvedValue({
      userId: "actual-senior-oid", displayName: "Actual Entra Approver", upn: senior.email,
      profileId: senior.id, roles: ["SeniorUnderwriter"],
    });
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>));
    expect(window.location.pathname).toBe("/approvals");
    expect(container.querySelector(".authenticated-identity")?.textContent).toContain("Actual Entra Approver");
    expect(container.querySelector(".role-pill")?.textContent).toBe("Senior Underwriter");
    expect(container.querySelector(".authenticated-identity strong")?.getAttribute("title")).toBe("Actual Entra Approver");
    expect(container.querySelector(".profile img")?.getAttribute("src")).toBe("/images/kian-photo.jpg");
    expect(container.querySelector(".user-card img")?.getAttribute("src")).toBe("/images/kian-photo.jpg");
    expect(container.textContent).toContain("Awaiting my approval");
    expect(container.textContent).not.toContain("Record bind decision");
    await act(async () => container.querySelector<HTMLButtonElement>(".profile")!.click());
    expect(container.querySelector(".profile-popover img")?.getAttribute("src")).toBe("/images/kian-photo.jpg");
    expect(container.querySelector(".profile-popover strong")?.textContent).toBe("Actual Entra Approver");
  });

  it("does not grant approval access from a saved senior demo profile", async () => {
    window.history.replaceState({}, "", "/");
    const senior = demoUsers.find(item => item.role === "Senior Underwriter")!;
    localStorage.setItem(SESSION_STORAGE_KEY, serializeDemoSession(senior));
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>));
    expect(window.location.pathname).toBe("/");
    expect(container.querySelector(".role-pill")?.textContent).toBe("Demo profile · no bind authority");
    expect(container.textContent).not.toContain("Awaiting my approval");
  });

  async function reopenIntake() {
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>));
    const intake = [...container.querySelectorAll<HTMLButtonElement>(".underwriting-wizard button")]
      .find(button => button.textContent?.includes("Document Intake"))!;
    expect(intake.disabled).toBe(false);
    await act(async () => intake.click());
    expect(window.location.pathname).toBe("/submissions/SUB-NAVIGATION/edit");
    const props = vi.mocked(NewSubmissionPage).mock.lastCall![0];
    expect(props.submissionId).toBe("SUB-NAVIGATION");
    return props;
  }

  async function completeAndOpenCard(result: SubmissionResult) {
    const props = await reopenIntake();
    await act(async () => props.onSubmitted(result));
    expect(window.location.pathname).toBe(`/treaties/${result.submissionId}/reconstruction`);
    const workspace = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find(button => button.textContent?.includes("Treaty workspace"));
    expect(workspace).toBeDefined();
    await act(async () => workspace?.click());
    expect(container.querySelector(".deal-header")).not.toBeNull();
    return container.querySelector(".deal-header")!;
  }

  it("opens the broker query from intake without starting reconstruction or leaving intake", async () => {
    const props = await reopenIntake();
    expect(props.onDraftBrokerQuery).toBeTypeOf("function");
    await act(async () => props.onDraftBrokerQuery?.("SUB-NAVIGATION"));
    expect(container.querySelector('[aria-label="Draft broker query"]')?.textContent).toBe("SUB-NAVIGATION");
    expect(window.location.pathname).toBe("/submissions/SUB-NAVIGATION/edit");
    expect(container.textContent).not.toContain("Saved reconstruction");
  });

  it("cold-loads only the requested live submission and shows its real provenance, not sample paper", async () => {
    const pending = deferred<SubmissionDraft>();
    vi.mocked(submissionService.getDraft).mockReturnValueOnce(pending.promise);
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>));
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Loading saved submission facts");
    expect(container.querySelector("[data-governance-treaty]")).toBeNull();
    expect(container.textContent).not.toContain("Alpine");
    expect(container.textContent).not.toContain("Saved contract");
    expect(submissionService.getDraft).toHaveBeenCalledWith("SUB-NAVIGATION");
    const draft = savedDraft("SUB-NAVIGATION");
    draft.files.find(file => file.documentType === "broker_slip")!.provenance = { agentName: "native-intake", agentVersion: "3.1" };
    await act(async () => pending.resolve(draft));
    expect(container.textContent).toContain("Saved contract: SUB-NAVIGATION");
    expect(container.textContent).toContain("Weserstein");
    expect(container.querySelector("[data-governance-treaty]")?.getAttribute("data-governance-treaty")).toBe("SUB-NAVIGATION");
    const workspace = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find(button => button.textContent?.includes("Treaty workspace"))!;
    await act(async () => workspace.click());
    expect(container.querySelector(".paper")).toBeNull();
    expect(container.querySelector(".page-number")).toBeNull();
    expect(container.textContent).toContain("Source preview pending");
    expect(container.querySelector(".provenance-card")?.textContent).toContain("native-intake 3.1");
    expect(container.querySelector(".provenance-card")?.textContent).toContain("07/12/2026");
    expect(container.textContent).not.toMatch(/HELVETIA RISK PARTNERS|Alpine Mutual|doc-extract-2\.4\.1|28 Sep 2026/);
    const originals = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find(button => button.textContent === "View uploaded documents")!;
    await act(async () => originals.click());
    expect(window.location.pathname).toBe("/submissions/SUB-NAVIGATION/edit");
    expect(vi.mocked(NewSubmissionPage).mock.lastCall![0].submissionId).toBe("SUB-NAVIGATION");
  });

  it("keeps the existing synthetic document preview only for explicitly marked samples", async () => {
    window.history.replaceState({}, "", "/");
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>));
    const workspace = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find(button => button.textContent?.includes("Treaty workspace"))!;
    await act(async () => workspace.click());
    expect(container.querySelector(".paper")?.textContent).toContain("HELVETIA RISK PARTNERS");
    expect(container.querySelector(".provenance-card")?.textContent).toContain("doc-extract-2.4.1");
    expect(submissionService.getDraft).not.toHaveBeenCalled();
  });

  it("shows a load error without another treaty's facts, then retries the same submission", async () => {
    vi.mocked(submissionService.getDraft)
      .mockRejectedValueOnce(new Error("Submission temporarily unavailable"))
      .mockResolvedValueOnce(savedDraft("SUB-NAVIGATION"));
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Submission temporarily unavailable");
    expect(container.textContent).not.toMatch(/Alpine Mutual|Saved contract|Final bind decision/);
    const retry = [...container.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Retry")!;
    await act(async () => retry.click());
    expect(submissionService.getDraft).toHaveBeenCalledTimes(2);
    expect(submissionService.getDraft).toHaveBeenLastCalledWith("SUB-NAVIGATION");
    expect(container.textContent).toContain("Saved contract: SUB-NAVIGATION");
  });

  it("rejects a response belonging to a different submission", async () => {
    vi.mocked(submissionService.getDraft).mockResolvedValueOnce(savedDraft("SUB-WRONG"));
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("does not match the requested ID");
    expect(container.textContent).not.toMatch(/Weserstein|Alpine Mutual|Saved contract/);
  });

  it("ignores an earlier route's late response after navigating to a different treaty", async () => {
    const earlier = deferred<SubmissionDraft>();
    const later = deferred<SubmissionDraft>();
    vi.mocked(submissionService.getDraft).mockReturnValueOnce(earlier.promise).mockReturnValueOnce(later.promise);
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>));
    await act(async () => {
      window.history.pushState({}, "", "/treaties/SUB-OTHER/contract");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(submissionService.getDraft).toHaveBeenLastCalledWith("SUB-OTHER");
    expect(container.textContent).not.toMatch(/Saved contract|Alpine Mutual/);
    await act(async () => later.resolve(savedDraft("SUB-OTHER", fixtures.cardAlternate)));
    expect(container.textContent).toContain("Saved contract: SUB-OTHER");
    expect(container.textContent).toContain("Harbour");
    await act(async () => earlier.resolve(savedDraft("SUB-NAVIGATION")));
    expect(container.textContent).toContain("Saved contract: SUB-OTHER");
    expect(container.textContent).not.toContain("Weserstein");
  });

  it("keeps intake navigation scoped to the requested ID while a deep link is still loading", async () => {
    const pending = deferred<SubmissionDraft>();
    vi.mocked(submissionService.getDraft).mockReturnValueOnce(pending.promise);
    await reopenIntake();
    await act(async () => pending.resolve(savedDraft("SUB-NAVIGATION")));
    expect(window.location.pathname).toBe("/submissions/SUB-NAVIGATION/edit");
    expect(container.textContent).toContain("Saved intake editor");
    expect(container.textContent).not.toContain("Saved contract");
  });

  it("completes the actual Weserstein slip using its programme, premium, dates, confidence and all five filenames", async () => {
    const result = completion(fixtures.primary);
    const card = submissionCard(result);
    expect(card).toMatchObject({
      totalLimit: 195_000_000, premium: 14_520_000, inceptionDate: "2027-01-01", expiryDate: "2027-12-31",
      umr: "B9999MRB2701401", confidence: 87.3, isSample: false, attachments: fixtures.primary.files,
      receivedAt: "2026-12-07T13:05:00Z",
    });
    expect(card.layers).toHaveLength(4);
    expect(card.attachments).toHaveLength(5);
    expect(card.broker).toBe("Wharfside Re Brokers Ltd");
    const header = await completeAndOpenCard(result);
    expect(header.textContent).toContain("4 layers · EUR 195m");
    expect(header.textContent).toContain("EUR 14.52m");
    expect(header.textContent).toContain("87.3%");
    expect(container.querySelector(".extraction-panel")?.textContent).toContain(card.umr);
    expect([...container.querySelectorAll(".document-tabs button")].map(button => button.textContent))
      .toEqual(fixtures.primary.files);
    expect(card.fields.find(field => field.label === "Cedant")?.source.artifact)
      .toBe("Weserstein Agri 2027 - Broker Slip.docx");
    expect(card.fields.find(field => field.label === "Received")?.source)
      .toMatchObject({ artifact: "Submission metadata", locator: "receivedAt" });
  });

  it("uses a copied native slip with a different cedent, UMR, layer limit and April inception", async () => {
    const result = completion(fixtures.cardAlternate);
    const card = submissionCard(result);
    expect(card.insured).toContain("Harbour");
    expect(card).toMatchObject({ umr: "B4444ALT3300001", totalLimit: 205_000_000, inceptionDate: "2027-04-01" });
    expect(card.layers?.[3].limit).toBe(100_000_000);
    const header = await completeAndOpenCard(result);
    expect(header.textContent).toContain("4 layers · EUR 205m");
    expect(header.textContent).toContain("1 Apr 2027");
    expect(header.textContent).not.toContain("Weserstein");
    expect(container.querySelector(".extraction-panel")?.textContent).toContain("B4444ALT3300001");
    expect([...container.querySelectorAll(".document-tabs button")].map(button => button.textContent))
      .toEqual(fixtures.cardAlternate.files);
  });

  it("still completes and shows Pending when proposed premium is absent", async () => {
    const fixture = structuredClone(fixtures.primary);
    fixture.brief.totals = { ...fixture.brief.totals, depositPremium: null };
    const result = completion(fixture);
    expect(submissionCard(result).premium).toBeNull();
    const header = await completeAndOpenCard(result);
    expect(header.querySelector(".deal-stats > div:nth-child(2)")?.textContent).toBe("Proposed premiumPending");
    expect(header.textContent).not.toContain("32.5");
  });

  it("keeps unavailable facts pending and rejects stale or different-submission briefs", () => {
    const result = completion(fixtures.primary);
    for (const brief of [{ ...fixtures.primary.brief, status: "processing" },
      { ...fixtures.primary.brief, submissionId: "ANOTHER-SUBMISSION" }]) {
      expect(submissionCard({ ...result, draft: { ...result.draft!, submissionBrief: brief } }))
        .toMatchObject({ premium: null, totalLimit: null, currency: null, structure: "Pending", territory: "Pending" });
    }
    expect(submissionCard({ ...result, draft: undefined })).toMatchObject({ confidence: null, premium: null });
    result.draft!.fieldExtractions = { cedent: {
      sourceFile: "Retired sample.docx", sourceLocator: "Old page", extractedText: "Old sample",
      confidence: .98, conflict: false, originalValue: "Old sample", state: "ai",
    } };
    expect(submissionCard(result).fields[0].source.artifact).toBe("Weserstein Agri 2027 - Broker Slip.docx");
  });

  it("marks every retained static record as sample data without duplicating the live treaty", () => {
    const records = [...treaties, ...pricingScenarios, ...auditEvents, ...exceptions, ...governanceChecks];
    expect(records.every(record => record.isSample === true)).toBe(true);
    expect(JSON.stringify(records)).not.toMatch(/Weserstein|Nordmarsch|B9999MRB2701401|SUB-20261207|SUB-20261110/i);
  });

  it.each(["reconstruction", "pricing", "terms", "contract"] as const)(
    "reopens the same saved intake and returns to %s without resubmitting",
    async step => {
      const props = await reopenIntake();
      expect(props.onStepSelect).toBeTypeOf("function");
      await act(async () => props.onStepSelect?.(step));
      expect(window.location.pathname).toBe(`/treaties/SUB-NAVIGATION/${step}`);
      expect(container.textContent).not.toContain("Saved intake editor");
      expect(container.querySelector('[aria-current="step"]')?.textContent).toContain(
        { reconstruction: "Exposure Reconstruction", pricing: "Technical Pricing", terms: "Terms Drafting", contract: "Contract Finalization" }[step],
      );
    },
  );

  it("keeps the existing unsaved-change confirmation when leaving intake via a step", async () => {
    const props = await reopenIntake();
    await act(async () => {
      props.onDirtyChange(true);
      props.onStepSelect?.("pricing");
    });
    expect(window.location.pathname).toBe("/submissions/SUB-NAVIGATION/edit");
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Leave this submission?");
    const stay = [...container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find(button => button.textContent === "Stay on this page")!;
    await act(async () => stay.click());
    expect(window.location.pathname).toBe("/submissions/SUB-NAVIGATION/edit");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
});
