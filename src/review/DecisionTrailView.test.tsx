import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DecisionTrailEvent, TreatyReviewEvidence } from "../../contracts/generated/typescript/v1_14_0/review_evidence";
import { DecisionTrailView } from "./DecisionTrailView";
import { SESSION_STORAGE_KEY } from "../auth";
import { reviewService } from "./reviewService";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function event(eventId: string, type: "Human" | "Agent" | "System", patch: Partial<DecisionTrailEvent> = {}): DecisionTrailEvent {
  return {
    schemaVersion: "1.14.0", eventId, treatyId: "T-1", runId: "R-1", sequence: 1,
    occurredAt: "2030-01-01T10:00:00Z", recordedAt: "2030-01-01T10:00:00Z",
    actor: { type, name: type === "Human" ? "Senior Reviewer" : "Pricing Agent", roles: [type === "Human" ? "Senior Underwriter" : "L3"], userId: null, upn: null },
    action: eventId, objectId: "pricing-1", before: .1, after: .12, reason: "Recorded reason",
    model: { kind: "DETERMINISTIC", deployment: "not-an-executed-model", version: null, promptVersion: null },
    governance: [], valueIds: [], legacy: false, previousHash: "", eventHash: "hash", ...patch,
  };
}
function evidence(verified = true): TreatyReviewEvidence {
  return {
    schemaVersion: "1.14.0", treatyId: "T-1",
    runs: [
      { runId: "R-1", submissionId: "SUB-1", firstRecordedAt: "2030-01-01T10:00:00Z" },
      { runId: "R-2", submissionId: "SUB-2", firstRecordedAt: "2029-01-01T10:00:00Z" },
    ],
    events: [
      event("QUOTE_APPROVED", "Human", { sequence: 3, occurredAt: "2030-01-01T12:00:00Z", valueIds: ["quoted-rol"],
        governance: [{ rule: "Authority", result: "APPROVAL_REQUIRED", message: "Senior review recorded" }] }),
      event("CALCULATED", "Agent"),
      event("PRIOR_RUN", "System", { runId: "R-2", occurredAt: "2029-01-01T10:00:00Z", legacy: true }),
    ],
    verification: { verified, eventCount: 3, legacyEventCount: 1, headHash: "trusted-server-hash", brokenAt: verified ? null : 2,
      scope: "Integrity since capture; imported history is not retroactively attested." },
  };
}

