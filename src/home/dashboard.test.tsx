import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import slip from "../../sample-documents/agravis/agravis-seed-data/21_current_2027_treaty_terms_from_slip.json";
import pricing from "../../sample-documents/agravis/agravis-seed-data/95_expected_pricing_result.json";
import { demoUsers } from "../auth";
import { HomeDashboard } from "./HomeDashboard";
import {
  actionPath, dashboardStats, filterDashboard, nextAction, sortDashboard,
  type DashboardExceptions, type DashboardSubmission,
} from "./dashboard";

const user = demoUsers[0];
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const now = new Date(2026, 10, 10, 9);
function row(changes: Partial<DashboardSubmission> = {}): DashboardSubmission {
  return {
    id: slip.treatyId, treatyKey: slip.umr, treatyName: `${slip.cedent.name} ${slip.programmeName}`,
    cedentShortName: "Weserstein",
    broker: slip.broker.name, classOfBusiness: "Property Cat", currency: slip.currency,
    grossPremium: pricing.programme.proposedPremium, confidence: 0.86,
    ownerId: user.id, ownerName: user.name, status: "InReview",
    updatedAt: "2026-11-09T23:44:00Z", inceptionDate: slip.period.inception,
    quoteDeadline: "2026-11-17", missingDocuments: false, intakeConfirmed: true,
    exposureStarted: true, exposureReady: false, pricingStarted: false,
    pricingComplete: false, termsDrafted: false, termsReleased: false,
    exposureEscalations: 0, pricingEscalations: 0, termsEscalations: 0,
    governanceStatus: "GREEN", releaseBlocked: false, canDelete: false, ...changes,
  };
}

describe("Home next-action mapping", () => {
  it.each([
    [{ missingDocuments: true }, "Upload missing files", "intake"],
    [{ intakeConfirmed: false }, "Confirm details", "intake"],
    [{ exposureEscalations: 2, pricingEscalations: 1 }, "Review exposure exceptions", "reconstruction"],
    [{ pricingEscalations: 1 }, "Review pricing exceptions", "pricing"],
    [{ termsDrafted: true, releaseBlocked: true }, "Resolve governance hold", "terms"],
    [{ termsDrafted: true }, "Release terms", "terms"],
    [{ status: "Ready", termsDrafted: true, termsReleased: true }, "Approve and bind", "bind"],
    [{ status: "Bound" }, "View contract", "contract"],
    [{ termsEscalations: 1 }, "Review terms exceptions", "terms"],
    [{ exposureReady: true }, "Review technical pricing", "pricing"],
    [{ pricingComplete: true }, "Review terms", "terms"],
  ] satisfies Array<[Partial<DashboardSubmission>, string, string]>)(
    "maps %j to %s", (changes, label, step) => {
      expect(nextAction(row(changes))).toEqual({ label, step });
    },
  );
  it("uses the existing submission and underwriting routes", () => {
    expect(actionPath(row({ missingDocuments: true }))).toBe(`/submissions/${slip.treatyId}/edit`);
    expect(actionPath(row({ exposureReady: true }))).toBe(`/treaties/${slip.treatyId}/pricing`);
  });
});

