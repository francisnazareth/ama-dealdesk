import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Simulate } from "react-dom/test-utils";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { treaties } from "../data";
import { demoUsers } from "../auth";
import { ContractFinalizationView } from "./ContractFinalizationView";
import { termsService } from "./termsService";
import { exportContractWord } from "./contractExport";
import { bindService } from "../bind/bindService";
import { reviewService } from "../review/reviewService";
import type { BindContext, BindState, BindUser } from "../bind/types";
import { termsEscalationKey, type ContractPreviewData, type TermsDraft } from "./types";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("./termsService", () => ({ termsService: { getPreview: vi.fn(), saveContent: vi.fn(), saveLetterheadDefaults: vi.fn() } }));
vi.mock("./contractExport", () => ({ exportContractWord: vi.fn() }));
vi.mock("../bind/bindService", () => ({ bindService: { context: vi.fn(), request: vi.fn(), replace: vi.fn(), reset: vi.fn(),
  quotePreview: vi.fn(), releaseQuote: vi.fn(), copyQuote: vi.fn(), firmOrder: vi.fn(), bind: vi.fn() } }));
const read = (path: string) => JSON.parse(readFileSync(resolve(path), "utf8"));
const signedIn: BindUser = { userId: "uw-object", upn: "uw@example.test", displayName: "Actual Underwriter", roles: ["Underwriter"] };
const reviewer: BindUser = { userId: "su-object", upn: "senior@example.test", displayName: "Actual Senior", roles: ["SeniorUnderwriter"] };
const pendingState: BindState = { id: "bind-request", partitionKey: "treaty", revision: 1, status: "PENDING_FOUR_EYES",
  approvedTermsHash: null, quoteRelease: null, firmOrder: null, boundBy: null, boundAt: null, reapprovalRequired: false,
  requestedBy: signedIn, requestedAt: "2026-11-17T10:00:00Z", currentApprovalId: "bind-request-approval-1", decision: null };
function bindContext(): BindContext {
  return { state: null, metrics: { ourLinePct: .4, exposureEur: 78_000_000, premiumShareEur: 5_913_000, layers: [] },
    participation: { ourLinePct: .4, placementRole: "Follow", decidedBy: signedIn, decidedAt: "2026-11-17T10:00:00Z" },
    participationRequired: false, readinessError: null, breaches: [], referrals: [],
    assignedApprover: { role: "SeniorUnderwriter", displayName: "Configured Approver", upn: reviewer.upn },
    approval: null, termsHash: "sha256:saved-terms", user: signedIn, canRequest: true, canReset: false,
    precheck: { action: "approval", label: "Send quote for approval", disabled: false, reason: "Line above authority. Configured Approver will review." } };
}

function preview(): ContractPreviewData {
  const request = read("terms-drafting-seed/70_terms_drafting_request.json");
  const draft: TermsDraft = {
    ...read("terms-drafting-seed/97_expected_terms_draft.json"),
    approvals: [], releasedAt: null,
    provenance: {
      agentVersion: "1.0", engineVersion: "1.0",
      clauseLibraryId: request.clauseLibraryRef, draftingRulesId: request.draftingRulesRef,
      inputRefs: {}, llm: { deployment: "test", promptVersion: "test", use: "comments_only" },
      timestamps: { requestedAt: request.createdAt, completedAt: request.createdAt },
    },
  };
  draft.subjectivities.push({ source: draft.subjectivities[0].source, text: "A separate condition from the same source." });
  const terms = read("exposure-reconstruction-data-seed/21_current_2027_treaty_terms_from_slip.json");
  const reviews = draft.escalations.map(escalation => ({
    ...escalation, key: termsEscalationKey(escalation), status: "Awaiting review", open: true, detail: escalation.requiredAction,
  }));
  return {
    draft, reviews,
    letterhead: {
      name: "Example Re", legalName: "Example Reinsurance AG",
      addressLines: ["1 Example Square", "Example City"], logoPath: "/assets/example-logo.svg",
    },
    schedule: {
      contractType: null, programmeName: null, underwritingYear: terms.underwritingYear,
      reinsured: terms.cedent.name, inception: terms.period.inception, expiry: terms.period.expiry,
      basis: terms.period.basis, territory: null, perils: null, currency: terms.currency, interest: null,
    },
    layers: draft.layers.map(layer => ({ ...layer, quotedRol: layer.agreedRateOnLine })),
    clauses: draft.clauses.map(clause => ({ ...clause, group: "conditions" })),
    deviations: reviews.map(item => ({
      item: item.layer ?? item.clauseId ?? item.rule, type: item.rule, detail: item.detail, status: item.status,
    })),
    premium: {
      ...draft.premium, minimumAndDepositPct: .9, brokeragePct: null,
      instalments: null, paymentTerms: null, adjustment: null,
    },
    preparedBy: request.output.author, underwriters: [], generatedAt: request.createdAt, approved: false,
  };
}

