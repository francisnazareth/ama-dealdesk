import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrokerRelationshipPanel } from "./BrokerRelationshipPanel";
import { loadBrokerContext, type BrokerContext, type BrokerContextLoader } from "./brokerContextService";

const context: BrokerContext = {
  emailCount: 100, lastContact: "2026-12-01T10:00:00Z", retrievedAt: "2026-12-03T10:00:00Z", stale: false,
  bullets: [
    { label: "Broker", text: "The broker requested a concession.", sourceIds: ["email"] },
    { label: "Internal", text: "Colleagues remain cautious about data quality.", sourceIds: ["teams", "meeting"] },
  ],
  sources: [
    { id: "email", type: "email", title: "Prior terms", url: "https://outlook.office.com/mail/item", date: null },
    { id: "teams", type: "teams", title: "Internal position", url: "https://teams.microsoft.com/l/chat", date: null },
    { id: "meeting", type: "meeting", title: "Renewal review", url: "https://teams.microsoft.com/l/meeting", date: null },
  ],
};
let root: Root;
let container: HTMLDivElement;
afterEach(async () => { await act(async () => root?.unmount()); container?.remove(); vi.unstubAllGlobals(); });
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
    expect(container.querySelector('svg[aria-label="Teams"]')).not.toBeNull();
    expect(container.querySelector('svg[aria-label="Meeting"]')).not.toBeNull();
    expect(container.querySelector("footer")?.textContent)
      .toBe("Read with your Microsoft 365 access via Work IQ. The agent can only see what you can see.");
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
});
