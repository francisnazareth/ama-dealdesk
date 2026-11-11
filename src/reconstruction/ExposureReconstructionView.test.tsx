import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { treaties } from "../data";
import { demoUsers } from "../auth";
import { ExposureReconstructionView } from "./ExposureReconstructionView";
import { reconstructionService } from "./reconstructionService";
import type {
  EscalationResolutionAction,
  ExposureReconstructionResult,
  ReconstructionFinding,
} from "./types";

vi.mock("./reconstructionService", () => ({
  reconstructionService: { getResult: vi.fn(), resolveFinding: vi.fn() },
}));

const r1Title = "Broker-stated expiring exposure differs from bound records";

function finding(
  findingId: string,
  changes: Partial<ReconstructionFinding> = {},
): ReconstructionFinding {
  return {
    findingId, rule: "R1", category: "exposure", level: "programme",
    dimension: findingId, severity: "warning", title: r1Title,
    escalate: true, status: "OPEN", sourceRefs: [],
    ...changes,
  };
}

function initialResult(): ExposureReconstructionResult {
  return {
    id: "result-1", resultId: "result-1", resultVersion: 1, requestId: "request",
    treatyId: treaties[0].id, underwritingYear: 2027,
    status: "AWAITING_UNDERWRITER_REVIEW", createdAt: "2026-11-09T19:00:00Z",
    summary: {
      currency: "EUR", currentTiv: 110, priorBoundTiv: 100, deltaPct: 0.1,
      findingCount: 5, escalationCount: 4, openEscalationCount: 3,
    },
    findings: [
      finding("r1-open-1"),
      finding("r1-open-2", { severity: "critical" }),
      finding("r1-reviewed", { status: "ACCEPTED" }),
      finding("r1-info", { status: "INFORMATIONAL", escalate: false }),
      finding("r2-open", { rule: "R2", title: "Current exposure differs from prior bound exposure" }),
    ],
    actions: [], auditEvents: [],
  };
}

function resolvedResult(
  current: ExposureReconstructionResult,
  findingId: string,
  action: EscalationResolutionAction,
): ExposureReconstructionResult {
  const findings = current.findings.map((item) =>
    item.findingId === findingId ? { ...item, status: action } : item,
  );
  const openCount = findings.filter((item) =>
    item.escalate && (item.status === "OPEN" || item.status === "QUERY_BROKER"),
  ).length;
  const version = current.resultVersion + 1;
  return {
    ...current, id: `result-${version}`, resultId: `result-${version}`,
    resultVersion: version,
    status: openCount ? "AWAITING_UNDERWRITER_REVIEW" : "READY_FOR_PRICING",
    summary: { ...current.summary, openEscalationCount: openCount },
    findings,
  };
}

