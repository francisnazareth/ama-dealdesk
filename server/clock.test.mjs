import { describe, expect, it } from "vitest";
import { calendarDate, daysUntil, getNow, relativeDays } from "./clock.mjs";

describe("shared real clock and calendar arithmetic", () => {
  it("uses the current instant by default, without a configurable business date", () => {
    const before = Date.now();
    expect(getNow().getTime()).toBeGreaterThanOrEqual(before);
    expect(getNow().getTime()).toBeLessThanOrEqual(Date.now());
  });
  it.each([
    ["2032-04-02", 4, "in 4 days"],
    ["2032-04-06", 0, "due today"],
    ["2032-04-07", -1, "overdue by 1 day"],
  ])("calculates deadlines from an injected instant %s", (date, days, label) => {
    const now = () => new Date(`${date}T23:59:00Z`);
    expect(daysUntil("2032-04-06", now(), "UTC")).toBe(days);
    expect(relativeDays(days)).toBe(label);
  });
  it("uses the user's calendar day across midnight and daylight saving, not elapsed 24-hour periods", () => {
    const instant = new Date("2032-04-06T01:00:00Z");
    expect(calendarDate(instant, "UTC")).toBe("2032-04-06");
    expect(calendarDate(instant, "America/New_York")).toBe("2032-04-05");
    expect(daysUntil("2032-04-06", instant, "America/New_York")).toBe(1);
    expect(daysUntil("2032-03-15", new Date("2032-03-14T05:30:00Z"), "America/New_York")).toBe(1);
    expect(() => daysUntil("2032-02-31", instant)).toThrow("valid quote deadline");
  });
});
