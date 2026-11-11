import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ExposureVisualisation } from "./ExposureVisualisation";
import { parseExposureSchedule, type ExposureData } from "./parseExposureSchedule";

let data: ExposureData;
let root: Root | undefined;
let container: HTMLDivElement;
beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const bytes = readFileSync(join("sample-documents", "nordmarsch-inputs", "Weserstein Agri 2027 - Exposure Schedule.xlsx"));
  const blob = new Blob([bytes]);
  Object.defineProperty(blob, "arrayBuffer", { value: async () => new Uint8Array(bytes).buffer });
  data = await parseExposureSchedule(blob);
});
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = undefined;
});
async function render(view = "map", compact = false, source = data) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(<ExposureVisualisation data={source} view={view} compact={compact} />));
}
async function focus(element: Element | null) {
  expect(element).not.toBeNull();
  await act(async () => (element as HTMLElement).focus());
}

describe("ExposureVisualisation", () => {
  it("renders a compact seven-row paired chart without duplicating shell controls or footer", async () => {
    await render("map", true);
    expect(container.querySelectorAll(".exposure-mini-row")).toHaveLength(7);
    expect(container.querySelectorAll(".exposure-bar-pair i")).toHaveLength(14);
    expect(container.textContent).toContain("65,200");
    expect(container.textContent).toContain("+6.0%");
    expect(container.querySelectorAll(".exposure-bar-pair .exposure-accent")).toHaveLength(1);
    expect(container.querySelector('[role="dialog"], [role="tablist"], footer')).toBeNull();
    const nrw = container.querySelector('[aria-label^="North Rhine-Westphalia:"]');
    await focus(nrw);
    expect(document.activeElement).toBe(nrw);
    expect(nrw?.getAttribute("aria-label")).toContain("2026 12,400; 2027 13,500; +8.9%");
  });

  it("renders a local 16-state map and 12 focusable sites, with non-precise geocodes explicit", async () => {
    await render();
    expect(container.querySelectorAll(".exposure-map > path")).toHaveLength(16);
    expect(container.querySelectorAll(".exposure-map-site")).toHaveLength(12);
    expect(container.querySelectorAll(".exposure-map-site circle.exposure-site-hollow")).toHaveLength(12);
    expect(container.textContent).toContain("Made with Natural Earth");
    expect(container.textContent).toContain("share one combined value");
    const site = container.querySelector('.exposure-map-site[aria-label^="NMA-001"]');
    await focus(site);
    expect(container.querySelector('[role="status"]')?.textContent).toContain("PD 560; BI 180; total 740");
    expect(container.querySelector('[role="status"]')?.textContent).toContain("ZUERS 3");
    expect(container.querySelector('[role="status"]')?.textContent).toContain("approximate state-centroid display only");
  });

  it("toggles TIV/change shading by keyboard-compatible buttons and retains group tooltips", async () => {
    await render();
    const nrw = container.querySelector('.exposure-map > path[aria-label^="North Rhine-Westphalia."]');
    const original = nrw?.getAttribute("fill");
    const buttons = [...container.querySelectorAll<HTMLButtonElement>(".exposure-map-toolbar button")];
    await act(async () => buttons[1].click());
    expect(buttons[1].getAttribute("aria-pressed")).toBe("true");
    expect(nrw?.getAttribute("fill")).toBe("#a65518");
    expect(nrw?.getAttribute("fill")).not.toBe(original);
    const brandenburg = container.querySelector('.exposure-map > path[aria-label^="Brandenburg."]');
    await focus(brandenburg);
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Shared group total, not a separate allocation");
  });

  it("preserves hollow postcode circles even with CSV coordinates while street coordinates are filled", async () => {
    const geocoded = structuredClone(data);
    geocoded.sites[0] = { ...geocoded.sites[0], coordinateSource: "csv", latitude: 51.83, longitude: 6.24 };
    geocoded.sites[1] = { ...geocoded.sites[1], coordinateSource: "csv", latitude: 53.14, longitude: 8.21, approximate: false };
    await render("map", false, geocoded);
    expect(container.querySelector('.exposure-map-site[aria-label^="NMA-001"] circle')?.classList.contains("exposure-site-hollow")).toBe(true);
    expect(container.querySelector('.exposure-map-site[aria-label^="NMA-002"] circle')?.classList.contains("exposure-site-hollow")).toBe(false);
  });

  it("renders state>LoB treemap, focusable warnings and full non-Complete status text", async () => {
    await render("treemap");
    expect(container.querySelectorAll(".exposure-tile")).toHaveLength(28);
    expect(container.querySelectorAll(".exposure-state-outline")).toHaveLength(7);
    const textColours = new Set([...container.querySelectorAll<HTMLElement>(".exposure-tile-label")].map(label => label.style.color));
    expect(textColours).toEqual(new Set(["rgb(20, 46, 75)", "rgb(255, 255, 255)"]));
    expect(container.querySelectorAll(".exposure-state-label")).toHaveLength(7);
    expect(container.querySelector('[aria-label="Scrollable exposure treemap"]')?.getAttribute("tabindex")).toBe("0");
    const greenhouse = container.querySelector('.exposure-tile[aria-label*="Lower Saxony:"][aria-label*="Greenhouses"]');
    await focus(greenhouse);
    expect(container.querySelector('[role="status"]')?.textContent).toContain("hail resistance class not provided");
    expect(container.querySelector(".exposure-status-list")?.textContent).toContain("Greenhouse TIV +37%");
    expect(greenhouse?.textContent).toContain("⚠");
    expect(greenhouse?.querySelector(".exposure-tile-name")?.textContent).toContain("Greenhouses");
    expect(greenhouse?.querySelector(".exposure-tile-change")?.textContent).toContain("+37.1%");
  });

  it("renders 12 descending stacked site bars, zone/geocode badges and the key-account state table", async () => {
    await render("sites");
    const bars = [...container.querySelectorAll(".exposure-site-button")];
    expect(bars).toHaveLength(12);
    expect(bars[0].textContent).toContain("NMA-001");
    expect(bars[0].textContent).toContain("PD 560 + BI 180");
    expect(bars[0].textContent).toContain("ZUERS 3");
    expect(bars[0].textContent).toContain("Postcode centroid");
    expect(container.querySelectorAll(".exposure-stacked-bar i")).toHaveLength(24);
    await focus(bars[0]);
    expect(container.querySelector('[role="status"]')?.textContent).toContain("total 740");
    expect(container.textContent).toContain("38 Nordmarsch locations not geocoded");
    const stateRow = [...container.querySelectorAll("tbody tr")].find(row => row.textContent?.includes("North Rhine-Westphalia"));
    expect(stateRow?.textContent).toContain("1,620");
    expect(stateRow?.textContent).toContain("2,410");
    expect(stateRow?.textContent).toContain("+48.8%");
  });
});
