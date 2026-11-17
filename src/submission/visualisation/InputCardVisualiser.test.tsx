import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LossTriangleCard } from "../triangles/LossTriangleCard";
import { SlipInputCard } from "./SlipVisualisation";
import { createTestSubmissionService, type SubmissionService } from "../submissionService";
import type { SubmissionFile } from "../types";

const lossHistory = JSON.parse(readFileSync(join("sample-documents", "nordmarsch-inputs", "nordmarsch-seed-data", "23_current_2027_loss_history_from_intake.json"), "utf8"));
let root: Root, container: HTMLDivElement;
const upload: SubmissionFile = {
  localId: "loss-1", fileId: "stored-loss-1", file: new File([], "Loss triangles.xlsx"),
  displaySize: 2048, documentType: "loss_triangles", state: "needs_review", progress: 100,
  facts: ["Nine reported accident years"], issues: [{ severity: "warning", message: "AY 2020 missing" }],
};
const service: SubmissionService = {
  ...createTestSubmissionService(),
  getInputVisualisationSource: vi.fn(async () => ({ lossHistory })),
};
const props = {
  submissionId: "SUB-1", umr: "B9999MRB2701401", service, helperText: "Event listing and development triangles",
  required: true, onFiles: vi.fn(), onRetry: vi.fn(),
};
function Harness() {
  const [files, setFiles] = useState([upload]);
  return <LossTriangleCard {...props} files={files} onRemove={() => setFiles([])} />;
}
async function click(element: Element | null) {
  expect(element).not.toBeNull();
  await act(async () => (element as HTMLElement).click());
}
function tab(label: string, scope: ParentNode = document) {
  return [...scope.querySelectorAll('[role="tab"]')].find(element => element.textContent === label) ?? null;
}
async function mount() { await act(async () => root.render(<Harness />)); }