describe("Home statistics and filters", () => {
  it("counts assigned reviews, deadlines, distinct renewals and governance", () => {
    const rows = [
      row({ id: "exposure", status: "Exceptions", exposureEscalations: 4, pricingEscalations: 3 }),
      row({ id: "terms", termsEscalations: 2, quoteDeadline: "2026-11-18", releaseBlocked: true, governanceStatus: "RED" }),
      row({ id: "past", quoteDeadline: "2026-11-09", inceptionDate: "2027-01-02" }),
      row({ id: "other", ownerId: "other", ownerName: "Other owner", status: "Exceptions", exposureEscalations: 9 }),
      row({ id: "bound", treatyKey: "bound", status: "Bound" }),
    ];
    const stats = dashboardStats(rows, user, now);
    expect(stats).toMatchObject({
      review: 3, dueThisWeek: 1,
      renewals: 1, daysToInception: 52, governanceStatus: "RED", releasesOnHold: 1, inSeason: true,
    });
    expect(stats.seasonProgress).toBeCloseTo(40 / 92);
    expect(filterDashboard(rows, "exceptions", user, now).map(item => item.id)).toEqual(["exposure", "terms"]);
    expect(filterDashboard(rows, "governance", user, now).map(item => item.id)).toEqual(["terms"]);
    expect(filterDashboard(rows, "review", user, now)).toHaveLength(3);
  });
  it("does not count another draft of a bound treaty as a renewal due", () => {
    expect(dashboardStats([row(), row({ status: "Bound" })], user, now).renewals).toBe(0);
  });
  it("clamps season progress, observes seasonal dates and derives AMBER instead of a fixed GREEN", () => {
    expect(dashboardStats([], user, new Date(2026, 8, 30)).seasonProgress).toBe(0);
    expect(dashboardStats([], user, new Date(2026, 8, 30)).inSeason).toBe(false);
    expect(dashboardStats([], user, new Date(2026, 9, 1)).inSeason).toBe(true);
    expect(dashboardStats([], user, new Date(2026, 11, 31)).seasonProgress).toBeCloseTo(91 / 92);
    expect(dashboardStats([], user, new Date(2027, 0, 1)).inSeason).toBe(false);
    expect(dashboardStats([row({ governanceStatus: "AMBER" })], user, now).governanceStatus).toBe("AMBER");
  });
  it("sorts latest updates first regardless of status without mutating its input", () => {
    const rows = [row({ id: "new", updatedAt: "2026-11-10T09:00:00Z" }),
      row({ id: "old-exception", status: "Exceptions", updatedAt: "2026-11-08T09:00:00Z" }),
      row({ id: "new-exception", status: "Exceptions" })];
    expect(sortDashboard(rows).map(item => item.id)).toEqual(["new", "new-exception", "old-exception"]);
    expect(rows[0].id).toBe("new");
  });
});

