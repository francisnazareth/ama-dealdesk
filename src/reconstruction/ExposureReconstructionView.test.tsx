import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { treaties } from "../data";
import { demoUsers } from "../auth";
import { ExposureReconstructionView } from "./ExposureReconstructionView";
import { reconstructionService } from "./reconstructionService";
import type { ExposureReconstructionResult, ReconstructionFinding } from "./types";

vi.mock("./reconstructionService", () => ({
  reconstructionService: { getResult: vi.fn(), resolveFinding: vi.fn(), reviewFindings: vi.fn(), confirmBasis: vi.fn() },
}));
function finding(id: string, changes: Partial<ReconstructionFinding> = {}): ReconstructionFinding {
  return {
    findingId: id, rule: "R2", category: "exposure", level: "region", region: "Region",
    lineOfBusiness: "property", severity: "warning", title: "Exposure changed",
    baseline: 100, current: 110, deltaPct: .1, escalate: true, status: "OPEN", sourceRefs: [],
    ...changes,
  };
}
function fixture(): ExposureReconstructionResult {
  return {
    id: "result-1", resultId: "result-1", resultVersion: 1, requestId: "request",
    treatyId: treaties[0].id, underwritingYear: 2027, status: "AWAITING_UNDERWRITER_REVIEW",
    createdAt: "2026-11-16T15:00:00Z",
    summary: { currency: "EUR", currentTiv: 110, priorBoundTiv: 100, brokerStatedPriorTiv: 105,
      deltaPct: .1, findingCount: 5, escalationCount: 4, openEscalationCount: 4 },
    findings: [
      finding("normal", { rule: "R1", bound: 100, brokerStated: 105 }),
      finding("growth", { deltaPct: .3712, region: "Lower Saxony", lineOfBusiness: "greenhouses" }),
      finding("loss", { rule: "R4", metric: "1-in-100 OEP", detail: "Modelled loss growth outpaces TIV growth" }),
      finding("layer", { rule: "R6", baseline: null, current: null }),
      finding("info", { severity: "info", escalate: false }),
    ],
    reviewConfig: { bulkNoteMaxGrowthPct: 30, modelWeights: { modelA: 50, modelB: 50 } },
    actions: [], auditEvents: [],
  };
}
describe("reconstruction finding decisions and exposure basis", () => {
  let container: HTMLDivElement;
  let root: Root;
  let current: ExposureReconstructionResult;
  const ready = vi.fn();
  function button(text: string) {
    const value = [...container.querySelectorAll("button")].find(button => button.textContent?.includes(text));
    if (!value) throw new Error(`Missing button ${text}`);
    return value;
  }
  function input(label: string) {
    const value = container.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`);
    if (!value) throw new Error(`Missing field ${label}`);
    return value;
  }
  async function change(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
    await act(async () => {
      const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype
        : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
      element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
    });
  }
  beforeEach(async () => {
    vi.resetAllMocks();
    current = fixture();
    vi.mocked(reconstructionService.getResult).mockImplementation(async () => current);
    vi.mocked(reconstructionService.resolveFinding).mockImplementation(async (_id, id, status) => {
      current = { ...current, findings: current.findings.map(finding => finding.findingId === id ? { ...finding, status } : finding) };
      return current;
    });
    vi.mocked(reconstructionService.reviewFindings).mockImplementation(async () => {
      current = { ...current, findings: current.findings.map(finding =>
        ["growth", "loss"].includes(finding.findingId) ? finding : { ...finding, status: "NOTED" }) };
      return { result: current, heldBack: [
        { findingId: "loss", reason: "Loss growth outpaces TIV growth; an individual decision is required." },
        { findingId: "growth", reason: "Exposure growth exceeds the 30% bulk-note limit; an individual decision is required." },
      ] };
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(<ExposureReconstructionView treaty={treaties[0]} user={demoUsers[0]}
      onOpenTimeline={vi.fn()} onReadyForPricing={ready} />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("shows segments, R4 metrics, missing-value explanations and a disabled confirmation for open warnings", () => {
    expect(container.textContent).toContain("Lower Saxony · greenhouses");
    expect(container.textContent).toContain("1-in-100 OEP");
    expect(container.querySelector('[data-finding-id="layer"] [title*="before value"]')?.textContent).toBe("n/a");
    expect(container.querySelector('[data-finding-id="normal"] .finding-comparison')?.textContent).not.toContain("n/a");
    expect(container.textContent).not.toContain("— → —");
    expect(button("Confirm and continue").disabled).toBe(true);
    expect(button("Confirm and continue").parentElement?.title).toContain("4 warning or critical");
    expect(container.textContent).not.toContain("Step 2 complete");
  });

  it("selects all, requires a bulk reason, highlights and pins exactly two skipped rows with a toast", async () => {
    await act(async () => input("Select all findings").click());
    expect(container.querySelectorAll('.finding-row input[type="checkbox"]:checked')).toHaveLength(5);
    expect(button("Apply to selected").disabled).toBe(true);
    await change(input("Bulk decision reason"), "Documents reviewed against the bound records.");
    await act(async () => button("Apply to selected").click());
    expect(reconstructionService.reviewFindings).toHaveBeenCalledWith(
      "result-1", ["normal", "growth", "loss", "layer", "info"], "NOTED", "Documents reviewed against the bound records.",
    );
    expect(container.querySelector('[role="status"]')?.textContent).toBe("2 findings need an individual decision");
    expect(container.querySelectorAll(".finding-held")).toHaveLength(2);
    const rows = [...container.querySelectorAll(".finding-row:not(.finding-head)")];
    expect(rows.slice(0, 2).map(row => row.getAttribute("data-finding-id"))).toEqual(["loss", "growth"]);
    expect(rows[0].textContent).toContain("individual decision");
    expect(ready).not.toHaveBeenCalled();
  });

  it("saves an individual status only with a valid reason, using Enter", async () => {
    await change(input("Status for loss"), "LOAD_IN_PRICING");
    expect(button("Save").disabled).toBe(true);
    await change(input("Reason for loss"), "Use a cautious pricing allowance.");
    await act(async () => input("Reason for loss").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(reconstructionService.resolveFinding).toHaveBeenCalledWith("result-1", "loss", "LOAD_IN_PRICING", "Use a cautious pricing allowance.");
    expect(container.querySelector('[aria-label="Loading for loss"]')).not.toBeNull();
    expect(ready).not.toHaveBeenCalled();
  });

  it("allows Noted on Info without a reason", async () => {
    await change(input("Status for info"), "NOTED");
    expect(button("Save").disabled).toBe(false);
    await act(async () => button("Save").click());
    expect(reconstructionService.resolveFinding).toHaveBeenCalledWith("result-1", "info", "NOTED", "");
  });

  it("keeps severity and Open/Decided filters working", async () => {
    current.findings[0].status = "NOTED";
    await act(async () => button("Refresh").click());
    await change(input("Filter findings by status"), "decided");
    expect(container.querySelectorAll(".finding-row:not(.finding-head)")).toHaveLength(1);
    await change(input("Filter findings by status"), "open");
    await act(async () => button("info").click());
    expect(container.querySelectorAll(".finding-row:not(.finding-head)")).toHaveLength(1);
    expect(container.querySelector('[data-finding-id="info"]')).not.toBeNull();
  });

  it("requires explicit basis confirmation, sending weights and loadings before marking Step 2 complete", async () => {
    current = { ...current, findings: current.findings.map(finding => ({
      ...finding, status: finding.findingId === "loss" ? "LOAD_IN_PRICING" : "NOTED",
    })), summary: { ...current.summary, openEscalationCount: 0 } };
    vi.mocked(reconstructionService.confirmBasis).mockImplementation(async (_id, basis) => {
      current = { ...current, status: "READY_FOR_PRICING", exposureBasis: {
        ...basis, baselineTiv: 100, currentTiv: 110,
        actor: { userId: "authenticated", email: "reviewer@alpenkreuz.ch" }, confirmedAt: "2026-11-16T15:00:00Z",
      } };
      return current;
    });
    await act(async () => button("Refresh").click());
    expect(container.textContent).not.toContain("Step 2 complete");
    const numberInputs = container.querySelectorAll<HTMLInputElement>('fieldset:not(.exposure-finding-loadings) input');
    await change(numberInputs[0], "75");
    await change(numberInputs[1], "25");
    await change(input("Loading for loss"), "3");
    await change(container.querySelector<HTMLTextAreaElement>(".exposure-basis-reason textarea")!, "Use bound records and the reviewed model view.");
    expect(button("Confirm and continue").disabled).toBe(false);
    await act(async () => button("Confirm and continue").click());
    expect(reconstructionService.confirmBasis).toHaveBeenCalledWith("result-1", {
      baseline: "BOUND_RECORDS", modelWeights: { modelA: 75, modelB: 25 },
      loadings: [{ findingId: "loss", percentage: 3 }], reason: "Use bound records and the reviewed model view.",
    });
    expect(container.textContent).toContain("Step 2 complete");
    expect(ready).toHaveBeenCalledOnce();
  });
});
