import { act } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseSlip } from "../../submission/visualisation/parseSlip";
import { SlipCompact } from "./SlipCompact";

const read = (file: string) => JSON.parse(readFileSync(join("sample-documents", "nordmarsch-inputs", "nordmarsch-seed-data", file), "utf8"));
describe("compact slip", () => {
  it("renders parsed KPIs, proportional bands, model overlays and accessible top-first details", async () => {
    const data = await parseSlip({
      currentTerms: read("21_current_2027_treaty_terms_from_slip.json"),
      priorTerms: read("10_prior_2026_bound_treaty_terms.json"),
    });
    const model = read("22_current_2027_cat_model_results_from_intake.json");
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<SlipCompact data={data} aal={11.5}
        ep={model.oep.map((point: { returnPeriod: number; blended: number }) => ({ returnPeriod: point.returnPeriod, oepBlended: point.blended / 1e6 }))} />));
      expect(container.querySelector(".slip-kpis")?.textContent).toContain("EUR 195m");
      expect(container.querySelector(".slip-kpis")?.textContent).toContain("EUR 14.52m");
      expect(container.querySelector(".slip-kpis")?.textContent).toContain("+24%L4 premium");
      expect(container.querySelectorAll(".slip-layer-changed")).toHaveLength(1);
      expect([...container.querySelectorAll(".slip-layer-card h3")].map(node => node.textContent?.slice(0, 2))).toEqual(["L4", "L3", "L2", "L1"]);
      expect(container.textContent).toContain("+20m vs 70 xs 120");
      expect(container.textContent).toContain("↓ from 2.9%");
      expect(container.textContent).toContain("EUR 2.52m");
      expect(container.textContent).toContain("1-in-100 · 86.5m");
      expect(container.textContent).toContain("1-in-250 · 119.5m");
      expect(container.textContent).not.toContain("1-in-50");
      expect(container.textContent).toContain("AAL 11.5 sits below retention");
      const height = (name: string) => Number(container.querySelector(`[data-band="${name}"]`)?.getAttribute("height"));
      expect(height("Layer 4") / height("Layer 1")).toBeCloseTo(6);
      const card = container.querySelector<HTMLElement>(".slip-layer-card")!;
      await act(async () => card.focus());
      expect(card.classList.contains("slip-layer-hovered")).toBe(true);
      expect(container.querySelector('[data-layer="Layer 4"]')?.querySelectorAll("rect").length).toBe(3);
      expect([...container.querySelectorAll("svg")].every(svg => svg.getAttribute("role") === "img" && svg.getAttribute("aria-label"))).toBe(true);
      await act(async () => root.render(<SlipCompact data={data} />));
      expect(container.textContent).toContain("Load cat model outputs");
      expect(container.textContent).not.toContain("86.5m");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