describe("InputCardVisualiser and triangle explorer", () => {
  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.setAttribute("open", ""); } });
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.removeAttribute("open"); } });
    vi.mocked(service.getInputVisualisationSource!).mockResolvedValue({ lossHistory });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });
  it("keeps the existing file summary, exposes Visualise only after parsing, and restores the drop zone on removal", async () => {
    await mount();
    expect(container.textContent).toContain("Loss triangles.xlsx");
    expect(container.textContent).toContain("2 KB");
    await click(tab("Visualise", container));
    expect(container.querySelectorAll('[role="rowheader"]')).toHaveLength(10);
    expect(container.textContent).toContain("2020 missing from submission");
    expect(container.textContent).toContain("2021 Flood Bernd +43%");
    expect(container.textContent).toContain("2024 +17.5%");
    await click(tab("File", container));
    await click(container.querySelector('[aria-label="Remove Loss triangles.xlsx"]'));
    expect(container.querySelector('[aria-label="Upload Loss triangles"]')).not.toBeNull();
    expect(tab("Visualise", container)).toBeNull();
  });
  it("supports arrow-key tabs and a trapped full-screen dialog, closes on Escape/X and returns focus", async () => {
    await mount();
    const fileTab = tab("File", container)!;
    await act(async () => fileTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(document.activeElement).toBe(tab("Visualise", container));
    const maximise = container.querySelector<HTMLButtonElement>('[aria-label="Maximise triangle view"]')!;
    maximise.focus();
    await click(maximise);
    const dialog = document.querySelector("dialog")!;
    expect(dialog.hasAttribute("open")).toBe(true);
    const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), select, [tabindex="0"]')].filter(e => e.tabIndex >= 0);
    focusable[0].focus();
    await act(async () => focusable[0].dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(focusable[focusable.length - 1]);
    await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(focusable[0]);
    await act(async () => dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(document.querySelector("dialog")).toBeNull();
    expect(document.activeElement).toBe(maximise);
    await click(maximise);
    await click(document.querySelector('[aria-label="Close loss triangles view"]'));
    expect(document.activeElement).toBe(maximise);
    expect(document.body.style.overflow).toBe("");
  });
  it("shows a 1.27x tooltip, opens event evidence by keyboard, highlights curves and compares reserves", async () => {
    await mount();
    await click(tab("Visualise", container));
    await click(container.querySelector('[aria-label="Maximise triangle view"]'));
    const dialog = document.querySelector("dialog")!;
    const cell = dialog.querySelector<HTMLButtonElement>('[aria-label^="2021 / 24m"]')!;
    await act(async () => cell.focus());
    expect(dialog.querySelector('[role="tooltip"]')?.textContent).toContain("1.27x");
    // Buttons implement Enter activation natively; click dispatch covers the resulting activation.
    await click(cell);
    const panel = dialog.querySelector('[aria-label="Events for accident year 2021"]')!;
    expect(panel.textContent).toContain("Flood Bernd");
    expect(panel.textContent).toContain("EUR 96.0m");
    expect(panel.textContent).toContain("EUR 14.5m");
    await click(tab("Development curves", dialog));
    expect(dialog.querySelector(".triangle-line.highlighted")?.getAttribute("aria-label")).toContain("2021 Flood Bernd");
    const legend = [...dialog.querySelectorAll(".triangle-legend button")].find(button => button.textContent?.startsWith("2024"))!;
    await click(legend);
    expect(dialog.querySelector(".triangle-line.highlighted")?.getAttribute("aria-label")).toContain("2024");
    await click(tab("Paid vs incurred", dialog));
    expect(dialog.querySelector("select")?.value).toBe("2021");
    expect(dialog.querySelectorAll(".triangle-reserves").length).toBeGreaterThan(0);
    expect(dialog.textContent).toContain("Reserves (still to pay)");
  });
  it("shows parsing errors on File and never exposes a success-shaped preview", async () => {
    vi.mocked(service.getInputVisualisationSource!).mockRejectedValueOnce(new Error("Workbook could not be read"));
    await mount();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Workbook could not be read");
    expect(tab("Visualise", container)).toBeNull();
    expect(container.textContent).toContain("Loss triangles.xlsx");
  });
  it("waits for slip extraction, then uses structured terms and an explicit unloaded-model message", async () => {
    const currentTerms = JSON.parse(readFileSync(join("sample-documents", "nordmarsch-inputs", "nordmarsch-seed-data", "21_current_2027_treaty_terms_from_slip.json"), "utf8"));
    const priorTerms = JSON.parse(readFileSync(join("sample-documents", "nordmarsch-inputs", "nordmarsch-seed-data", "10_prior_2026_bound_treaty_terms.json"), "utf8"));
    vi.mocked(service.getInputVisualisationSource!).mockResolvedValue({ currentTerms, priorTerms });
    const file = { ...upload, documentType: "broker_slip" as const, file: new File([], "Broker Slip.docx"), state: "processing" as const,
      activity: "Analysing extracted content with Azure OpenAI" };
    const onData = vi.fn();
    await act(async () => root.render(<SlipInputCard {...props} files={[file]} onRemove={vi.fn()} onData={onData} />));
    expect(container.querySelector(".processing-copy")?.textContent).toContain(file.activity);
    expect(container.textContent).not.toContain("Reading slip");
    expect(container.querySelector(".triangle-loading")).toBeNull();
    expect(service.getInputVisualisationSource).not.toHaveBeenCalled();
    expect(tab("Visualise", container)).toBeNull();
    await act(async () => root.render(<SlipInputCard {...props} files={[{ ...file, state: "ready" }]} onRemove={vi.fn()} onData={onData} />));
    await click(tab("Visualise", container));
    expect(container.querySelector(".slip-kpis")?.textContent).toContain("+24%L4 premium");
    expect(container.textContent).toContain("+20m vs 70 xs 120");
    await click(container.querySelector('[aria-label="Maximise broker slip view"]'));
    expect(document.querySelector("dialog")?.textContent).toContain("Load cat model outputs to overlay return periods");
  });
  it("renders all redesigned slip tabs from parsed data, matches clauses and restores focus", async () => {
    const read = (file: string) => JSON.parse(readFileSync(join("sample-documents", "nordmarsch-inputs", "nordmarsch-seed-data", file), "utf8"));
    const clauseLibrary = read("71_clause_library.json");
    const ids = ["CL-GEN-003", "CL-GEN-011", "CL-GEN-015", "CL-CAT-007", "CL-CLM-002",
      "CL-REG-001", "CL-REG-006", "CL-SEC-004", "CL-EXC-014", "CL-EXC-019", "CL-EXC-021", "CL-EXC-002"];
    const currentTerms = { ...read("21_current_2027_treaty_terms_from_slip.json"),
      paymentTerms: { instalments: 4, dates: ["2027-01-01", "2027-04-01", "2027-07-01", "2027-10-01"], days: 60 },
      clauses: clauseLibrary.clauses.filter((clause: { clauseId: string }) => ids.includes(clause.clauseId)),
    };
    vi.mocked(service.getInputVisualisationSource!).mockResolvedValue({ currentTerms, priorTerms: read("10_prior_2026_bound_treaty_terms.json"), clauseLibrary,
      submissionBrief: { dates: { submission: "2026-12-07", quoteDeadline: "2026-12-11", firmOrderDeadline: "2026-12-18" } } });
    const model = read("22_current_2027_cat_model_results_from_intake.json");
    const file = { ...upload, documentType: "broker_slip" as const, file: new File([], "Broker Slip.docx"), state: "ready" as const };
    await act(async () => root.render(<SlipInputCard {...props} files={[file]} onRemove={vi.fn()} onData={vi.fn()} getNow={() => new Date(2026, 11, 7, 12)}
      modelAal={model.aalTotal.blended / 1e6} modelEp={model.oep.map((point: { returnPeriod: number; blended: number }) => ({ returnPeriod: point.returnPeriod, oepBlended: point.blended / 1e6 }))} />));
    await click(tab("Visualise", container));
    const maximise = container.querySelector<HTMLButtonElement>('[aria-label="Maximise broker slip view"]')!;
    await click(maximise);
    const dialog = document.querySelector("dialog")!;
    expect(dialog.textContent).toContain("Weserstein Versicherung AG");
    expect([...dialog.querySelectorAll(".slip-status")].map(node => node.textContent)).toEqual(["Remote", "Mid", "Exposed", "Working"]);
    expect(dialog.querySelector("table")).toBeNull();
    const layer = dialog.querySelector<HTMLElement>(".slip-model-card")!;
    await act(async () => layer.focus());
    expect(layer.classList.contains("slip-layer-hovered")).toBe(true);
    await click(tab("Expiring vs proposed", dialog));
    expect(dialog.querySelectorAll(".slip-comparison-row")).toHaveLength(4);
    expect(dialog.textContent).toContain("Lower rates save 0.97m; the extra 20m on L4 adds 0.56m.");
    expect(dialog.textContent).toContain("Axis starts at 13");
    expect(dialog.querySelector("table")).toBeNull();
    await click(tab("Key terms", dialog));
    expect(dialog.textContent).toContain("Today 7 Dec 2026 · quote due in 4 days");
    expect(dialog.querySelector(".slip-timeline-dates")?.textContent).toContain("Firm order18 Dec 2026");
    expect(dialog.querySelectorAll(".slip-clause-row")).toHaveLength(12);
    expect(dialog.querySelectorAll(".slip-clause-groups > section")).toHaveLength(4);
    expect(dialog.querySelectorAll('[aria-label="Matched"]')).toHaveLength(11);
    expect(dialog.querySelectorAll('[aria-label="Unmatched"]')).toHaveLength(1);
    expect(dialog.textContent).toContain("EUR 13.07m");
    expect(dialog.textContent).toContain("4 × EUR 3.63m");
    expect(dialog.textContent).toContain("Max aggregate across programme: EUR 390m");
    expect(dialog.textContent).toContain("Cover period · 12 months");
    expect([...dialog.querySelectorAll(".slip-dialog-view svg")].every(node => node.getAttribute("role") === "img" && node.getAttribute("aria-label"))).toBe(true);
    await act(async () => dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(document.querySelector("dialog")).toBeNull();
    expect(document.activeElement).toBe(maximise);
  });
});