describe("contract document preview", () => {
  let container: HTMLDivElement, root: Root;
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(bindService.context).mockResolvedValue(bindContext());
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  async function render(data = preview(), readOnly = false) {
    vi.mocked(termsService.getPreview).mockResolvedValue(data);
    await act(async () => root.render(
      <ContractFinalizationView treaty={treaties[0]} user={demoUsers[0]} onBackToTerms={vi.fn()} readOnly={readOnly} />,
    ));
    return data;
  }
  function button(label: string) {
    const found = [...container.querySelectorAll("button")].find(item => item.textContent?.trim() === label);
    if (!found) throw new Error(`Missing button ${label}`);
    return found;
  }
  async function fill(label: string, value: string) {
    const field = [...container.querySelectorAll("label")].find(item => item.textContent?.startsWith(label))
      ?.querySelector("input, textarea");
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) throw new Error(`Missing field ${label}`);
    await act(async () => { field.value = value; Simulate.change(field); });
  }

  it("defaults to a clean document and renders every subjectivity and selected clause exactly once", async () => {
    const data = await render();
    const document = container.querySelector(".contract-preview")!;
    expect(container.querySelector(".contract-document-mode")).not.toBeNull();
    expect(document.querySelectorAll("button:not(.value-source)")).toHaveLength(0);
    expect(document.querySelectorAll(".value-source")).toHaveLength(data.clauses.length);
    expect(document.textContent).not.toContain("Prepared for");
    expect(container.querySelector(".section-header")?.textContent).toContain(`Prepared for ${demoUsers[0].name}`);
    expect([...document.querySelectorAll(".contract-subjectivities li")].map(item => item.textContent))
      .toEqual(data.draft.subjectivities.map(item => item.text));
    expect(document.querySelectorAll(".contract-wording")).toHaveLength(data.clauses.length);
    for (const clause of data.clauses) expect(document.textContent).toContain(clause.text);
    expect(document.querySelectorAll(".contract-article")).toHaveLength(8);
    expect(document.textContent).toContain("Rate on line (quoted)");
    expect(document.textContent).not.toContain("Agreed ROL");
    expect(document.textContent).toContain(`EUR ${new Intl.NumberFormat("en-GB").format(data.layers[0].depositPremium)}`);
  });

  it("does not offer demo reset on the contract page even for an eligible administrator", async () => {
    vi.mocked(bindService.context).mockResolvedValue({ ...bindContext(), canReset: true });
    await render();
    expect([...container.querySelectorAll("button")].some(item => item.textContent?.includes("Reset demo treaty"))).toBe(false);
    expect(bindService.reset).not.toHaveBeenCalled();
  });

  it("shows editing actions only in Edit mode and supports printing without changing the saved draft", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    const data = await render();
    await act(async () => button("Edit").click());
    expect(container.querySelector(".contract-edit-mode")).not.toBeNull();
    expect(container.querySelectorAll("button.contract-edit-control")).toHaveLength(data.clauses.length + data.draft.subjectivities.length + 8);
    expect(button("Edit schedule")).toBeDefined();
    expect(button("Edit law and jurisdiction")).toBeDefined();
    expect(container.querySelectorAll(".contract-layers-table input")).toHaveLength(0);
    await act(async () => button("PDF").click());
    expect(print).toHaveBeenCalledOnce();
    expect(termsService.saveContent).not.toHaveBeenCalled();
    await act(async () => button("Document").click());
    expect(container.querySelectorAll(".contract-edit-control")).toHaveLength(0);
  });

  it("links reordered clauses to their original immutable draft indexes", async () => {
    const source = vi.spyOn(reviewService, "provenance").mockRejectedValue(new Error("Snapshot unavailable"));
    try {
      const data = preview();
      data.clauses.reverse();
      await render(data);
      await act(async () => container.querySelector<HTMLButtonElement>(".contract-wording p .value-source")!.click());
      expect(source).toHaveBeenCalledWith(treaties[0].id,
        { artifactId: data.draft.id, path: `/clauses/${data.draft.clauses.length - 1}` }, expect.any(AbortSignal));
    } finally { source.mockRestore(); }
  });

  it("shows the missing law placeholder, a draft watermark and matching escalation markers in Appendix A", async () => {
    const data = await render();
    expect(container.textContent).toContain("[TBC \u2013 governing law and arbitration clause]");
    expect(container.querySelector(".contract-watermark")?.textContent).toBe("DRAFT \u2013 NOT BINDING UNTIL SIGNED");
    for (const review of data.reviews.filter(item => item.open)) {
      expect([...container.querySelectorAll(".contract-review-marker")].some(item => item.textContent === review.status)).toBe(true);
      const row = [...container.querySelectorAll(".contract-appendix tbody tr")].find(item =>
        item.querySelector("th")?.textContent === (review.layer ?? review.clauseId ?? review.rule));
      expect(row?.textContent).toContain(review.status);
    }
    expect(button("Word").disabled).toBe(true);
  });

  it("uses configured letterhead and falls back to the reinsurer name when the logo cannot load", async () => {
    await render();
    const image = container.querySelector<HTMLImageElement>(".contract-letterhead img")!;
    expect(image.getAttribute("src")).toBe("/assets/example-logo.svg");
    expect(container.querySelector("address")?.textContent).toContain("Example Reinsurance AG");
    expect(container.querySelector("address")?.textContent).toContain("1 Example Square");
    await act(async () => image.dispatchEvent(new Event("error")));
    expect(container.querySelector(".contract-letterhead-brand")?.textContent).toBe("Example Re");
  });

  it("refreshes the saved contract and bind controls without changing the draft", async () => {
    const data = await render();
    const updated = structuredClone(data);
    updated.draft.draftVersion = "0.4";
    updated.binding = pendingState;
    vi.mocked(termsService.getPreview).mockResolvedValue(updated);
    vi.mocked(bindService.context).mockResolvedValue({ ...bindContext(), state: pendingState,
      precheck: { action: null, label: "Awaiting approval \u2013 Configured Approver", disabled: true, reason: null } });
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Refresh contract"]')!.click());
    expect(termsService.getPreview).toHaveBeenCalledTimes(2);
    expect(bindService.context).toHaveBeenCalledTimes(2);
    expect(container.querySelector(".contract-saved")?.textContent).toContain("Draft v0.4 saved");
    expect(container.textContent).toContain("Pending four-eyes approval");
    expect(button("Awaiting approval \u2013 Configured Approver").disabled).toBe(true);
    expect(termsService.saveContent).not.toHaveBeenCalled();
    expect(bindService.request).not.toHaveBeenCalled();
    expect(bindService.replace).not.toHaveBeenCalled();
    expect(bindService.reset).not.toHaveBeenCalled();
  });

  it("saves a missing schedule fact with a reason and displays the reloaded saved version", async () => {
    const data = await render();
    const next = structuredClone(data);
    next.draft = { ...next.draft, id: "edited-draft", draftVersion: "0.2", contractFields: { contractType: "Excess of loss" } };
    next.schedule.contractType = "Excess of loss";
    vi.mocked(termsService.saveContent).mockResolvedValue(next.draft);
    vi.mocked(termsService.getPreview).mockResolvedValueOnce(next);
    await act(async () => button("Edit").click());
    await act(async () => button("Edit schedule").click());
    await fill("Contract type", "Excess of loss");
    await fill("Reason for edit", "Complete the contract type from reviewed source wording.");
    await act(async () => button("Save section").click());
    expect(termsService.saveContent).toHaveBeenCalledWith(data.draft.id, {
      clauses: data.draft.clauses.map(({ clauseId, title, text }) => ({ clauseId, title, text })),
      subjectivities: data.draft.subjectivities,
      contractFields: { contractType: "Excess of loss" },
      reason: "Complete the contract type from reviewed source wording.",
    });
    expect(container.querySelector(".contract-title")?.textContent).toContain("Excess of loss Reinsurance Contract");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(termsService.saveLetterheadDefaults).not.toHaveBeenCalled();
  });

  it("edits only the selected subjectivity when multiple conditions have the same source", async () => {
    const data = await render();
    vi.mocked(termsService.saveContent).mockResolvedValue(data.draft);
    await act(async () => button("Edit").click());
    const rows = container.querySelectorAll(".contract-subjectivities li");
    await act(async () => rows[rows.length - 1].querySelector("button")!.click());
    await fill("Section content", "Amended second condition from the same source.");
    await fill("Reason for edit", "Clarify this specific condition.");
    await act(async () => button("Save section").click());
    const payload = vi.mocked(termsService.saveContent).mock.calls[0][1];
    expect(payload.subjectivities[0]).toEqual(data.draft.subjectivities[0]);
    expect(payload.subjectivities.at(-1)?.text).toBe("Amended second condition from the same source.");
  });

  it("keeps a successful letterhead edit and explicitly offers retry if organisation defaults fail", async () => {
    const data = await render();
    const next = structuredClone(data);
    next.draft = { ...next.draft, id: "letterhead-edit", contractFields: { legalName: "Example Re AG" } };
    next.letterhead.legalName = "Example Re AG";
    vi.mocked(termsService.saveContent).mockResolvedValue(next.draft);
    vi.mocked(termsService.getPreview).mockResolvedValueOnce(next);
    vi.mocked(termsService.saveLetterheadDefaults).mockRejectedValueOnce(new Error("Settings storage unavailable."));
    await act(async () => button("Edit").click());
    await act(async () => button("Edit letterhead").click());
    await fill("Reinsurer legal name", "Example Re AG");
    await fill("Reason for edit", "Use the reviewed legal entity.");
    await act(async () => button("Save section").click());
    expect(container.querySelector("address")?.textContent).toContain("Example Re AG");
    expect(container.textContent).toContain("contract was saved, but organisation defaults were not updated");
    vi.mocked(termsService.saveLetterheadDefaults).mockResolvedValueOnce(undefined);
    await act(async () => button("Retry letterhead defaults").click());
    expect(termsService.saveContent).toHaveBeenCalledOnce();
    expect(termsService.saveLetterheadDefaults).toHaveBeenLastCalledWith(next.draft.id, "Use the reviewed legal entity.");
    expect(container.textContent).toContain("Organisation letterhead defaults saved for future contracts.");
  });

  it("blocks binding for Legal and uses the library-provided house-standard action", async () => {
    const data = preview();
    data.clauses[0].houseStandardEquivalent = "CL-HOUSE-009";
    data.clauses[0].houseStandardVersion = "3.2";
    const context = bindContext();
    context.referrals = [{ key: "legal", clauseId: data.clauses[0].clauseId, rule: "non_standard_clause", status: "OPEN" }];
    context.precheck = { action: null, label: `Open Legal referral: ${data.clauses[0].clauseId}`, disabled: true, reason: null };
    vi.mocked(bindService.context).mockResolvedValue(context);
    await render(data);
    expect(button(context.precheck.label).disabled).toBe(true);
    expect(container.textContent).toContain(`Open Legal referral: ${data.clauses[0].clauseId}`);
    vi.mocked(bindService.replace).mockResolvedValue(data.draft);
    await act(async () => button("Replace with house standard CL-HOUSE-009 v3.2").click());
    expect(bindService.replace).toHaveBeenCalledWith(data.draft.id, data.clauses[0].clauseId);
    expect(bindService.request).not.toHaveBeenCalled();
  });

  it("keeps audited Legal replacement available while pricing blocks binding, including after reload", async () => {
    const data = preview();
    const clause = data.clauses.find(item => item.clauseId === "CL-EXC-021")!;
    clause.houseStandardEquivalent = "CL-EXC-020";
    clause.houseStandardVersion = "1.0";
    const context: BindContext = { ...bindContext(), metrics: null, termsHash: null,
      readinessError: "A confirmed quoted rate, limit and technical rate are required for Layer 1.",
      referrals: [{ key: "legal", clauseId: clause.clauseId, rule: "non_standard_clause", status: "OPEN" }] };
    vi.mocked(bindService.context).mockResolvedValueOnce(context).mockResolvedValue({ ...context, referrals: [] });
    await render(data);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(context.readinessError);
    expect(button("Send quote for approval").disabled).toBe(true);
    expect(button("Replace with house standard CL-EXC-020 v1.0").disabled).toBe(false);
    expect(container.querySelector(".contract-bind-footer")?.textContent).not.toContain("€");
    const updated = structuredClone(data);
    updated.draft.id = "house-standard-draft-v2";
    updated.clauses = updated.clauses.filter(item => item.clauseId !== clause.clauseId);
    vi.mocked(termsService.getPreview).mockResolvedValue(updated);
    vi.mocked(bindService.replace).mockResolvedValue(updated.draft);
    await act(async () => button("Replace with house standard CL-EXC-020 v1.0").click());
    expect(bindService.replace).toHaveBeenCalledWith(data.draft.id, "CL-EXC-021");
    expect(container.querySelector('[aria-label="Open Legal referrals"]')).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(context.readinessError);
    expect(button("Send quote for approval").disabled).toBe(true);
    expect(termsService.saveContent).not.toHaveBeenCalled();
    expect(bindService.request).not.toHaveBeenCalled();
  });

  it.each([false, true])("does not grant Legal replacement from the demo profile when readOnly is %s", async readOnly => {
    const data = preview();
    data.clauses[0].houseStandardEquivalent = "CL-HOUSE-009";
    data.clauses[0].houseStandardVersion = "3.2";
    vi.mocked(bindService.context).mockResolvedValue({ ...bindContext(), canRequest: readOnly,
      metrics: null, termsHash: null, readinessError: "Pricing is incomplete.",
      referrals: [{ key: "legal", clauseId: data.clauses[0].clauseId, rule: "non_standard_clause", status: "OPEN" }] });
    await render(data, readOnly);
    expect(container.querySelector('[aria-label="Open Legal referrals"]')?.textContent).toContain(data.clauses[0].clauseId);
    expect(container.textContent).not.toContain("Replace with house standard");
    expect(button("Send quote for approval").disabled).toBe(true);
    expect(button("Edit").disabled).toBe(true);
  });

  it("fails closed on a bind-context failure and offers a retry without hiding the disabled bind action", async () => {
    vi.mocked(bindService.context).mockRejectedValueOnce(new Error("Bind review storage is unavailable."));
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Bind review storage is unavailable.");
    expect(button("Edit").disabled).toBe(true);
    expect(button("Quote checks unavailable").disabled).toBe(true);
    await act(async () => button("Retry bind controls").click());
    expect(bindService.context).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(button("Send quote for approval").disabled).toBe(false);
  });

  it("submits only the saved hash and displays the configured pending approver with computed metrics", async () => {
    const context = bindContext();
    const pending: BindContext = { ...context, state: pendingState,
      precheck: { action: null, label: "Awaiting approval \u2013 Configured Approver", disabled: true, reason: null } };
    vi.mocked(bindService.context).mockResolvedValueOnce(context).mockResolvedValue(pending);
    vi.mocked(bindService.request).mockResolvedValue({ state: pendingState, approval: null });
    const data = await render();
    const footer = container.querySelector(".contract-bind-footer")!;
    expect(footer.textContent).toContain("Our line 40%");
    expect(footer.textContent).toContain("€78,000,000");
    expect(footer.textContent).toContain("€5,913,000");
    await act(async () => button("Send quote for approval").click());
    expect(bindService.request).toHaveBeenCalledWith(data.draft.id, "sha256:saved-terms");
    expect(container.textContent).toContain("Pending four-eyes approval");
    expect(container.textContent).toContain("Configured Approver (Senior Underwriter)");
    expect(button("Awaiting approval \u2013 Configured Approver").disabled).toBe(true);
  });

  it("shows the BOUND watermark and actual human identities, and disables bound editing", async () => {
    const data = preview();
    data.binding = { ...pendingState, status: "BOUND",
      boundBy: signedIn, boundAt: "2026-11-17T12:00:00Z",
      decision: { action: "APPROVE", decidedBy: reviewer, decidedAt: "2026-11-17T11:00:00Z", comment: "Independent review complete." } };
    data.fourEyesApproved = true;
    data.approved = true;
    data.reviews = [];
    vi.mocked(bindService.context).mockResolvedValue({ ...bindContext(), state: data.binding,
      precheck: { action: null, label: "Bound", disabled: true, reason: null } });
    await render(data);
    expect(container.querySelector(".contract-watermark")?.textContent).toBe("BOUND");
    expect(container.textContent).toContain("Four-eyes approved by Actual Senior");
    expect(container.textContent).toContain("Bound by Actual Underwriter");
    expect(container.textContent).toContain("Actual Underwriter");
    expect(container.textContent).toContain("senior@example.test");
    expect(container.textContent).toContain("Independent review complete.");
    expect(button("Edit").disabled).toBe(true);
    expect(button("Bound").disabled).toBe(true);
    expect(button("Word").disabled).toBe(false);
    await act(async () => button("Word").click());
    expect(exportContractWord).toHaveBeenCalledWith(expect.objectContaining({ draft: data.draft, binding: data.binding }));
    expect(container.querySelector(".contract-exported")?.textContent).toContain(data.draft.draftVersion);
  });

  it.each([
    ["DRAFT", "quote", "Send quote to broker", false],
    ["DRAFT", "approval", "Send quote for approval", false],
    ["PENDING_FOUR_EYES", null, "Awaiting approval \u2013 Configured Approver", true],
    ["QUOTE_APPROVED", "quote", "Send quote to broker", false],
    ["QUOTE_RELEASED", "firm-order", "Record firm order", false],
    ["FIRM_ORDER_RECEIVED", "bind", "Bind (write line)", false],
    ["BOUND", null, "Bound", true],
  ] as const)("uses the server action for %s / %s", async (status, action, label, disabled) => {
    vi.stubEnv("SHOW_BIND_STEPS", "true");
    const data = preview();
    data.binding = { ...pendingState, status };
    vi.mocked(bindService.context).mockResolvedValue({ ...bindContext(), state: data.binding,
      precheck: { action, label, disabled, reason: null } });
    await render(data);
    expect(button(label).disabled).toBe(disabled);
    if (status === "QUOTE_RELEASED" || status === "FIRM_ORDER_RECEIVED") {
      expect(container.querySelector(".contract-watermark")?.textContent).toBe("QUOTED");
    }
  });

  it("creates a single Outlook quote draft from the editable approved preview and retains its link", async () => {
    const data = preview();
    data.binding = { ...pendingState, status: "QUOTE_APPROVED", approvedTermsHash: "sha256:saved-terms" };
    const context: BindContext = { ...bindContext(), state: data.binding,
      precheck: { action: "quote", label: "Send quote to broker", disabled: false, reason: null } };
    vi.mocked(bindService.context).mockResolvedValue(context);
    vi.mocked(bindService.quotePreview).mockResolvedValue({
      to: "broker@example.test", cc: "", subject: "Quote - Programme - UMR 1", body: "Approved snapshot quote",
      termsHash: context.termsHash!, graph: { available: true, reason: "" }, state: data.binding,
    });
    let finish!: (value: Awaited<ReturnType<typeof bindService.releaseQuote>>) => void;
    vi.mocked(bindService.releaseQuote).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await render(data);
    await act(async () => button("Send quote to broker").click());
    await fill("Quote message", "Approved snapshot quote with broker salutation.");
    await act(async () => { button("Create Outlook draft").click(); button("Create Outlook draft").click(); });
    expect(bindService.releaseQuote).toHaveBeenCalledOnce();
    expect(bindService.releaseQuote).toHaveBeenCalledWith(data.draft.id, expect.objectContaining({
      termsHash: "sha256:saved-terms", to: "broker@example.test", body: "Approved snapshot quote with broker salutation.",
    }));
    await act(async () => finish({ state: { ...data.binding!, status: "QUOTE_RELEASED" },
      draft: { id: "message-1", webLink: "https://outlook.office.com/mail/drafts/id/message-1" } }));
    expect(container.textContent).toContain("Draft created in your Outlook Drafts folder");
    expect(container.querySelector('a[href="https://outlook.office.com/mail/drafts/id/message-1"]')).not.toBeNull();
    expect(bindService.bind).not.toHaveBeenCalled();
  });

  it("prefills the released firm order and records edited final rates without binding", async () => {
    vi.stubEnv("SHOW_BIND_STEPS", "true");
    const data = preview();
    data.binding = { ...pendingState, status: "QUOTE_RELEASED" };
    vi.mocked(bindService.context).mockResolvedValue({ ...bindContext(), state: data.binding,
      metrics: { ...bindContext().metrics!, layers: [{ layer: "L1", limit: 195_000_000, quotedRol: .1, technicalRol: .1, quotedPremium: 19_500_000, adequacy: 1 }] },
      precheck: { action: "firm-order", label: "Record firm order", disabled: false, reason: null } });
    vi.mocked(bindService.firmOrder).mockResolvedValue({ state: { ...data.binding, status: "FIRM_ORDER_RECEIVED" } });
    await render(data);
    await act(async () => button("Record firm order").click());
    await fill("Broker reference", "BROKER-42");
    await fill("L1 final ROL %", "9.8");
    await act(async () => button("Save firm order").click());
    expect(bindService.firmOrder).toHaveBeenCalledWith(data.draft.id, expect.objectContaining({
      brokerReference: "BROKER-42", ourLinePct: .4, layers: [{ layer: "L1", quotedRol: .098 }],
    }));
    expect(bindService.bind).not.toHaveBeenCalled();
  });

  it("offers an audited clipboard fallback when delegated Outlook drafts are unavailable", async () => {
    const data = preview();
    const state: BindState = { ...pendingState, status: "QUOTE_APPROVED", approvedTermsHash: "sha256:saved-terms" };
    vi.mocked(bindService.context).mockResolvedValue({ ...bindContext(), state,
      precheck: { action: "quote", label: "Send quote to broker", disabled: false, reason: null } });
    vi.mocked(bindService.quotePreview).mockResolvedValue({
      to: "broker@example.test", cc: "", subject: "Approved quote", body: "Approved snapshot text",
      termsHash: "sha256:saved-terms", graph: { available: false, reason: "No delegated Outlook token is available." }, state,
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.mocked(bindService.copyQuote).mockResolvedValue({ state: { ...state, status: "QUOTE_RELEASED" } });
    await render(data);
    await act(async () => button("Send quote to broker").click());
    expect(button("Create Outlook draft").disabled).toBe(true);
    await act(async () => button("Copy to clipboard").click());
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Approved snapshot text"));
    expect(bindService.copyQuote).toHaveBeenCalledWith(data.draft.id, expect.objectContaining({ termsHash: "sha256:saved-terms" }));
    expect(bindService.releaseQuote).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Quote copied");
  });

  it("refreshes the server action after changed firm-order terms require re-approval", async () => {
    vi.stubEnv("SHOW_BIND_STEPS", "true");
    const data = preview();
    const state: BindState = { ...pendingState, status: "FIRM_ORDER_RECEIVED" };
    const context: BindContext = { ...bindContext(), state,
      precheck: { action: "bind", label: "Bind (write line)", disabled: false, reason: null } };
    vi.mocked(bindService.context).mockResolvedValueOnce(context).mockResolvedValue({
      ...context, state: { ...state, reapprovalRequired: true },
      precheck: { action: "approval", label: "Send for re-approval", disabled: false, reason: null },
    });
    vi.mocked(bindService.bind).mockRejectedValue(new Error("Terms changed since approval \u2013 re-approval required"));
    await render(data);
    await act(async () => button("Bind (write line)").click());
    expect(bindService.bind).toHaveBeenCalledWith(data.draft.id, "sha256:saved-terms");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Terms changed since approval");
    expect(button("Send for re-approval").disabled).toBe(false);
    expect(bindService.request).not.toHaveBeenCalled();
  });

  it.each([
    ["QUOTE_RELEASED", "firm-order", "Record firm order"],
    ["FIRM_ORDER_RECEIVED", "bind", "Bind (write line)"],
  ] as const)("hides bind steps by default after %s", async (status, action, label) => {
    vi.stubEnv("SHOW_BIND_STEPS", undefined);
    const data = preview();
    data.binding = { ...pendingState, status };
    vi.mocked(bindService.context).mockResolvedValue({ ...bindContext(), state: data.binding,
      precheck: { action, label, disabled: false, reason: null } });
    await render(data);
    expect([...container.querySelectorAll("button")].some(item => /Record firm order|Bind \(write line\)/.test(item.textContent ?? ""))).toBe(false);
    expect(container.textContent).toContain("Demo complete.");
    expect(bindService.firmOrder).not.toHaveBeenCalled();
    expect(bindService.bind).not.toHaveBeenCalled();
  });
});
