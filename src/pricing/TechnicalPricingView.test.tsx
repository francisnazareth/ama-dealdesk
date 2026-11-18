import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TechnicalPricingView } from "./TechnicalPricingView";
import { pricingService } from "./pricingService";
import { treaties } from "../data";
import { demoUsers } from "../auth";
import type { PricingLayer, PricedTechnicalPricingResult } from "./types";
import type { QuoteAuthority } from "../bind/types";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock("./pricingService", () => ({
  pricingService: { getResult: vi.fn(), quoteLayer: vi.fn(), saveParticipation: vi.fn() },
}));

function layer(): PricingLayer {
  return {
    layer: "Primary layer", limit: 15_000_000, attachment: 15_000_000,
    exposure: { elVendorA: 5_000_000, elVendorB: 3_000_000, elBlendedAdjusted: 4_200_000, dataQualityLoadPct: .05 },
    experience: { years: 10, eventsHittingLayer: 4, recoveries: [], burningCost: 2_200_000 },
    credibilityZ: .25, expectedLoss: 3_700_000, lossOnLine: .2467,
    capital: { returnPeriod: 200, groundUpLoss: 33_700_000, layerLoss: 15_000_000, allocatedCapital: 3_000_000 },
    riskLoad: 300_000, technicalPremium: 4_500_000, technicalRateOnLine: .3,
    proposedRateOnLine: .28, proposedPremium: 4_200_000, adequacyRatio: .9333,
    recommendation: "COUNTER_OFFER", counterOfferRateOnLine: .3,
    calculation: {
      currency: "GBP", blendWeightVendorA: .5, exposureShock: 1,
      exposureBase: 4_000_000, dataQualityUplift: 200_000,
      diversificationFactor: .2, costOfCapital: .1, brokerage: .1, internalExpense: .05,
      netRequiredPremium: 4_000_000, expenseGrossedPremium: 4_705_882,
      reinstatementPremiumPct: 1, reinstatementCreditFactor: 1 + 3_700_000 / 15_000_000, indicatedPremium: 3_774_772,
      minimumRateOnLine: .3, minimumPremium: 4_500_000, minimumApplied: true,
    },
  };
}

function result(layers = [layer()]): PricedTechnicalPricingResult {
  return {
    id: "pricing-test", docType: "TechnicalPricingResult", partitionKey: "test",
    resultId: "pricing-test", resultVersion: 1, treatyId: "test", requestId: "request",
    correlationId: "correlation", status: "PRICED", engineVersion: "1.0.0", assumptionsVersion: "test.2",
    inputRefs: {}, development: { incurredAgeToAgeFactors: [], cumulativeToUltimate: [] },
    eventsUsed: [], exposureAdjustments: [], layers,
    programme: { technicalPremium: 4_500_000, proposedPremium: 4_200_000, adequacyRatio: .9333 },
    rateChangeVsPrior: [], sensitivities: [], flags: [], narrative: "Engine explanation.",
    underwriterDecision: null, auditEvents: [],
    participationDefaults: { ourLinePct: .4, placementRole: "Lead" },
    provenance: {
      agentVersion: "1", engineVersion: "1", assumptionsVersion: "test.2",
      narrative: { llmDeployment: "test", promptVersion: "1" },
      timestamps: { requestedAt: "2030-01-01T00:00:00Z", completedAt: "2030-01-01T00:00:00Z" },
    },
  };
}

