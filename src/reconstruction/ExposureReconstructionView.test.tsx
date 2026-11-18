import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { treaties } from "../data";
import { demoUsers } from "../auth";
import { ExposureReconstructionView } from "./ExposureReconstructionView";
import { reconstructionService } from "./reconstructionService";
import { reviewService } from "../review/reviewService";
import type { ValueProvenance } from "../../contracts/generated/typescript/v1_14_0/review_evidence";
import type { ExposureReconstructionResult, ReconstructionFinding } from "./types";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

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
    vi.mocked(reconstructionService.reviewFindings).mockImplementation(async (_id, ids) => {
      current = { ...current, findings: current.findings.map(finding =>
        !ids.includes(finding.findingId) || ["growth", "loss"].includes(finding.findingId) ? finding : { ...finding, status: "NOTED" }) };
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

  it("links modelled loss values to the immutable artifact and original finding index after sorting", async () => {
    const source = vi.spyOn(reviewService, "provenance").mockRejectedValue(new Error("Snapshot unavailable"));
    try {
      const currentValue = container.querySelectorAll<HTMLButtonElement>('[data-finding-id="loss"] .finding-comparison .value-source')[1];
      await act(async () => currentValue.click());
      expect(source).toHaveBeenCalledWith(treaties[0].id,
        { artifactId: "result-1", path: "/findings/2/current" }, expect.any(AbortSignal));
      expect(document.querySelector(".provenance-panel [role='alert']")?.textContent).toContain("Snapshot unavailable");
    } finally { source.mockRestore(); }
  });

  it.each([
    { findingId: "growth", index: 1, description: "exposure segment" },
    { findingId: "loss", index: 2, description: "modelled 1-in-100" },
  ])("opens captured prior/current/delta for $description without inferring missing provenance", async ({ findingId, index }) => {
    const source = vi.spyOn(reviewService, "provenance").mockImplementation(async (_referenceId, target): Promise<ValueProvenance> => ({
      schemaVersion: "1.14.0", valueId: "captured-value", treatyId: current.treatyId, runId: "run-1", artifactId: current.resultId,
      path: "path" in target ? target.path : "", label: "Stored value", value: 0, unit: null,
      sourceType: null, sourceStatus: "NOT_CAPTURED", source: {},
      producedBy: { name: null, autonomyLevel: null },
      model: { kind: "NOT_CAPTURED", deployment: null, version: null, promptVersion: null },
      confidence: null, producedAt: null, human: null,
    }));
    try {
      const row = container.querySelector(`[data-finding-id="${findingId}"]`)!;
      if (findingId === "loss") expect(row.textContent).toContain("1-in-100 OEP");
      const links = [...row.querySelectorAll<HTMLButtonElement>(".finding-comparison .value-source, .finding-delta .value-source")];
      expect(links).toHaveLength(3);
      for (const [position, field] of ["baseline", "current", "deltaPct"].entries()) {
        await act(async () => links[position].click());
        expect(source).toHaveBeenLastCalledWith(treaties[0].id,
          { artifactId: "result-1", path: `/findings/${index}/${field}` }, expect.any(AbortSignal));
        const panel = document.querySelector(".provenance-panel")!;
        const text = (label: string) => [...panel.querySelectorAll("dt")]
          .find(item => item.textContent === label)?.nextElementSibling?.textContent;
        expect(text("Actual value")).toBe("0");
        for (const label of ["Source type", "Source file", "Location", "Produced by", "Engine", "Executed model"]) {
          expect(text(label)).toBe("Source not captured");
        }
        await act(async () => panel.querySelector<HTMLButtonElement>('[aria-label="Close provenance"]')!.click());
      }
    } finally { source.mockRestore(); }
  });

  it("selects filtered warnings, requires a bulk reason, highlights and pins exactly two skipped rows with a toast", async () => {
    await act(async () => button("warning").click());
    await act(async () => input("Select all findings").click());
    expect(container.querySelectorAll('.finding-row input[type="checkbox"]:checked')).toHaveLength(4);
    expect(button("Apply to selected").disabled).toBe(true);
    await change(input("Bulk decision reason"), "Documents reviewed against the bound records.");
    await act(async () => button("Apply to selected").click());
    expect(reconstructionService.reviewFindings).toHaveBeenCalledWith(
      "result-1", ["normal", "growth", "loss", "layer"], "NOTED", "Documents reviewed against the bound records.",
    );
    expect(container.querySelector('[role="status"]')?.textContent).toBe("2 findings need an individual decision");
    expect(container.querySelectorAll(".finding-held")).toHaveLength(2);
    const rows = [...container.querySelectorAll(".finding-row:not(.finding-head)")];
    expect(rows.slice(0, 2).map(row => row.getAttribute("data-finding-id"))).toEqual(["loss", "growth"]);
    expect(rows[0].textContent).toContain("individual decision");
    expect(ready).not.toHaveBeenCalled();
  });

  it("selects only the filtered rows, while All selects every severity and other selections are preserved", async () => {
    current.findings.push(finding("critical", { severity: "critical" }));
    await act(async () => button("Refresh").click());
    await act(async () => button("info").click());
    await act(async () => container.querySelector<HTMLInputElement>('[data-finding-id="info"] input[type="checkbox"]')!.click());
    await act(async () => button("warning").click());
    expect(input("Select all findings")).toHaveProperty("indeterminate", false);
    expect(input("Select all findings")).toHaveProperty("checked", false);
    await act(async () => input("Select all findings").click());
    expect(input("Select all findings")).toHaveProperty("checked", true);
    expect(container.textContent).toContain("5 selected · 1 hidden by filters");
    await act(async () => input("Select all findings").click());
    expect(container.textContent).toContain("1 selected");
    await act(async () => button("all").click());
    expect(input("Select all findings")).toHaveProperty("indeterminate", true);
    await act(async () => input("Select all findings").click());
    expect(container.querySelectorAll('.finding-row input[type="checkbox"]:checked')).toHaveLength(6);
    await act(async () => input("Select all findings").click());
    expect(container.querySelectorAll('.finding-row input[type="checkbox"]:checked')).toHaveLength(0);
  });

  it("limits select all to the status filter and disables it when no rows match", async () => {
    current.findings[0].status = "NOTED";
    await act(async () => button("Refresh").click());
    await change(input("Filter findings by status"), "decided");
    await act(async () => input("Select all findings").click());
    expect(container.querySelector<HTMLInputElement>('[data-finding-id="normal"] input[type="checkbox"]')?.checked).toBe(true);
    expect(container.textContent).toContain("1 selected");
    await act(async () => button("info").click());
    expect(input("Select all findings")).toHaveProperty("disabled", true);
    expect(input("Select all findings")).toHaveProperty("checked", false);
    expect(container.textContent).toContain("1 selected · 1 hidden by filters");
  });

  function findingIds() {
    return [...container.querySelectorAll("[data-finding-id]")].map(row => row.getAttribute("data-finding-id"));
  }

  it("sorts severity in both directions instead of retaining the default priority pins", async () => {
    current.findings.push(finding("critical", { severity: "critical" }));
    await act(async () => button("Refresh").click());
    expect(findingIds()[0]).toBe("loss");
    await act(async () => button("Severity").click());
    expect(findingIds()[0]).toBe("info");
    expect(findingIds().at(-1)).toBe("critical");
    expect(button("Severity").parentElement?.getAttribute("aria-sort")).toBe("ascending");
    await act(async () => button("Severity").click());
    expect(findingIds()[0]).toBe("critical");
    expect(findingIds().at(-1)).toBe("info");
    expect(button("Severity").parentElement?.getAttribute("aria-sort")).toBe("descending");
  });

  it("sorts by the displayed segment, including account names, and preserves selection", async () => {
    current = { ...current, findings: [
      finding("zurich", { region: "Zurich" }),
      finding("basel", { region: "Basel" }),
      finding("account", { region: "Zurich", accountName: "Alpha account" }),
    ] };
    await act(async () => button("Refresh").click());
    await act(async () => input("Select all findings").click());
    expect(container.querySelectorAll('.finding-row input[type="checkbox"]:checked')).toHaveLength(3);
    await act(async () => button("Segment").click());
    expect(findingIds()).toEqual(["account", "basel", "zurich"]);
    await act(async () => button("Segment").click());
    expect(findingIds()).toEqual(["zurich", "basel", "account"]);
    expect(container.querySelectorAll('.finding-row input[type="checkbox"]:checked')).toHaveLength(3);
    expect(reconstructionService.reviewFindings).not.toHaveBeenCalled();
  });

  it("sorts signed Delta percentages numerically, keeps missing values last, and retains sorting through filters", async () => {
    current.findings[0].deltaPct = .09;
    current.findings[2].deltaPct = .1307;
    current.findings[3].deltaPct = null;
    current.findings[4].deltaPct = -.2;
    await act(async () => button("Refresh").click());
    await act(async () => button("Delta").click());
    expect(findingIds()).toEqual(["info", "normal", "loss", "growth", "layer"]);
    await act(async () => button("Delta").click());
    expect(findingIds()).toEqual(["growth", "loss", "normal", "info", "layer"]);
    await act(async () => button("warning").click());
    expect(findingIds()).toEqual(["growth", "loss", "normal", "layer"]);
    await act(async () => button("Severity").click());
    expect(button("Severity").parentElement?.getAttribute("aria-sort")).toBe("ascending");
    expect(button("Delta").parentElement?.hasAttribute("aria-sort")).toBe(false);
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
