import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarketNewsPanel } from "./MarketNewsPanel";
import { HomeDashboard } from "./HomeDashboard";
import { demoUsers } from "../auth";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const data = {
  bullets: ["Review renewal pricing.", "Consider catastrophe losses.", "Monitor regulatory developments."],
  articles: [{ title: "Swiss renewal outlook", source: "Public News", date: "2026-12-02T12:00:00Z", url: "https://news.example.test/renewals" }],
  retrievedAt: "2026-12-03T12:00:00Z",
};

describe("HOME market-news panel", () => {
  let root: Root;
  let container: HTMLDivElement;
  const fetcher = vi.fn();
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    fetcher.mockReset();
    vi.stubGlobal("fetch", fetcher);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("shows three bullets, headline metadata, safe new-tab links, as-of time and the exact footer", async () => {
    fetcher.mockResolvedValue(Response.json(data));
    await act(async () => root.render(<MarketNewsPanel />));
    expect(container.querySelector("h2")?.textContent).toBe("Market pulse: Swiss reinsurance");
    expect(container.querySelectorAll(".market-news-bullets li")).toHaveLength(3);
    expect(container.textContent).toContain("Public News");
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe(data.articles[0].url);
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(container.textContent).toContain("As of");
    expect(container.querySelector("footer")?.textContent)
      .toBe("Public news via Microsoft Web IQ. No submission or client data is sent to the web.");
    expect(fetcher.mock.calls[0][0]).toBe("/api/market-news");
    expect(container.textContent).toContain("Image unavailable");
    expect(container.querySelector(".market-news-thumbnail img")).toBeNull();
  });

  it("renders a lazy thumbnail without sending the workbench URL as a referrer, and falls back if it fails", async () => {
    const thumbnailUrl = "https://images.example.test/renewals.jpg?sig=keep";
    fetcher.mockResolvedValue(Response.json({
      ...data, articles: [{ ...data.articles[0], thumbnailUrl }],
    }));
    await act(async () => root.render(<MarketNewsPanel />));
    const image = container.querySelector("img")!;
    expect(image.getAttribute("src")).toBe(thumbnailUrl);
    expect(image.getAttribute("loading")).toBe("lazy");
    expect(image.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(image.alt).toBe("");
    await act(async () => image.dispatchEvent(new Event("error")));
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("Image unavailable");
    expect(container.textContent).toContain(data.articles[0].title);
    expect(container.querySelector("a")?.getAttribute("href")).toBe(data.articles[0].url);
  });

  it.each(["javascript:alert(1)", "http://images.example.test/news.jpg", "https://user:password@images.example.test/news.jpg"])(
    "does not load unsafe image URLs but retains the article: %s", async thumbnailUrl => {
      fetcher.mockResolvedValue(Response.json({ ...data, articles: [{ ...data.articles[0], thumbnailUrl }] }));
      await act(async () => root.render(<MarketNewsPanel />));
      expect(container.querySelector("img")).toBeNull();
      expect(container.textContent).toContain("Image unavailable");
      expect(container.textContent).toContain(data.articles[0].title);
    },
  );

  it.each([
    () => Promise.reject(new Error("offline")),
    () => Promise.resolve(new Response("", { status: 503 })),
    () => Promise.resolve(Response.json({ ...data, articles: [{ ...data.articles[0], url: "javascript:alert(1)" }] })),
  ])("shows unavailable for failed or unsafe responses", async response => {
    fetcher.mockImplementation(response);
    await act(async () => root.render(<MarketNewsPanel />));
    expect(container.textContent).toContain("Market news unavailable");
    expect(container.querySelector("a")).toBeNull();
  });

  it("does not block the HOME queue while its independent request is pending, and aborts on unmount", async () => {
    fetcher.mockImplementation(() => new Promise(() => {}));
    await act(async () => root.render(<HomeDashboard user={demoUsers[0]} submissions={[]}
      exceptions={{ total: 0, pricing: 0, exposure: 0, terms: 0 }} query="" loading={false}
      onRetry={() => {}} onOpen={() => {}} onNewSubmission={() => {}}
      onAssign={async () => {}} renderActions={() => null} />));
    expect(container.textContent).toContain("Submission queue");
    expect(container.textContent).toContain("No submissions yet");
    expect(container.textContent).toContain("Loading market news...");
    const signal: AbortSignal = fetcher.mock.calls[0][1].signal;
    await act(async () => root.render(<div />));
    expect(signal.aborted).toBe(true);
  });
});
