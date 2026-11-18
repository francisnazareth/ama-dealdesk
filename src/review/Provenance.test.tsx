import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ValueProvenance } from "../../contracts/generated/typescript/v1_14_0/review_evidence";
import { ProvenanceScope, ValueSource } from "./Provenance";
import { SESSION_STORAGE_KEY } from "../auth";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function provenance(patch: Partial<ValueProvenance> = {}): ValueProvenance {
  return {
    schemaVersion: "1.14.0", valueId: "root-value", treatyId: "T-1", runId: "R-1", artifactId: "pricing-immutable",
    path: "/layers/0/expectedLoss", label: "Expected loss", value: 0, unit: null,
    sourceStatus: "NOT_CAPTURED", sourceType: null, source: {},
    producedBy: { name: null, autonomyLevel: null },
    model: { kind: "NOT_CAPTURED", deployment: "configured-not-executed", version: null, promptVersion: null },
    confidence: 0, producedAt: null, human: null, ...patch,
  };
}

describe("value provenance", () => {
  let container: HTMLDivElement, root: Root;
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    localStorage.setItem(SESSION_STORAGE_KEY, "test-session");
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  });
  async function render() {
    await act(async () => root.render(<ProvenanceScope referenceId="SUB 1" artifactId="pricing-immutable">
      <ValueSource path="/layers/0/expectedLoss" label="expected loss">£0</ValueSource>
    </ProvenanceScope>));
    const trigger = container.querySelector<HTMLButtonElement>("button")!;
    trigger.focus();
    return trigger;
  }
  const panel = () => document.querySelector<HTMLDialogElement>(".provenance-panel")!;
  const field = (label: string) => [...panel().querySelectorAll("dt")]
    .find(element => element.textContent === label)?.nextElementSibling?.textContent;

  it("loads only on click, uses immutable paths and headers, and never invents missing sources or model execution", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(provenance())));
    const trigger = await render();
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => trigger.click());
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("/api/treaties/SUB%201/provenance?artifactId=pricing-immutable&path=%2Flayers%2F0%2FexpectedLoss");
    expect(options?.headers).toEqual({ "X-Atlas-Demo-Session": "test-session" });
    expect(panel().getAttribute("aria-modal")).toBe("true");
    expect(panel().textContent).toContain("Where this number comes from");
    expect(field("Actual value")).toBe("0");
    expect(field("Confidence")).toBe("0%");
    for (const label of ["Unit", "Source file", "Location", "Excerpt", "Produced by", "Engine", "Executed model", "Human actor"]) {
      expect(field(label)).toBe("Source not captured");
    }
    expect(panel().textContent).not.toContain("configured-not-executed");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Close provenance");
    await act(async () => panel().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector(".provenance-panel")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("navigates trusted input value IDs and back, traps focus, and shows deterministic engine evidence", async () => {
    const initial = provenance({
      sourceStatus: "CAPTURED", sourceType: "ENGINE", value: 123, unit: "GBP",
      source: { engine: "Pricing engine", engineVersion: "2", assumptionsVersion: "A1", description: "Blended loss", inputs: ["input/one"] },
      model: { kind: "DETERMINISTIC", deployment: "do-not-show", version: "config-version", promptVersion: "config-prompt" },
    });
    fetchMock.mockImplementation(async url => new Response(JSON.stringify(String(url).includes("/provenance/input%2Fone")
      ? provenance({ valueId: "input/one", label: "Input loss", value: 72, source: { fileName: "losses.xlsx", location: "Sheet 2!C4" } }) : initial)));
    const trigger = await render();
    await act(async () => trigger.click());
    expect(field("Executed model")).toBe("none - deterministic");
    expect(field("Engine")).toBe("Pricing engine");
    expect(panel().textContent).not.toContain("do-not-show");
    expect(panel().textContent).not.toContain("config-prompt");
    const last = panel().querySelector<HTMLButtonElement>(".value-source")!;
    last.focus();
    await act(async () => last.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })));
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Close provenance");
    await act(async () => last.click());
    expect(field("Actual value")).toBe("72");
    expect(field("Source file")).toBe("losses.xlsx");
    expect(fetchMock.mock.calls[1][0]).toBe("/api/treaties/SUB%201/provenance/input%2Fone");
    const back = [...panel().querySelectorAll("button")].find(button => button.textContent?.includes("Back"))!;
    await act(async () => back.click());
    expect(field("Actual value")).toBe("123");
    expect(panel().textContent).not.toContain("Back");
  });

  it("shows failed provenance explicitly and rejects external document links", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Snapshot not found" }), { status: 404 }));
    const trigger = await render();
    await act(async () => trigger.click());
    expect(panel().querySelector('[role="alert"]')?.textContent).toContain("Snapshot not found");
    expect(panel().querySelector("dl")).toBeNull();
    await act(async () => panel().querySelector<HTMLButtonElement>('[aria-label="Close provenance"]')!.click());
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(provenance({
      source: { fileName: "source.pdf", documentUrl: "https://external.example/source.pdf" },
    }))));
    await act(async () => trigger.click());
    expect(panel().querySelector("a")).toBeNull();
    expect(field("Source file")).toBe("source.pdf");
    await act(async () => panel().querySelector<HTMLButtonElement>('[aria-label="Close provenance"]')!.click());
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(provenance({
      source: { fileName: "source.pdf", documentUrl: "/api/submissions/SUB/files/FILE/download" },
    }))));
    await act(async () => trigger.click());
    expect(panel().querySelector("a")?.getAttribute("href")).toContain("/api/submissions/SUB/files/FILE/download");
  });

  it("shows captured human changes and executed model and prompt versions without dropping zero values", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(provenance({
      sourceType: "UNDERWRITER_INPUT", sourceStatus: "CAPTURED", value: .3, unit: "ROL",
      producedBy: { name: "Pricing Agent", autonomyLevel: "L2" },
      model: { kind: "MODEL", deployment: "executed-model", version: "actual-v2", promptVersion: "prompt-v3" },
      human: { actor: { type: "Human", name: "Actual Underwriter", userId: "uw-1", upn: "uw@example.test", roles: ["Underwriter"] },
        before: 0, after: .3, reason: "Commercial review complete" },
    }))));
    const trigger = await render();
    await act(async () => trigger.click());
    expect(field("Human actor")).toBe("Actual Underwriter (uw@example.test) · Underwriter · Human");
    expect(field("Before")).toBe("0");
    expect(field("After")).toBe("0.3");
    expect(field("Reason")).toBe("Commercial review complete");
    expect(field("Executed model")).toBe("executed-model");
    expect(field("Model version")).toBe("actual-v2");
    expect(field("Prompt version")).toBe("prompt-v3");
    expect(field("Produced by")).toBe("Pricing Agent");
    expect(field("Autonomy")).toBe("L2");
  });

  it("shows a captured UPN even when the person's display name was not captured", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(provenance({
      sourceType: "UNDERWRITER_INPUT", sourceStatus: "PARTIAL",
      human: { actor: { type: "Human", name: null, userId: null, upn: "uw@example.test", roles: [] },
        before: null, after: .3, reason: null },
    }))));
    const trigger = await render();
    await act(async () => trigger.click());
    expect(field("Human actor")).toBe("uw@example.test · Source not captured · Human");
  });
});
