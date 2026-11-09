import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { treaties } from "../data";
import type { DemoUser } from "../domain";
import { TechnicalPricingView } from "../pricing/TechnicalPricingView";
import { pricingService } from "../pricing/pricingService";
import { TermsDraftingView } from "../terms/TermsDraftingView";
import { termsService } from "../terms/termsService";

vi.mock("../pricing/pricingService", () => ({
  pricingService: { getResult: vi.fn() },
}));
vi.mock("../terms/termsService", () => ({
  termsService: { getDraft: vi.fn() },
}));
vi.mock("../governance/governanceService", () => ({
  governanceService: { getState: vi.fn().mockResolvedValue(null) },
}));

const user: DemoUser = {
  id: "test", name: "Test", email: "test@example.com",
  role: "Treaty Underwriter", initials: "TT",
};

describe("pending live stages", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(pricingService.getResult).mockResolvedValue(null);
    vi.mocked(termsService.getDraft).mockResolvedValue(null);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("polls pricing while the worker is pending and cancels on unmount", async () => {
    await act(async () => root.render(<TechnicalPricingView treaty={treaties[0]} user={user} />));
    expect(pricingService.getResult).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(pricingService.getResult).toHaveBeenCalledTimes(2);
    await act(async () => root.unmount());
    await act(async () => vi.advanceTimersByTimeAsync(6000));
    expect(pricingService.getResult).toHaveBeenCalledTimes(2);
  });

  it("polls terms while the worker is pending", async () => {
    await act(async () => root.render(<TermsDraftingView treaty={treaties[0]} user={user} />));
    expect(termsService.getDraft).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(termsService.getDraft).toHaveBeenCalledTimes(2);
  });

  it("shows blocked reasons and stops automatically retrying", async () => {
    vi.mocked(pricingService.getResult).mockRejectedValue(new Error("Unsupported source schema."));
    await act(async () => root.render(<TechnicalPricingView treaty={treaties[0]} user={user} />));
    expect(container.textContent).toContain("Unsupported source schema.");
    await act(async () => vi.advanceTimersByTimeAsync(6000));
    expect(pricingService.getResult).toHaveBeenCalledTimes(1);
  });
});