describe("visible technical pricing calculation", () => {
  let container: HTMLDivElement, root: Root;
  beforeEach(() => {
    vi.resetAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function render(priced: PricedTechnicalPricingResult, currency = "GBP", authority?: QuoteAuthority) {
    vi.mocked(pricingService.getResult).mockResolvedValue(priced);
    await act(async () => root.render(
      <TechnicalPricingView treaty={{ ...treaties[0], currency }} user={demoUsers[0]} authority={authority} />,
    ));
  }
  function row(label: string) {
    const match = [...container.querySelectorAll("tbody tr")].find(tr =>
      tr.querySelector("th")?.childNodes[0]?.textContent === label,
    );
    if (!match) throw new Error(`Missing calculation row: ${label}`);
    return match;
  }

  it("shows formulas, actual loadings, floor and quote comparison without expanding a layer", async () => {
    const excess = { ...layer(), layer: "Excess layer", limit: 30_000_000, attachment: 30_000_000,
      technicalPremium: 3_850_000, proposedPremium: 3_900_000, expectedLoss: 1_880_000,
      technicalRateOnLine: 3_850_000 / 30_000_000, proposedRateOnLine: .13,
      exposure: { elVendorA: 2_000_000, elVendorB: 2_000_000, elBlendedAdjusted: 2_100_000, dataQualityLoadPct: .05 },
      experience: { ...layer().experience, burningCost: 1_220_000 },
      calculation: {
        ...layer().calculation!,
        exposureBase: 2_000_000, dataQualityUplift: 100_000,
        netRequiredPremium: 2_180_000, expenseGrossedPremium: 2_564_706,
        reinstatementCreditFactor: 1 + 1_880_000 / 30_000_000, indicatedPremium: 2_413_462,
        minimumRateOnLine: 3_850_000 / 30_000_000, minimumPremium: 3_850_000,
      },
    };
    await render(result([layer(), excess]), "EUR");
    expect(container.textContent).toContain("How the technical price is built");
    expect(container.textContent).toContain("assumptions test.2");
    expect(container.querySelector("table")?.textContent).toContain("£15.00m xs £15.00m");
    expect(container.querySelector("table")?.textContent).toContain("£30.00m xs £30.00m");
    expect(row("Exposure uncertainty / data-quality uplift").textContent).toContain("£200.00k+5.00% on model exposure only");
    expect(row("Expected loss").textContent).toContain("£3.70mCredibility Z = 0.2500");
    expect(row("After brokerage and expenses").textContent).toContain("10.00% brokerage + 5.00% expenses");
    expect(row("After brokerage and expenses").textContent).toContain("÷ (1 − brokerage − internal expense)");
    expect(row("Reinstatement credit divisor").textContent).toContain("÷ 1.246667");
    expect(row("Minimum premium").textContent).toContain("30.00% minimum ROL · Floor applied");
    expect(row("Technical premium").textContent).toContain("£4.50m");
    expect(row("Broker vs technical").textContent).toContain("6.67% below");
    expect(row("Broker vs technical").textContent).toContain("1.30% above");
    expect(row("Broker expected loss ratio").textContent).toContain("88.10%");
    expect(row("Broker expected loss ratio").textContent).toContain("48.21%");
    expect(container.querySelector(".pricing-breakdown")).toBeNull();
    expect(container.querySelector(".pricing-summary-strip")?.textContent).not.toContain("€");
  });

  it("keeps historical results readable without inventing assumptions or dividing by zero", async () => {
    const historical = layer();
    delete historical.calculation;
    historical.proposedPremium = 0;
    await render(result([historical]));
    expect(container.textContent).toContain("predates the calculation trace");
    expect(row("After brokerage and expenses").textContent).toContain("Not recorded");
    expect(row("Minimum premium").textContent).toContain("Not recorded");
    expect(row("Subtotal").textContent).toContain("£4.00m");
    expect(row("Broker expected loss ratio").querySelector("td")?.textContent).toBe("—");
    expect(container.textContent).not.toMatch(/NaN|Infinity|undefined/);
  });

  it("explains each engine recommendation in plain language with formatted rates", async () => {
    await render(result([
      layer(),
      { ...layer(), layer: "Upper layer", recommendation: "ACCEPT", proposedRateOnLine: .32, counterOfferRateOnLine: null },
      { ...layer(), layer: "Top layer", recommendation: "ACCEPT_WITH_NOTE", proposedRateOnLine: .295, counterOfferRateOnLine: null },
    ]));
    const summary = container.querySelector(".pricing-recommendation-panel")!;
    expect(summary.querySelector("h2")?.textContent).toBe("Pricing summary");
    expect(summary.textContent).toContain("not your confirmed quotes");
    const recommendations = [...summary.querySelectorAll("li")].map(item => item.textContent);
    expect(recommendations).toEqual([
      "Primary layer: Consider a counter-offer at 30.00%. Broker's rate 28.00%; technical rate 30.00%.",
      "Upper layer: Accept the broker's rate. Broker's rate 32.00%; technical rate 30.00%.",
      "Top layer: Accept the broker's rate with an underwriting note. Broker's rate 29.50%; technical rate 30.00%.",
    ]);
    expect(container.textContent).not.toMatch(/AI narrative|Underwriter explanation|Engine explanation\./);
    expect(pricingService.quoteLayer).not.toHaveBeenCalled();
  });

  it("does not invent a counter-offer when the engine did not record one", async () => {
    await render(result([{ ...layer(), counterOfferRateOnLine: null }]));
    const summary = container.querySelector(".pricing-recommendation-panel")!;
    expect(summary.textContent).toContain("Review a counter-offer; no suggested rate was recorded.");
    expect(summary.textContent).toContain("Broker's rate 28.00%; technical rate 30.00%.");
    expect(summary.textContent).not.toContain("counter-offer at");
  });

  function button(text: string) {
    const match = [...container.querySelectorAll("button")].find(node => node.textContent?.trim() === text);
    if (!match) throw new Error(`Missing button: ${text}`);
    return match;
  }
  async function setInput(selector: string, value: string) {
    const input = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    const prototype = input.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it("keeps the quoted slider and numeric input in sync and updates live totals", async () => {
    await render(result(), "EUR");
    expect(container.textContent).toContain("Engine suggestion – not yet confirmed");
    expect(button("Continue to terms").disabled).toBe(true);
    await setInput('input[type="range"]', "31.25");
    expect(container.querySelector<HTMLInputElement>('.quoted-rate-input input')?.value).toBe("31.25");
    expect(container.querySelector(".quoted-readouts")?.textContent).toContain("£4,687,500.00");
    expect(container.querySelector(".quoted-readouts")?.textContent).toContain("Preview – not saved");
    expect(container.querySelector(".quoted-readouts .value-source")).toBeNull();
    await setInput('.quoted-rate-input input', "32.50");
    expect(container.querySelector<HTMLInputElement>('input[type="range"]')?.value).toBe("32.5");
    expect(container.querySelector(".quoted-summary")?.textContent).toContain("£4,875,000.00");
    expect(button("Confirm quoted rate").disabled).toBe(true);
    await setInput("textarea", "Commercial margin reviewed.");
    expect(button("Confirm quoted rate").disabled).toBe(false);
    await act(async () => button("Accept broker's rate (28.00%)").click());
    expect(container.querySelector<HTMLInputElement>('.quoted-rate-input input')?.value).toBe("28.00");
    expect(container.textContent).toContain("Requires four-eyes approval");
  });

  it("saves only on human confirmation and blocks double-submit without auto-navigation", async () => {
    const priced = result();
    const reason = "Counter-offer using the engine suggestion for Primary layer; technical pricing reviewed.";
    const recorded = {
      decisionId: "decision", layer: layer().layer, action: "ACCEPT_RECOMMENDATION" as const,
      agreedRateOnLine: .3, quotedRol: .3, quotedPremium: 4_500_000, adequacy: 1,
      decision: "COUNTER_OFFER" as const, status: "CONFIRMED" as const, reason,
      decidedBy: "actual@alpenkreuz.ch", decidedAt: "2026-11-16T12:00:00Z",
    };
    vi.mocked(pricingService.quoteLayer).mockResolvedValue({
      ...priced, underwriterDecision: { status: "COMPLETE", layers: [recorded], completedAt: recorded.decidedAt },
      programmeParticipation: { ourLinePct: .4, placementRole: "Lead", decidedAt: recorded.decidedAt,
        decidedBy: { userId: "actual-oid", upn: recorded.decidedBy, displayName: "Actual Principal", roles: ["Underwriter"] } },
      termsDraftingRequestRef: "terms-request",
    });
    await render(priced);
    expect(pricingService.quoteLayer).not.toHaveBeenCalled();
    expect(button("Confirm quoted rate").disabled).toBe(true);
    await act(async () => button("Counter at 30.00%").click());
    await act(async () => { button("Confirm quoted rate").click(); button("Confirm quoted rate").click(); });
    expect(pricingService.quoteLayer).toHaveBeenCalledTimes(1);
    expect(pricingService.quoteLayer).toHaveBeenCalledWith("pricing-test", "Primary layer",
      { quotedRol: .3, decision: "COUNTER_OFFER", reason, programmeParticipation: { ourLinePct: .4, placementRole: "Lead" } });
    expect(button("Continue to terms").disabled).toBe(false);
    expect(container.querySelector(".quoted-summary")?.textContent).toContain("0 layers unconfirmed");
    expect(container.querySelector('[aria-label="Source for Primary layer confirmed quoted rate"]')?.textContent).toBe("30.00%");
    expect(container.querySelector('[aria-label="Source for Primary layer confirmed quoted premium"]')?.textContent).toBe("£4,500,000.00");
    expect(container.querySelector('[aria-label="Source for Primary layer confirmed adequacy"]')?.textContent).toBe("1.00×");
  });

  it("defaults non-counter layers to broker terms and requires a reason for declining", async () => {
    await render(result([{ ...layer(), recommendation: "ACCEPT", counterOfferRateOnLine: null, proposedRateOnLine: .32 }]));
    expect(container.querySelector<HTMLInputElement>('.quoted-rate-input input')?.value).toBe("32.00");
    expect(button("Counter unavailable").disabled).toBe(true);
    expect(button("Confirm quoted rate").disabled).toBe(true);
    await act(async () => button("Decline layer").click());
    expect(button("Confirm decline").disabled).toBe(true);
    await setInput("textarea", "Risk outside appetite.");
    expect(button("Confirm decline").disabled).toBe(false);
  });

  it("clears the previous quote and reason when refreshing a reset pricing result for the same request", async () => {
    const priced = result();
    priced.termsDraftingRequestRef = "terms-request";
    priced.underwriterDecision = { status: "COMPLETE", completedAt: "2026-11-18T04:30:00Z", layers: [{
      decisionId: "old-decision", layer: "Primary layer", action: "EDIT", agreedRateOnLine: .28,
      quotedRol: .28, quotedPremium: 4_200_000, adequacy: .28 / .3,
      decision: "ACCEPT_BROKER_TERMS", status: "ESCALATED", reason: "Previous rehearsal.",
      decidedBy: "underwriter@example.test", decidedAt: "2026-11-18T04:30:00Z",
    }] };
    await render(priced);
    expect(container.querySelector<HTMLInputElement>('.quoted-rate-input input')?.value).toBe("28.00");
    const reset = { ...result(), resultId: "reset-result", id: "reset-result", resultVersion: 2,
      auditEvents: [{ eventId: "reset-one", eventType: "PricingDecisionsReset", occurredAt: "2026-11-18T05:00:00Z",
        correlationId: priced.correlationId, treatyId: priced.treatyId, requestId: priced.requestId,
        resultId: "reset-result", engineVersion: priced.engineVersion, assumptionsVersion: priced.assumptionsVersion,
        details: { decidedBy: "underwriter@example.test", action: "RESET" } }] };
    vi.mocked(pricingService.getResult).mockResolvedValue(reset);
    await act(async () => button("Refresh").click());
    expect(container.querySelector<HTMLInputElement>('.quoted-rate-input input')?.value).toBe("30.00");
    expect(container.querySelector("textarea")?.value).toBe("");
    expect(container.textContent).toContain("Engine suggestion – not yet confirmed");
    expect(button("Confirm quoted rate").disabled).toBe(true);
    expect(button("Continue to terms").disabled).toBe(true);
    expect(pricingService.quoteLayer).not.toHaveBeenCalled();
  });

  it("previews two breaches for accepting and one for countering, with editable required reasons and exact live maths", async () => {
    const current = { ...layer(), limit: 195_000_000, proposedRateOnLine: .3, technicalRateOnLine: .3175,
      technicalPremium: 61_912_500, counterOfferRateOnLine: .3175,
      calculation: { ...layer().calculation!, currency: "EUR" } };
    const authority: QuoteAuthority = { version: "test", currency: "EUR", maxLinePerProgrammeEur: 50_000_000,
      minAdequacyRatio: .95, assignedApprover: { displayName: "Configured Senior", upn: "senior@example.test" } };
    await render(result([current]), "EUR", authority);
    const precheck = () => container.querySelector('[aria-label="Quote authority pre-check"]')!.textContent;
    expect(precheck()).toContain("1 breach - four-eyes approval required from Configured Senior");
    await act(async () => button("Accept broker's rate (30.00%)").click());
    expect(container.querySelector<HTMLInputElement>('.quoted-rate-input input')?.value).toBe("30.00");
    expect(container.querySelector<HTMLInputElement>('input[type="range"]')?.value).toBe("30");
    expect(container.querySelector(".quoted-readouts")?.textContent).toContain("€58,500,000.00");
    expect(precheck()).toContain("2 breaches");
    expect(precheck()).toContain("Line €78,000,000.00 above €50,000,000.00 authority");
    expect(precheck()).toContain("quoted/technical 0.945 below 0.95");
    expect(container.querySelector("textarea")?.value).toBe("Accept broker's rate - relationship / market conditions.");
    await act(async () => button("Counter at 31.75%").click());
    expect(container.querySelector(".quoted-readouts")?.textContent).toContain("€61,912,500.00");
    expect(precheck()).toContain("1 breach");
    expect(precheck()).not.toContain("quoted/technical");
    expect(container.querySelector("textarea")?.value).toContain("Counter-offer using the engine suggestion");
    await setInput("textarea", "Reviewed captured exposure changes.");
    await act(async () => button("Accept broker's rate (30.00%)").click());
    expect(container.querySelector("textarea")?.value).toBe("Reviewed captured exposure changes.");
    await setInput("textarea", " ");
    expect(container.querySelector("textarea")?.required).toBe(true);
    expect(button("Confirm quoted rate").disabled).toBe(true);
    expect(pricingService.quoteLayer).not.toHaveBeenCalled();
  });
});