describe("reconstruction checkbox review", () => {
  let container: HTMLDivElement;
  let root: Root;
  let current: ExposureReconstructionResult;
  const ready = vi.fn();

  function button(text: string, scope: ParentNode = container) {
    const match = [...scope.querySelectorAll("button")]
      .find((item) => item.textContent?.includes(text));
    if (!match) throw new Error(`Button not found: ${text}`);
    return match;
  }

  function selectAll() {
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Select all open findings"]',
    );
    if (!input) throw new Error("Select all checkbox is missing.");
    return input;
  }

  async function checkFinding(findingId: string) {
    const input = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
      .find((item) => item.getAttribute("aria-label")?.endsWith(` · ${findingId}`));
    if (!input) throw new Error(`Finding checkbox is missing: ${findingId}`);
    await act(async () => input.click());
  }

  async function enterComment(value: string) {
    const textarea = container.querySelector("textarea");
    if (!textarea) throw new Error("Review comment is missing.");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      if (!setter) throw new Error("Textarea value setter is missing.");
      setter.call(textarea, value);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  beforeEach(async () => {
    vi.resetAllMocks();
    current = initialResult();
    vi.mocked(reconstructionService.getResult).mockResolvedValue(current);
    vi.mocked(reconstructionService.resolveFinding).mockImplementation(async (_id, findingId, action) => {
      current = resolvedResult(current, findingId, action);
      return current;
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(
      <ExposureReconstructionView
        treaty={treaties[0]} user={demoUsers[0]}
        onOpenTimeline={vi.fn()} onReadyForPricing={ready}
      />,
    ));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("selects only open escalations, supports partial selection, select all and deselect all", async () => {
    expect(button("Continue to Technical Pricing").disabled).toBe(true);
    expect(container.querySelectorAll('.finding-row input[type="checkbox"]')).toHaveLength(3);
    expect(button("Review selected").disabled).toBe(true);
    expect(selectAll().checked).toBe(false);
    expect(selectAll().indeterminate).toBe(false);
    await checkFinding("r1-open-1");
    expect(selectAll().indeterminate).toBe(true);
    expect(container.textContent).toContain("1 of 3 selected");
    await act(async () => selectAll().click());
    expect(selectAll().checked).toBe(true);
    expect(selectAll().indeterminate).toBe(false);
    expect(container.textContent).toContain("3 of 3 selected");
    await act(async () => selectAll().click());
    expect(container.textContent).toContain("0 of 3 selected");
    expect(button("Review selected").disabled).toBe(true);
    await checkFinding("r1-open-1");
    await checkFinding("r1-open-1");
    expect(container.textContent).toContain("0 of 3 selected");
  });

  it("offers an explicit next step when a completed review is reopened without recording another decision", async () => {
    for (const id of ["r1-open-1", "r1-open-2", "r2-open"]) {
      current = resolvedResult(current, id, "ACCEPTED");
    }
    vi.mocked(reconstructionService.getResult).mockResolvedValue(current);
    await act(async () => root.render(
      <ExposureReconstructionView
        key="reopened" treaty={treaties[0]} user={demoUsers[0]}
        onOpenTimeline={vi.fn()} onReadyForPricing={ready}
      />,
    ));
    expect(container.textContent).toContain("Step 2 complete");
    const next = button("Continue to Technical Pricing");
    expect(next.disabled).toBe(false);
    expect(ready).not.toHaveBeenCalled();
    expect(reconstructionService.resolveFinding).not.toHaveBeenCalled();
    await act(async () => next.click());
    expect(ready).toHaveBeenCalledOnce();
    expect(reconstructionService.resolveFinding).not.toHaveBeenCalled();
  });

  it("does not allow a ready status to bypass an outstanding broker query", async () => {
    current = {
      ...current, status: "READY_FOR_PRICING",
      summary: { ...current.summary, openEscalationCount: 0 },
      findings: [finding("query", { status: "QUERY_BROKER" })],
    };
    vi.mocked(reconstructionService.getResult).mockResolvedValue(current);
    await act(async () => button("Refresh").click());
    expect(button("Continue to Technical Pricing").disabled).toBe(true);
    expect(container.textContent).toContain("1 open finding needs review before Step 3.");
    expect(ready).not.toHaveBeenCalled();
  });

  it.each(["BLOCKED", "BLOCKED_MISSING_PRIOR_DATA"] as const)(
    "keeps continuation disabled for %s even with no open findings",
    async (status) => {
      current = {
        ...current, status, findings: [],
        summary: { ...current.summary, openEscalationCount: 0 },
        blockedReason: "Prior bound records are missing.",
      };
      vi.mocked(reconstructionService.getResult).mockResolvedValue(current);
      await act(async () => button("Refresh").click());
      expect(button("Continue to Technical Pricing").disabled).toBe(true);
      expect(container.textContent).toContain("Prior bound records are missing.");
      expect(ready).not.toHaveBeenCalled();
    },
  );

  it("includes all severities in select all and discloses hidden selections", async () => {
    await act(async () => button("critical").click());
    await act(async () => selectAll().click());
    expect(container.textContent).toContain("3 of 3 selected · 2 hidden by severity filter");
    await act(async () => button("Review selected").click());
    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog?.parentElement?.classList.contains("finding-review-backdrop")).toBe(true);
    expect(dialog?.querySelectorAll(".resolution-group-list > div")).toHaveLength(3);
    expect(dialog?.textContent).toContain("r1-open-1");
    expect(dialog?.textContent).toContain("r1-open-2");
    expect(dialog?.textContent).toContain("r2-open");
    expect(dialog?.textContent).not.toContain("r1-reviewed");
    expect(dialog?.textContent).not.toContain("r1-info");
    expect(button("Approve selected").disabled).toBe(true);
    await enterComment("   ");
    expect(button("Approve selected").disabled).toBe(true);
  });

  it("applies one comment to checked findings across rules and leaves unchecked findings alone", async () => {
    await checkFinding("r1-open-1");
    await checkFinding("r2-open");
    await act(async () => button("Review selected").click());
    await enterComment("  Bound records verified against the broker schedule.  ");
    await act(async () => button("Approve selected").click());
    expect(reconstructionService.resolveFinding).toHaveBeenNthCalledWith(
      1, "result-1", "r1-open-1", "ACCEPTED", "Bound records verified against the broker schedule.",
    );
    expect(reconstructionService.resolveFinding).toHaveBeenNthCalledWith(
      2, "result-2", "r2-open", "ACCEPTED", "Bound records verified against the broker schedule.",
    );
    expect(reconstructionService.resolveFinding).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(current.findings.find((item) => item.findingId === "r1-open-2")?.status).toBe("OPEN");
    expect(container.textContent).toContain("0 of 1 selected");
    expect(ready).not.toHaveBeenCalled();
    await checkFinding("r1-open-2");
    await act(async () => button("Review selected").click());
    expect(container.querySelector("textarea")?.value).toBe("");
    await enterComment("Remaining comparison accepted.");
    await act(async () => button("Approve finding").click());
    expect(ready).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".finding-selection-actions")).toBeNull();
  });

  it("retains only failed and unattempted findings for retry after a partial failure", async () => {
    vi.mocked(reconstructionService.resolveFinding)
      .mockImplementationOnce(async (_id, findingId, action) => {
        current = resolvedResult(current, findingId, action);
        return current;
      })
      .mockRejectedValueOnce(new Error("Resolution service unavailable."));
    await act(async () => selectAll().click());
    await act(async () => button("Review selected").click());
    await enterComment("Evidence reviewed.");
    await act(async () => button("Approve selected").click());
    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("1 of 3 findings were updated.");
    expect(dialog?.textContent).toContain("Resolution service unavailable.");
    expect(dialog?.querySelectorAll(".resolution-group-list > div")).toHaveLength(2);
    expect(container.textContent).toContain("2 of 2 selected");
    expect(container.querySelector("textarea")?.value).toBe("Evidence reviewed.");
    expect(ready).not.toHaveBeenCalled();
    await act(async () => button("Approve selected").click());
    expect(reconstructionService.resolveFinding).toHaveBeenNthCalledWith(
      3, "result-2", "r1-open-2", "ACCEPTED", "Evidence reviewed.",
    );
    expect(reconstructionService.resolveFinding).toHaveBeenCalledTimes(4);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("keeps queried findings open and clears cancelled comments before an individual review", async () => {
    await checkFinding("r1-open-1");
    await checkFinding("r1-open-2");
    await act(async () => button("Review selected").click());
    await enterComment("Please confirm these discrepancies.");
    await act(async () => button("Query broker").click());
    expect(reconstructionService.resolveFinding).toHaveBeenCalledTimes(2);
    expect(current.findings.filter((item) => item.status === "QUERY_BROKER")).toHaveLength(2);
    expect(container.textContent).toContain("0 of 3 selected");
    expect(ready).not.toHaveBeenCalled();
    await act(async () => selectAll().click());
    await act(async () => button("Review selected").click());
    await enterComment("Unsubmitted comment.");
    await act(async () => button("Cancel", container.querySelector('[role="dialog"]')!).click());
    const row = container.querySelector(".finding-row:not(.finding-head)");
    await act(async () => button("Review", row!).click());
    expect(container.querySelector("textarea")?.value).toBe("");
    expect(container.querySelector(".resolution-group-list")).toBeNull();
  });

  it("allows overriding selected findings using the same mandatory comment", async () => {
    await checkFinding("r1-open-1");
    await checkFinding("r2-open");
    await act(async () => button("Review selected").click());
    await enterComment("Override supported by verified evidence.");
    await act(async () => button("Override selected").click());
    expect(reconstructionService.resolveFinding).toHaveBeenNthCalledWith(
      1, "result-1", "r1-open-1", "OVERRIDDEN", "Override supported by verified evidence.",
    );
    expect(reconstructionService.resolveFinding).toHaveBeenNthCalledWith(
      2, "result-2", "r2-open", "OVERRIDDEN", "Override supported by verified evidence.",
    );
  });
});
