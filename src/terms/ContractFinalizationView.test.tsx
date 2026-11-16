import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { treaties } from "../data";
import { demoUsers } from "../auth";
import { ContractFinalizationView } from "./ContractFinalizationView";
import { termsService } from "./termsService";
import { termsEscalationKey, type ContractPreviewData, type TermsDraft } from "./types";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("./termsService", () => ({ termsService: { getPreview: vi.fn(), saveContent: vi.fn() } }));
vi.mock("./contractExport", () => ({ exportContractWord: vi.fn() }));
const read = (path: string) => JSON.parse(readFileSync(resolve(path), "utf8"));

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
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });
  async function render(data = preview()) {
    vi.mocked(termsService.getPreview).mockResolvedValue(data);
    await act(async () => root.render(
      <ContractFinalizationView treaty={treaties[0]} user={demoUsers[0]} onBackToTerms={vi.fn()} />,
    ));
    return data;
  }
  function button(label: string) {
    const found = [...container.querySelectorAll("button")].find(item => item.textContent?.trim() === label);
    if (!found) throw new Error(`Missing button ${label}`);
    return found;
  }

  it("defaults to a clean document and renders every subjectivity and selected clause exactly once", async () => {
    const data = await render();
    const document = container.querySelector(".contract-preview")!;
    expect(container.querySelector(".contract-document-mode")).not.toBeNull();
    expect(document.querySelectorAll("button")).toHaveLength(0);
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

  it("shows editing actions only in Edit mode and supports printing without changing the saved draft", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    const data = await render();
    await act(async () => button("Edit").click());
    expect(container.querySelector(".contract-edit-mode")).not.toBeNull();
    expect(container.querySelectorAll(".contract-edit-control")).toHaveLength(data.clauses.length + data.draft.subjectivities.length);
    await act(async () => button("Print / Save as PDF").click());
    expect(print).toHaveBeenCalledOnce();
    expect(termsService.saveContent).not.toHaveBeenCalled();
    await act(async () => button("Document").click());
    expect(container.querySelectorAll(".contract-edit-control")).toHaveLength(0);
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
    expect(button("Export Word").disabled).toBe(true);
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
});
