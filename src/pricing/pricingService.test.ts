import { afterEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "../auth";
import { pricingService } from "./pricingService";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("BI pricing service", () => {
  it("treats a queued rerun as pending rather than an invalid pricing result", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ status: "QUEUED", requestId: "rerun" }), { status: 202 },
    )));
    await expect(pricingService.getResult("SUB-1")).resolves.toBeNull();
  });

  it("sends authenticated explicit approval to the result-scoped route", async () => {
    localStorage.setItem(SESSION_STORAGE_KEY, "session");
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ requestId: "rerun" }), { status: 202 }));
    vi.stubGlobal("fetch", fetch);
    const input = {
      sourceRequestHash: "request-hash", modelHash: "model-hash",
      method: "PRO_RATA_ADDITIONAL" as const, confirmAdditional: true, comment: "Evidence verified.",
    };
    await expect(pricingService.approveBiAdjustment("result", input)).resolves.toEqual({ requestId: "rerun" });
    expect(fetch).toHaveBeenCalledWith("/api/technical-pricing/result/bi-adjustment", {
      method: "POST",
      headers: { "X-Atlas-Demo-Session": "session", "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  });

  it("surfaces stale approval conflicts instead of returning queued success", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: "Pricing inputs changed." }), { status: 409 },
    )));
    await expect(pricingService.getBiAdjustment("old-result")).rejects.toThrow("Pricing inputs changed.");
  });
});
