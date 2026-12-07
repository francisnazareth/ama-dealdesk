import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrokerRelationshipPanel } from "./BrokerRelationshipPanel";
import { BrokerContextError, loadBrokerContext, type BrokerContext, type BrokerContextLoader } from "./brokerContextService";

const context: BrokerContext = {
  emailCount: 100, lastContact: "2026-12-01T10:00:00Z", retrievedAt: "2026-12-03T10:00:00Z", stale: false,
  bullets: [
    { label: "Broker", text: "The broker requested a concession.", sourceIds: ["email"] },
    { label: "Internal", text: "Colleagues remain cautious about data quality.", sourceIds: ["teams", "meeting"] },
  ],
  sources: [
    { id: "email", type: "email", title: "Prior terms", url: "https://outlook.office.com/mail/item", date: null },
    { id: "teams", type: "teams", title: "Internal position", sender: "Internal colleague", url: "https://teams.microsoft.com/l/chat", date: null },
    { id: "meeting", type: "meeting", title: "Renewal review", url: "https://teams.microsoft.com/l/meeting", date: null },
  ],
};
let root: Root;
let container: HTMLDivElement;
afterEach(async () => { await act(async () => root?.unmount()); container?.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
async function mount(load: BrokerContextLoader = async () => context) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<BrokerRelationshipPanel submissionId="SUB-1" load={load} />));
}
describe("Broker relationship panel", () => {
  it("shows 100+, last contact, separate groups and source links with type icons and the exact footer", async () => {
    await mount();
    expect(container.textContent).toContain("100+ emails");
    expect(container.textContent).toContain("Last contact:");
    const groups = container.querySelectorAll(".broker-relationship-groups > div");
    expect(groups[0].textContent).toContain("From the broker");
    expect(groups[0].textContent).not.toContain("Colleagues");
    expect(groups[1].textContent).toContain("Internal");
    expect(groups[1].textContent).not.toContain("broker requested");
    expect(container.querySelectorAll("a")).toHaveLength(3);
    expect(container.querySelector('svg[aria-label="Teams chat / channel"]')).not.toBeNull();
    expect(container.querySelector('svg[aria-label="Meeting"]')).not.toBeNull();
    expect(container.querySelector("footer")?.textContent)
      .toBe("Read with your Microsoft 365 access via Work IQ. The agent can only see what you can see.");
    expect(groups[1].textContent).toContain("Teams chat / channel · Internal colleague");
    expect(container.textContent).toContain("Last successful fetch:");
    expect(container.querySelector("time")?.dateTime).toBe(context.retrievedAt);
  });
  it("shows the empty message and cached as-of timestamp", async () => {
    await mount(async () => ({ ...context, emailCount: 0, lastContact: null, bullets: [], sources: [], stale: true }));
    expect(container.textContent).toContain("No prior correspondence or internal discussion found");
    expect(container.textContent).toContain("as of");
    expect(container.textContent).not.toContain("100+");
  });
  it("does not claim no correspondence when email metadata exists but no passages were retrieved", async () => {
    await mount(async () => ({ ...context, bullets: [], sources: [] }));
    expect(container.textContent).toContain("Broker emails were found, but Work IQ returned no summary passages");
    expect(container.textContent).not.toContain("No prior correspondence");
  });
  it("does not block rendering when loading and offers retry on failure", async () => {
    const load = vi.fn<BrokerContextLoader>().mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(context);
    await mount(load);
    expect(container.textContent).toContain("Context unavailable");
    await act(async () => container.querySelector("button")!.click());
    expect(container.textContent).toContain("100+");
  });
  it("rejects a response that labels a Teams source as Broker", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      ...context, bullets: [{ label: "Broker", text: "Misattributed internal content", sourceIds: ["teams"] }],
    }), { headers: { "content-type": "application/json" } })));
    await expect(loadBrokerContext("SUB-1", new AbortController().signal)).rejects.toThrow("Context unavailable");
  });
  it("requests a cache-bypassing refresh and retains the last successful result and timestamp if refresh fails", async () => {
    const load = vi.fn<BrokerContextLoader>().mockResolvedValueOnce(context).mockRejectedValueOnce(new Error("timeout"));
    await mount(load);
    await act(async () => container.querySelector("button")!.click());
    expect(load.mock.calls[1][2]).toEqual({ refresh: true, diagnostics: false });
    expect(container.textContent).toContain("Refresh failed. Showing the last successful context.");
    expect(container.textContent).toContain("Colleagues remain cautious");
    expect(container.querySelector("time")?.dateTime).toBe(context.retrievedAt);
  });
  it("allows cited internal email without attributing it to the broker", async () => {
    const internalEmail = { id: "internal-email", type: "email" as const, label: "Internal" as const,
      sender: "Another colleague", title: "Internal email caution", url: "https://outlook.office.com/mail/internal", date: null };
    const result = { ...context, sources: [...context.sources, internalEmail],
      bullets: [...context.bullets, { label: "Internal" as const, text: "Internal email needs review.", sourceIds: [internalEmail.id] }] };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(result), { headers: { "content-type": "application/json" } })));
    await mount(loadBrokerContext);
    const groups = container.querySelectorAll(".broker-relationship-groups > div");
    expect(groups[1].textContent).toContain("Email · Another colleague");
    expect(groups[0].textContent).not.toContain("Internal email needs review");
    expect(groups[1].querySelector('a[href="https://outlook.office.com/mail/internal"]')).not.toBeNull();
  });
  it("shows returned-but-rejected Internal results rather than an unexplained empty column", async () => {
    await mount(async () => ({ ...context, bullets: context.bullets.filter(bullet => bullet.label === "Broker"),
      retrieval: { internal: 2, internalAccepted: 0 } }));
    expect(container.textContent).toContain("Work IQ returned 2 internal results");
    expect(container.textContent).toContain("none contained usable, permitted source content");
  });
  it("inspects and logs raw Internal responses only after an explicit browser action", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const diagnostics = { internalRequests: [{ request: { name: "retrieve" }, response: { markdown: "RAW_PRIVATE_CONTENT" } }], grounding: null };
    const load = vi.fn<BrokerContextLoader>().mockResolvedValueOnce(context).mockResolvedValueOnce({ ...context, diagnostics });
    await mount(load);
    expect(log).not.toHaveBeenCalled();
    const inspect = [...container.querySelectorAll("button")].find(button => button.textContent === "Inspect Internal response")!;
    await act(async () => inspect.click());
    expect(load.mock.calls[1][2]).toEqual({ refresh: true, diagnostics: true });
    expect(container.querySelector("pre")?.textContent).toContain("RAW_PRIVATE_CONTENT");
    expect(log).toHaveBeenCalledWith("Work IQ Internal response (requested in this browser)", diagnostics);
  });
  it("uses explicit refresh/inspection query options and preserves diagnostic payloads on failed live requests", async () => {
    const diagnostics = { internalRequests: [{ error: { code: "MCP_TIMEOUT" } }], grounding: null };
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ error: "Context unavailable", diagnostics }),
      { status: 504, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetcher);
    const request = loadBrokerContext("SUB-1", new AbortController().signal, { diagnostics: true });
    await expect(request).rejects.toBeInstanceOf(BrokerContextError);
    await expect(request).rejects.toMatchObject({ diagnostics });
    expect(fetcher.mock.calls[0][0]).toBe("/api/submissions/SUB-1/broker-context?refresh=1&diagnostics=1");
  });
});
