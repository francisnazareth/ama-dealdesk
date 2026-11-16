import { afterEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "../auth";
import { pricingService } from "./pricingService";
import { reconstructionService } from "../reconstruction/reconstructionService";
import { termsService } from "../terms/termsService";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe.each([
  ["reconstruction", reconstructionService.getResult],
  ["pricing", pricingService.getResult],
  ["terms", termsService.getDraft],
] as const)("%s pending-result service", (_stage, read) => {
  it("treats an explicit pending response as not ready, not a result object", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ status: "PENDING", submissionId: "SUB-1" }), { status: 202 },
    )));
    await expect(read("SUB-1")).resolves.toBeNull();
  });

  it("keeps surfacing actual worker failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: "The workflow worker failed." }), { status: 503 },
    )));
    await expect(read("SUB-1")).rejects.toThrow("The workflow worker failed.");
  });
});

describe("BI pricing service", () => {
  it("saves only human quote inputs, not client-calculated premium or adequacy", async () => {
    localStorage.setItem(SESSION_STORAGE_KEY, "session");
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ resultId: "saved" })));
    vi.stubGlobal("fetch", fetch);
    const input = { quotedRol: .1234, decision: "COUNTER_OFFER" as const, reason: "Commercial judgement." };
    await pricingService.quoteLayer("result", "Layer A", input);
    expect(fetch).toHaveBeenCalledWith("/api/technical-pricing/result/layers/Layer%20A/decision", {
      method: "POST", headers: { "X-Atlas-Demo-Session": "session", "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  });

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
