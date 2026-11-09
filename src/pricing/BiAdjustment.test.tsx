import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoUsers } from "../auth";
import { treaties } from "../data";
import { TechnicalPricingView } from "./TechnicalPricingView";
import { pricingService } from "./pricingService";
import type { BiAdjustmentReview, UnpricedTechnicalPricingResult } from "./types";

vi.mock("./pricingService", () => ({
  pricingService: {
    getResult: vi.fn(), getBiAdjustment: vi.fn(), approveBiAdjustment: vi.fn(),
  },
}));

const blocked: UnpricedTechnicalPricingResult = {
  id: "blocked", docType: "TechnicalPricingResult", partitionKey: "test",
  resultId: "blocked", resultVersion: 1, treatyId: treaties[0].id,
  requestId: "request", correlationId: "test", status: "BLOCKED_PRECONDITION",
  engineVersion: "1.0.0", assumptionsVersion: "2027.1",
  blockedReasons: ["Vendor B excluded business interruption requires an explicitly approved BI adjustment matching the live model."],
  layers: [], underwriterDecision: null, auditEvents: [],
  provenance: {
    agentVersion: "1.0.0", engineVersion: "1.0.0", assumptionsVersion: "2027.1",
    narrative: { llmDeployment: "test", promptVersion: "test" },
    timestamps: { requestedAt: "2026-11-09T19:00:00Z", completedAt: "2026-11-09T19:00:00Z" },
  },
};
const review: BiAdjustmentReview = {
  sourceResultId: "blocked", sourceRequestId: "request",
  sourceRequestHash: "request-hash", modelId: "live-model", modelHash: "model-hash",
  currency: "EUR", modelledTiv: 64_380_000_000, biTivExcluded: 1_450_000_000,
  scheduleTiv: 65_200_000_000, droppedLocationTiv: 820_000_000,
  biFactor: 1 + 1_450_000_000 / 64_380_000_000, tivFactor: 65_200_000_000 / 64_380_000_000,
  combinedFactor: (1 + 1_450_000_000 / 64_380_000_000) * 65_200_000_000 / 64_380_000_000,
  method: "PRO_RATA_ADDITIONAL",
};

describe("BI adjustment screenflow", () => {
  let container: HTMLDivElement;
  let root: Root;

  function button(text: string) {
    const match = [...container.querySelectorAll("button")].find((item) => item.textContent?.includes(text));
    if (!match) throw new Error(`Button not found: ${text}`);
    return match;
  }

  async function fillApproval() {
    await act(async () => {
      const textarea = container.querySelector("textarea");
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      if (!textarea || !setter) throw new Error("Approval rationale is missing.");
      setter.call(textarea, "  Additional exposure confirmed with supporting evidence.  ");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  }

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.mocked(pricingService.getResult).mockResolvedValue(blocked);
    vi.mocked(pricingService.getBiAdjustment).mockResolvedValue(review);
    vi.mocked(pricingService.approveBiAdjustment).mockResolvedValue({ requestId: "rerun" });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<TechnicalPricingView treaty={treaties[0]} user={demoUsers[0]} />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it("loads the real review, requires rationale and confirmation, queues a rerun and polls until a result", async () => {
    await act(async () => button("Review BI adjustment").click());
    expect(pricingService.getBiAdjustment).toHaveBeenCalledWith("blocked");
    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("€64.38bn");
    expect(dialog?.textContent).toContain("€1.45bn");
    expect(dialog?.textContent).toContain("€820.00m");
    expect(dialog?.textContent).toContain("does not calculate or remove overlaps");
    expect(button("Approve and rerun").disabled).toBe(true);
    await fillApproval();
    vi.mocked(pricingService.getResult).mockResolvedValue(null);
    await act(async () => button("Approve and rerun").click());
    expect(pricingService.approveBiAdjustment).toHaveBeenCalledWith("blocked", {
      sourceRequestHash: "request-hash", modelHash: "model-hash",
      method: "PRO_RATA_ADDITIONAL", confirmAdditional: true,
      comment: "Additional exposure confirmed with supporting evidence.",
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain("Repricing with approved BI adjustment");
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(pricingService.getResult).toHaveBeenCalledTimes(2);
    vi.mocked(pricingService.getResult).mockResolvedValue({
      ...blocked, id: "new-blocked", resultId: "new-blocked", blockedReasons: ["Another prerequisite remains."],
    });
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(container.textContent).toContain("Another prerequisite remains.");
    expect(container.textContent).not.toContain("Review BI adjustment");
    await act(async () => vi.advanceTimersByTimeAsync(6000));
    expect(pricingService.getResult).toHaveBeenCalledTimes(3);
  });

  it("does not approve when the review is cancelled", async () => {
    await act(async () => button("Review BI adjustment").click());
    await fillApproval();
    await act(async () => button("Cancel").click());
    expect(pricingService.approveBiAdjustment).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Pricing blocked");
  });

  it("keeps the rationale visible and surfaces stale approval failures", async () => {
    await act(async () => button("Review BI adjustment").click());
    await fillApproval();
    vi.mocked(pricingService.approveBiAdjustment).mockRejectedValue(new Error("Pricing inputs changed. Refresh and review."));
    await act(async () => button("Approve and rerun").click());
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Pricing inputs changed");
    expect(container.querySelector("textarea")?.value).toContain("Additional exposure confirmed");
    expect(container.textContent).not.toContain("Approval saved.");
  });

  it("shows loading failures and never invents model values", async () => {
    vi.mocked(pricingService.getBiAdjustment).mockRejectedValue(new Error("Live model not available."));
    await act(async () => button("Review BI adjustment").click());
    expect(container.textContent).toContain("Live model not available.");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(pricingService.approveBiAdjustment).not.toHaveBeenCalled();
  });
});