describe("Agravis work-first Home", () => {
  let container: HTMLDivElement;
  let root: Root;
  const open = vi.fn();
  const retry = vi.fn();
  const newSubmission = vi.fn();
  const assign = vi.fn().mockResolvedValue(undefined);
  const scenario = [
    row({ id: "draft", status: "Draft", intakeConfirmed: false, grossPremium: null, confidence: null, updatedAt: "2026-11-10T09:00:00Z" }),
    row({ id: "agravis", status: "Exceptions", pricingEscalations: 1 }),
    row({ id: "ready", status: "Ready", termsDrafted: true, termsReleased: true, confidence: 0.92 }),
  ];
  let currentTime = now;
  const render = async (rows = scenario, changes: { loading?: boolean; error?: string; exceptions?: DashboardExceptions } = {}) => {
    await act(async () => root.render(<HomeDashboard user={user} submissions={rows} query=""
      exceptions={changes.exceptions ?? { total: 1, pricing: 1, exposure: 0, terms: 0 }}
      loading={changes.loading ?? false} error={changes.error} onRetry={retry} onOpen={open}
      onNewSubmission={newSubmission} onAssign={assign} getNow={() => currentTime} renderActions={() => <button>Actions</button>} />));
  };
  beforeEach(() => {
    vi.useFakeTimers();
    currentTime = now;
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
  });
  it("renders four calculated cards, newest-first rows, correct pills and direct next actions", async () => {
    await render();
    expect(container.querySelectorAll("button.home-stat")).toHaveLength(4);
    expect([...container.querySelectorAll("tbody tr")].map(item => item.getAttribute("data-submission-id")))
      .toEqual(["draft", "agravis", "ready"]);
    expect([...container.querySelectorAll(".home-status")].map(item => item.textContent))
      .toEqual(["Draft", "Exceptions", "Ready"]);
    expect(container.querySelector(".home-status-exceptions")?.textContent).toBe("Exceptions");
    expect(container.querySelector(".home-confidence.low")?.textContent).toBe("0.86");
    expect(container.querySelector(".home-confidence.high")?.textContent).toBe("0.92");
    expect(container.querySelector("h1")?.textContent).toBe("Welcome Charlotte");
    const portrait = container.querySelector<HTMLImageElement>(".home-greeting > img");
    expect(portrait?.getAttribute("src")).toBe("/maya-chen.png");
    expect(portrait?.alt).toBe("Charlotte Waltson");
    expect(portrait?.nextElementSibling?.querySelector("h1")?.textContent).toBe("Welcome Charlotte");
    expect(container.querySelector(".home-greeting-copy p")?.textContent).toBe("Tuesday, 10 November 2026");
    expect(container.querySelector('button[aria-label="Exceptions open: 1, 1 pricing, 0 exposure"]')).not.toBeNull();
    await act(async () => container.querySelector<HTMLAnchorElement>('[data-submission-id="agravis"] .home-next-action')!.click());
    expect(open).toHaveBeenCalledWith(scenario[1]);
    await act(async () => container.querySelector<HTMLButtonElement>(".home-stat-exceptions")!.click());
    expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(container.querySelector(".home-hero")).toBeNull();
    expect(container.querySelector(".workflow-assurances")).toBeNull();
  });
  it("moves upload to the queue header and shows programme and cedent on separate lines", async () => {
    await render([row({ treatyName: "Weserstein Agri 2027" })]);
    expect(container.querySelector(".home-heading button")).toBeNull();
    const controls = container.querySelector(".home-queue-controls")!;
    const upload = controls.querySelector<HTMLButtonElement>("button")!;
    expect(upload.textContent?.trim()).toBe("Upload submission");
    expect(upload.className).toContain("secondary");
    expect(upload.querySelector("svg")).not.toBeNull();
    expect(upload.nextElementSibling?.getAttribute("aria-label")).toBe("Refresh submission queue");
    await act(async () => upload.click());
    expect(newSubmission).toHaveBeenCalledOnce();
    const cell = container.querySelector('td[data-label="Treaty"]')!;
    expect(cell.querySelector("a strong")?.textContent).toBe("Weserstein Agri 2027");
    expect(cell.querySelector("a")?.nextElementSibling?.textContent).toBe("Weserstein");
    expect(cell.querySelector(".home-broker")).toBeNull();
  });
  it("uses server exception totals independently of queue filters and removes company suffixes from owner labels", async () => {
    await render([row({ ownerId: null, ownerName: `${user.name} (Alpenkreuz Re)` })], {
      exceptions: { total: 9, pricing: 4, exposure: 3, terms: 2 },
    });
    expect(container.querySelector(".home-stat-exceptions .home-stat-value")?.textContent).toBe("9");
    expect(container.querySelector(".home-stat-exceptions .home-stat-detail")?.textContent).toBe("4 pricing · 3 exposure · 2 terms");
    expect(container.querySelector(".owner-picker-trigger")?.getAttribute("aria-label")).toContain(`: ${user.name}`);
    expect(container.querySelector(".owner-picker-trigger")?.textContent).not.toContain("(Alpenkreuz Re)");
    await act(async () => container.querySelector<HTMLButtonElement>(".home-stat-review")!.click());
    expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(container.querySelector(".home-stat-exceptions .home-stat-value")?.textContent).toBe("9");
  });
  it("toggles Updated, premium, confidence and alphabetical owner sorting, keeping missing values last", async () => {
    await render([
      row({ id: "a", status: "Exceptions", updatedAt: "2026-11-12T09:00:00+02:00", grossPremium: 2_000_000, confidence: .8, ownerName: "Zoe" }),
      row({ id: "b", updatedAt: "2026-11-12T06:00:00Z", grossPremium: 10_000_000, confidence: .95, ownerName: "alice" }),
      row({ id: "c", updatedAt: "2026-11-13T06:00:00Z", grossPremium: null, confidence: null, ownerName: "Bob" }),
    ]);
    const ids = () => [...container.querySelectorAll("tbody tr")].map(item => item.getAttribute("data-submission-id"));
    const click = async (label: string) => {
      const button = [...container.querySelectorAll<HTMLButtonElement>("thead button")].find(item => item.textContent === label)!;
      await act(async () => button.click());
      return button.parentElement!;
    };
    expect(ids()).toEqual(["c", "a", "b"]);
    expect(container.querySelector('th[aria-sort="descending"]')?.textContent).toBe("Updated");
    expect((await click("Updated")).getAttribute("aria-sort")).toBe("ascending");
    expect(ids()).toEqual(["b", "a", "c"]);
    await click("Updated");
    expect(ids()).toEqual(["c", "a", "b"]);
    for (const column of ["Gross premium", "Confidence"]) {
      await click(column);
      expect(ids()).toEqual(["a", "b", "c"]);
      await click(column);
      expect(ids()).toEqual(["b", "a", "c"]);
    }
    await click("Owner");
    expect(ids()).toEqual(["b", "c", "a"]);
    await click("Owner");
    expect(ids()).toEqual(["a", "c", "b"]);
  });
  it.each([12, 18])("keeps the Welcome Charlotte greeting at %i:00", async (hour) => {
    currentTime = new Date(2026, 10, 10, hour);
    await render();
    expect(container.querySelector("h1")?.textContent).toBe("Welcome Charlotte");
  });
  it("limits the queue to 10 and makes View all show the rest", async () => {
    await render(Array.from({ length: 13 }, (_, index) => row({ id: `row-${index}` })));
    expect(container.querySelectorAll("tbody tr")).toHaveLength(10);
    const viewAll = [...container.querySelectorAll("button")].find(button => button.textContent?.startsWith("View all"))!;
    await act(async () => viewAll.click());
    expect(container.querySelectorAll("tbody tr")).toHaveLength(13);
  });
  it("refreshes without resetting filters or sorting and prevents repeat refreshes while loading", async () => {
    const rows = [
      row({ id: "a", status: "Exceptions", pricingEscalations: 1, grossPremium: 1_000_000 }),
      row({ id: "b", status: "Exceptions", pricingEscalations: 1, grossPremium: 2_000_000 }),
      row({ id: "different-status", status: "InReview", pricingEscalations: 1 }),
      row({ id: "no-exceptions", status: "Exceptions" }),
    ];
    await render(rows);
    expect(container.querySelector(".home-queue-header")?.textContent).not.toContain("View all");
    await act(async () => container.querySelector<HTMLButtonElement>(".home-stat-exceptions")!.click());
    const status = container.querySelector<HTMLSelectElement>('[aria-label="Filter by status"]')!;
    await act(async () => {
      status.value = "Exceptions";
      status.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const premium = [...container.querySelectorAll<HTMLButtonElement>("thead button")]
      .find(button => button.textContent === "Gross premium")!;
    await act(async () => premium.click());
    await act(async () => premium.click());
    const ids = () => [...container.querySelectorAll("tbody tr")].map(item => item.getAttribute("data-submission-id"));
    expect(ids()).toEqual(["b", "a"]);
    const refresh = () => container.querySelector<HTMLButtonElement>('[aria-label="Refresh submission queue"]')!;
    await act(async () => refresh().click());
    expect(retry).toHaveBeenCalledOnce();
    await render(rows, { loading: true });
    expect(refresh().disabled).toBe(true);
    expect(refresh().textContent).toContain("Refreshing...");
    await act(async () => refresh().click());
    expect(retry).toHaveBeenCalledOnce();
    await render(rows.map(item => item.id === "a" ? { ...item, grossPremium: 3_000_000 } : item));
    expect(refresh().disabled).toBe(false);
    expect(status.value).toBe("Exceptions");
    expect(container.querySelector(".home-stat-exceptions")?.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector('th[aria-sort="descending"]')?.textContent).toBe("Gross premium");
    expect(ids()).toEqual(["a", "b"]);
  });
  it("renders email provenance and received time on newly arriving rows without remounting", async () => {
    await render([]);
    await render([row({ id: "email", source: "email", receivedAt: "2026-11-10T08:30:00Z",
      sender: { address: "andre@example.invalid", displayName: "Andre Lawson", company: "Wharfside Re Brokers" } }), row({ id: "upload" })]);
    expect(container.querySelector('[data-submission-id="email"] .home-source-badge')?.textContent)
      .toBe("Email · Andre Lawson, Wharfside Re Brokers");
    expect(container.querySelector('[data-submission-id="email"] time')?.getAttribute("dateTime")).toBe("2026-11-10T08:30:00Z");
    expect(container.querySelector('[data-submission-id="upload"] .home-source-badge')?.textContent).toBe("Upload");
  });
  it("searches the five-user directory, assigns another underwriter with Enter and offers self-assignment", async () => {
    const unassigned = row({ ownerId: null, ownerName: "Unassigned" });
    await render([unassigned]);
    const trigger = container.querySelector<HTMLButtonElement>(".owner-picker-trigger")!;
    expect(trigger.textContent).toBe("Unassigned");
    await act(async () => trigger.click());
    expect(document.querySelectorAll('.owner-picker-options [role="option"]')).toHaveLength(6);
    expect(document.querySelector(".owner-picker-popover")?.textContent).toContain("Kadji Bell");
    expect(document.querySelector(".owner-picker-popover")?.textContent).toContain("CharlotteW@Caldova27253403.onmicrosoft.com");
    const input = document.querySelector<HTMLInputElement>('[aria-label="Search underwriters"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "COLINB@");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.querySelectorAll('.owner-picker-options [role="option"]')).toHaveLength(1);
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(assign).toHaveBeenCalledWith(unassigned, "usr-colin");
    expect(document.querySelector(".owner-picker-popover")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await render([row({ ownerId: "usr-colin", ownerName: "Colin Ballinger" })]);
    expect(trigger.getAttribute("aria-label")).toContain(": Colin Ballinger");
    await act(async () => trigger.click());
    await act(async () => document.querySelector<HTMLButtonElement>(".owner-picker-self")!.click());
    expect(assign).toHaveBeenLastCalledWith(expect.objectContaining({ ownerId: "usr-colin" }), "usr-underwriter");
  });
  it("keeps the previous owner and surfaces failed saves; empty search results never unassign", async () => {
    assign.mockRejectedValueOnce(new Error("Storage unavailable"));
    await render([row({ ownerId: "usr-underwriter", ownerName: "Charlotte Waltson" })]);
    const trigger = container.querySelector<HTMLButtonElement>(".owner-picker-trigger")!;
    await act(async () => trigger.click());
    await act(async () => {
      [...document.querySelectorAll<HTMLButtonElement>('.owner-picker-options [role="option"]')]
        .find(button => button.textContent?.includes("Brooke Gray"))!.click();
    });
    expect(trigger.getAttribute("aria-label")).toContain(": Charlotte Waltson");
    expect(document.querySelector(".owner-picker-error")?.textContent).toBe("Storage unavailable");
    assign.mockClear();
    const input = document.querySelector<HTMLInputElement>('[aria-label="Search underwriters"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Nobody");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(assign).not.toHaveBeenCalled();
    expect(document.querySelector(".owner-picker-message")?.textContent).toBe("No matching underwriters.");
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector(".owner-picker-popover")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
  it("can clear an existing assignment", async () => {
    await render([row()]);
    await act(async () => container.querySelector<HTMLButtonElement>(".owner-picker-trigger")!.click());
    await act(async () => document.querySelector<HTMLButtonElement>('.owner-picker-options [role="option"]')!.click());
    expect(assign).toHaveBeenCalledWith(expect.anything(), null);
  });
  it("provides four loading cards and six skeleton rows without showing invented values", async () => {
    await render([], { loading: true });
    expect(container.querySelectorAll(".stat-value-skeleton")).toHaveLength(4);
    expect(container.querySelectorAll(".home-loading-rows > div")).toHaveLength(6);
    expect(container.textContent).not.toContain("All releases cleared");
  });
  it("reuses the step strip only in the empty state and opens the existing upload flow", async () => {
    await render([]);
    expect(container.textContent).toContain("No submissions yet");
    expect(container.querySelectorAll(".workflow-assurances > div")).toHaveLength(4);
    await act(async () => container.querySelector<HTMLButtonElement>(".home-empty .button")!.click());
    expect(newSubmission).toHaveBeenCalledOnce();
  });
  it("surfaces loading errors with Retry instead of showing an empty success state", async () => {
    await render([], { error: "Storage unavailable" });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Storage unavailable");
    expect(container.textContent).not.toContain("No submissions yet");
    await act(async () => container.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());
    expect(retry).toHaveBeenCalledOnce();
  });
});