describe("decision trail", () => {
  let container: HTMLDivElement, root: Root;
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    localStorage.setItem(SESSION_STORAGE_KEY, "trail-session");
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove(); localStorage.clear();
    vi.restoreAllMocks(); vi.unstubAllGlobals();
  });
  const rows = () => [...container.querySelectorAll(".trail-event h2")].map(item => item.textContent);
  async function click(text: string) {
    const button = [...container.querySelectorAll("button")].find(item => item.textContent === text);
    expect(button).toBeDefined();
    await act(async () => button!.click());
  }
  async function render(id = "SUB-1") { await act(async () => root.render(<DecisionTrailView treaty={{ id }} />)); }

  it("uses the selected submission run, orders oldest first, and filters without mixing sample records", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(evidence())));
    await render();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/treaties/SUB-1/decision-trail");
    expect(rows()).toEqual(["CALCULATED", "QUOTE_APPROVED"]);
    expect(container.querySelector<HTMLSelectElement>("select")?.value).toBe("R-1");
    expect(container.querySelector(".trail-human-decision")?.textContent).toContain("Senior Reviewer · Senior Underwriter · Human");
    expect(container.textContent).toContain("0.1 → 0.12");
    expect(container.textContent).toContain("Recorded reason");
    expect(container.textContent).toContain("Authority: APPROVAL_REQUIRED · Senior review recorded");
    expect(container.textContent).toContain("none - deterministic");
    expect(container.textContent).not.toContain("not-an-executed-model");
    expect(container.querySelector("time")?.textContent).toBe(new Date("2030-01-01T10:00:00Z").toLocaleString());
    expect(container.querySelector(".trail-verified")?.textContent).toBe("Trail verified ✓");
    expect(container.textContent).toContain("imported history is not retroactively attested");
    await click("Humans only");
    expect(rows()).toEqual(["QUOTE_APPROVED"]);
    await click("Agents only");
    expect(rows()).toEqual(["CALCULATED"]);
    await click("Escalations and approvals");
    expect(rows()).toEqual(["QUOTE_APPROVED"]);
    await click("All");
    const select = container.querySelector<HTMLSelectElement>("select")!;
    await act(async () => { select.value = "all"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(rows()).toEqual(["PRIOR_RUN", "CALCULATED", "QUOTE_APPROVED"]);
    expect(container.querySelectorAll(".trail-event")).toHaveLength(3);
    expect(container.querySelector('[aria-haspopup="dialog"]')?.textContent).toContain("quoted-rol");
    await click("Humans only");
    await act(async () => { select.value = "R-2"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(rows()).toHaveLength(0);
    expect(container.textContent).toContain("No events match this run and filter.");
    expect(container.querySelector(".trail-verified")?.textContent).toBe("Trail verified ✓");
  });

  it("exports full history as JSON and CSV through same-origin fetch with contextual headers regardless of display filters", async () => {
    const jsonExport = JSON.stringify({ events: [
      { sequence: 1, occurredAt: "2030-01-01T10:00:00Z" },
      { sequence: 2, occurredAt: "2029-01-01T10:00:00Z", legacy: true },
    ] });
    const csvExport = "sequence,occurredAt,legacy\n1,2030-01-01T10:00:00Z,false\n2,2029-01-01T10:00:00Z,true\n";
    fetchMock.mockImplementation(async url => String(url).includes("/export?")
      ? new Response(String(url).endsWith("format=csv") ? csvExport : jsonExport) : new Response(JSON.stringify(evidence())));
    const createUrl = vi.fn<(blob: Blob) => string>(() => "blob:full-history"), revokeUrl = vi.fn();
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = revokeUrl;
    });

    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await render();
    await click("Humans only");
    await click("Export full history (JSON)");
    await click("Export full history (CSV)");
    const exportCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes("/export?"));
    expect(exportCalls.map(([url]) => url)).toEqual([
      "/api/treaties/SUB-1/decision-trail/export?format=json", "/api/treaties/SUB-1/decision-trail/export?format=csv",
    ]);
    expect(exportCalls.every(([, options]) => JSON.stringify(options?.headers).includes("trail-session"))).toBe(true);
    expect(anchorClick).toHaveBeenCalledTimes(2);
    expect(createUrl).toHaveBeenCalledTimes(2);
    expect(await createUrl.mock.calls[0][0].text()).toBe(jsonExport);
    expect(await createUrl.mock.calls[1][0].text()).toBe(csvExport);
    expect(revokeUrl).toHaveBeenCalledTimes(2);
    expect(rows()).toEqual(["QUOTE_APPROVED"]);
  });

  it("makes the recorded accept-counter and approval-to-Outlook sequence readable without claiming the draft was sent", async () => {
    const captured = evidence();
    captured.events = [
      event("pricing", "Human", { action: "PricingDecisionRecorded", objectId: "Primary layer",
        after: { decision: "COUNTER_OFFER", quotedRol: .3175, technicalRol: .3175 } }),
      event("request", "Human", { action: "FourEyesRequested", after: { breaches: [{ message: "Line €78m above €50m authority" }] } }),
      event("approved", "Human", { action: "FourEyesApproved", reason: "Independent review complete." }),
      event("released", "Human", { action: "QuoteReleased", after: { channel: "outlook-draft" } }),
      event("accepted", "Human", { action: "PricingDecisionRecorded", objectId: "Upper layer",
        after: { decision: "ACCEPT_BROKER_TERMS", quotedRol: .3 } }),
    ];
    fetchMock.mockResolvedValue(new Response(JSON.stringify(captured)));
    await render();
    expect(container.textContent).toContain("Senior Reviewer countered Primary layer at 31.75%.");
    expect(container.textContent).toContain("Line €78m above €50m authority");
    expect(container.textContent).toContain("Senior Reviewer approved the quote.");
    expect(container.textContent).toContain("Independent review complete.");
    expect(container.textContent).toContain("prepared the quote in Outlook for review and sending to the broker");
    expect(container.textContent).toContain("accepted the broker's rate for Upper layer at 30.00%");
    expect(container.textContent).not.toContain("quote sent");
  });

  it("displays earlier legacy timestamps first and breaks equal event times by sequence without changing chain order", async () => {
    const captured = evidence();
    captured.events = [
      event("FIRST_APPEND", "Agent", { sequence: 1, occurredAt: "2030-01-01T11:00:00Z" }),
      event("LATER_TIE", "Human", { sequence: 3, occurredAt: "2030-01-01T12:00:00Z" }),
      event("EARLIER_TIE", "Agent", { sequence: 2, occurredAt: "2030-01-01T12:00:00Z" }),
      event("LEGACY_LAST_APPEND", "System", { sequence: 4, occurredAt: "2029-01-01T10:00:00Z", legacy: true }),
    ];
    captured.verification = { ...captured.verification, eventCount: 4 };
    const originalOrder = captured.events.map(item => item.eventId);
    vi.spyOn(reviewService, "trail").mockResolvedValue(captured);
    await render();
    expect(rows()).toEqual(["LEGACY_LAST_APPEND", "FIRST_APPEND", "EARLIER_TIE", "LATER_TIE"]);
    expect(captured.events.map(item => item.eventId)).toEqual(originalOrder);
    expect([...container.querySelectorAll("time")].map(item => item.textContent)).toEqual(
      ["2029-01-01T10:00:00Z", "2030-01-01T11:00:00Z", "2030-01-01T12:00:00Z", "2030-01-01T12:00:00Z"]
        .map(time => new Date(time).toLocaleString()),
    );
    expect(container.textContent).toContain("in immutable append sequence");
    expect(container.textContent).toContain("imported history is not retroactively attested");
  });

  it("never claims verification while loading, on failure, or when server integrity fails", async () => {
    let reject!: (cause: Error) => void;
    fetchMock.mockImplementationOnce(() => new Promise((_resolve, rejectPromise) => { reject = rejectPromise; }));
    await render();
    expect(container.textContent).toContain("Checking integrity…");
    expect(container.querySelector(".trail-verified")).toBeNull();
    await act(async () => reject(new Error("Evidence store unavailable")));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Evidence store unavailable");
    expect(container.querySelector(".trail-verified")).toBeNull();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(evidence(false))));
    await click("Refresh");
    expect(container.textContent).toContain("Trail broken ✗");
    expect(container.textContent).toContain("Broken at sequence 2");
    expect(container.querySelector(".trail-verified")).toBeNull();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(evidence(true))));
    await click("Refresh");
    expect(container.querySelector(".trail-verified")?.textContent).toBe("Trail verified ✓");
  });

  it("does not imply captured evidence when the server verifies an empty chain", async () => {
    const empty = evidence();
    empty.runs = [];
    empty.events = [];
    empty.verification = { ...empty.verification, eventCount: 0, legacyEventCount: 0, headHash: "" };
    fetchMock.mockResolvedValue(new Response(JSON.stringify(empty)));
    await render();
    expect(container.querySelector(".trail-integrity [role='status']")?.textContent).toBe("No events captured");
    expect(container.querySelector(".trail-verified")).toBeNull();
    expect(container.textContent).not.toContain("Trail verified ✓");
    expect(container.textContent).toContain("0 captured events");
    expect(rows()).toHaveLength(0);
  });

  it("defaults treaty references to all runs and makes export errors explicit", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(evidence())));
    await render("T-1");
    expect(container.querySelector<HTMLSelectElement>("select")?.value).toBe("all");
    expect(rows()).toHaveLength(3);
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Full export unavailable" }), { status: 503 }));
    await click("Export full history (JSON)");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Full export unavailable");
  });
});
