import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Simulate } from "react-dom/test-utils";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalsView } from "./ApprovalsView";
import { bindService } from "./bindService";
import type { BindApproval, BindState, BindUser } from "./types";
import type { ContractPreviewData, TermsDraft } from "../terms/types";

vi.mock("./bindService", () => ({ bindService: { pending: vi.fn(), approval: vi.fn(), decide: vi.fn() } }));
vi.mock("../terms/ContractDocument", () => ({ ContractDocument: () => <article>Saved contract wording</article> }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const user: BindUser = { userId: "requester", displayName: "Actual requester", upn: "requester@example.test", roles: ["Underwriter"] };
const senior: BindUser = { userId: "reviewer", displayName: "Actual reviewer", upn: "reviewer@example.test", roles: ["SeniorUnderwriter"] };
const requestedAt = "2026-11-17T10:00:00Z";
const state: BindState = { id: "bind-request", partitionKey: "treaty", revision: 2, status: "QUOTE_APPROVED",
  approvedTermsHash: "sha256:snapshot", quoteRelease: null, firmOrder: null, boundBy: null, boundAt: null, reapprovalRequired: false,
  currentApprovalId: "bind-request-approval-1", requestedBy: user, requestedAt,
  decision: { action: "APPROVE", decidedBy: senior, decidedAt: "2026-11-17T11:00:00Z", comment: "Independent review." } };

describe("Senior Underwriter approval inbox", () => {
  let container: HTMLDivElement, root: Root;
  const draft: TermsDraft = JSON.parse(readFileSync(resolve("terms-drafting-seed", "97_expected_terms_draft.json"), "utf8"));
  const preview: ContractPreviewData = {
    draft, letterhead: { name: "Example Re", legalName: "Example Re AG", addressLines: [], logoPath: null },
    schedule: { contractType: null, programmeName: null, underwritingYear: 2027, reinsured: "Example Cedent",
      inception: "2027-01-01", expiry: "2027-12-31", basis: "Losses occurring", territory: null, perils: null, currency: "EUR", interest: null },
    layers: [], premium: { ...draft.premium, minimumAndDepositPct: .9, brokeragePct: null, instalments: null, paymentTerms: null, adjustment: null },
    clauses: [], reviews: [], deviations: [], preparedBy: "Atlas", underwriters: [], generatedAt: requestedAt, approved: false,
  };
  const approval: BindApproval = {
    id: "bind-request-approval-1", partitionKey: "treaty", treatyId: "TREATY-1", stateId: "bind-request",
    termsHash: "sha256:snapshot", status: "PENDING", requestedBy: user, requestedAt,
    assignedApprover: { role: "SeniorUnderwriter", displayName: "Configured routing name", upn: senior.upn },
    breaches: [{ type: "LINE_EXPOSURE", actual: 78_000_000, limit: 50_000_000, message: "Line above authority" }],
    decision: null,
    snapshot: { draft, preview, treaty: { treatyId: "TREATY-1", umr: "UMR-1", cedent: "Example Cedent", broker: "Example Broker", programmeName: "Renewal programme" },
      participation: { ourLinePct: .4, placementRole: "Follow", decidedBy: user, decidedAt: requestedAt },
      metrics: { ourLinePct: .4, exposureEur: 78_000_000, premiumShareEur: 5_913_000,
        layers: [{ layer: "L1", limit: 195_000_000, quotedRol: .0948, technicalRol: .1, quotedPremium: 18_486_000, adequacy: .948 }] },
    },
  };
  beforeEach(() => {
    vi.resetAllMocks();
    window.history.replaceState({}, "", "/approvals");
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    vi.mocked(bindService.pending).mockResolvedValue({ approvals: [approval], continuation: null });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    window.history.replaceState({}, "", "/");
  });
  const button = (label: string) => {
    const result = [...container.querySelectorAll("button")].find(item => item.textContent === label);
    if (!result) throw new Error(`Missing ${label}`);
    return result;
  };

  it("shows actual requester, saved metrics and a read-only link; requires a comment and prevents double submission", async () => {
    await act(async () => root.render(<ApprovalsView />));
    expect(container.textContent).toContain("Actual requester");
    expect(container.textContent).toContain("requester@example.test");
    expect(container.textContent).toContain("€78,000,000");
    expect(container.textContent).toContain("0.948");
    expect(container.querySelector("a[target='_blank']")?.getAttribute("href")).toBe("/approvals?preview=bind-request-approval-1&partitionKey=treaty");
    expect(button("Approve").disabled).toBe(true);
    expect(button("Reject").disabled).toBe(true);
    expect(container.querySelectorAll(".contract-edit-control")).toHaveLength(0);
    const field = container.querySelector("textarea")!;
    await act(async () => { field.value = "  Independent review.  "; Simulate.change(field); });
    let finish!: (value: Awaited<ReturnType<typeof bindService.decide>>) => void;
    vi.mocked(bindService.decide).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await act(async () => { button("Approve").click(); button("Approve").click(); });
    expect(bindService.decide).toHaveBeenCalledOnce();
    expect(bindService.decide).toHaveBeenCalledWith(approval.id, approval.partitionKey, "APPROVE", "Independent review.");
    expect(button("Reject").disabled).toBe(true);
    vi.mocked(bindService.pending).mockResolvedValue({ approvals: [], continuation: null });
    await act(async () => finish({ state, approval: { ...approval, status: "APPROVED", decision: state.decision } }));
    expect(container.textContent).toContain("The quote is approved, not bound");
    expect(container.textContent).toContain("No requests awaiting your approval");
  });

  it("keeps a failed rejection visible with the comment and displays the server error", async () => {
    vi.mocked(bindService.decide).mockRejectedValue(new Error("The terms changed. Refresh."));
    await act(async () => root.render(<ApprovalsView />));
    const field = container.querySelector("textarea")!;
    await act(async () => { field.value = "Revise pricing."; Simulate.change(field); });
    await act(async () => button("Reject").click());
    expect(bindService.decide).toHaveBeenCalledWith(approval.id, approval.partitionKey, "REJECT", "Revise pricing.");
    expect(container.querySelector("[role='alert']")?.textContent).toBe("The terms changed. Refresh.");
    expect(field.value).toBe("Revise pricing.");
    expect(button("Reject").disabled).toBe(false);
  });

  it.each(["ACCEPT_BROKER_TERMS", "COUNTER_OFFER"])("shows the captured %s decision, reason, all breaches and layer comparison", async decision => {
    const quote = structuredClone(approval);
    quote.snapshot.draft.layers = [{ ...draft.layers[0], layer: "L1", underwriterAction: decision,
      reason: "Reviewed the captured exposure growth." }];
    quote.breaches.push({ type: "PRICING_ADEQUACY", layer: "L1", actual: .948, limit: .95, message: "Quoted/technical below 0.95" });
    vi.mocked(bindService.pending).mockResolvedValue({ approvals: [quote], continuation: null });
    await act(async () => root.render(<ApprovalsView />));
    const table = container.querySelector(".bind-layer-table")!.textContent;
    expect(table).toContain(decision === "ACCEPT_BROKER_TERMS" ? "Accepted broker's rate" : "Counter-offer");
    expect(table).toContain("Reviewed the captured exposure growth.");
    expect(table).toContain("9.48%");
    expect(table).toContain("10.00%");
    expect(container.querySelectorAll(".bind-breaches li")).toHaveLength(2);
    expect(container.textContent).toContain("Line above authority");
    expect(container.textContent).toContain("Quoted/technical below 0.95");
  });

  it("opens only the saved read-only snapshot and identifies a void approval", async () => {
    window.history.replaceState({}, "", "/approvals?preview=bind-request-approval-1&partitionKey=treaty");
    vi.mocked(bindService.approval).mockResolvedValue({ approval: { ...approval, status: "VOID" }, state: { ...state, status: "DRAFT" }, preview });
    await act(async () => root.render(<ApprovalsView />));
    expect(bindService.approval).toHaveBeenCalledWith(approval.id, approval.partitionKey);
    expect(bindService.pending).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Saved contract wording");
    expect(container.textContent).toContain("Saved approval snapshot · VOID");
    expect(container.querySelector("textarea")).toBeNull();
    expect([...container.querySelectorAll("button")].some(item => item.textContent === "Approve")).toBe(false);
  });
});
