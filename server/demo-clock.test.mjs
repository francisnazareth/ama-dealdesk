import { describe, expect, it } from "vitest";
import { applyDemoToday, businessToday, calendarDate, daysUntil } from "./demo-clock.mjs";

describe("shared demo business clock", () => {
  it("uses the configured calendar day independently of the real clock, or real today when unset", () => {
    const now = new Date(2026, 9, 3, 23, 59);
    expect(calendarDate(businessToday("2026-12-07", now))).toBe("2026-12-07");
    expect(businessToday("", now)).toBe(now);
    expect(daysUntil("2026-12-11", businessToday("2026-12-07", now))).toBe(4);
  });
  it("rejects malformed or rolled-over configuration rather than silently using real today", () => {
    for (const value of ["2026-02-31", "2026-13-01", "2026-12-7", "tomorrow", " "]) {
      expect(() => businessToday(value)).toThrow("ATLAS_DEMO_TODAY");
    }
  });
  it("overrides a build-time date with the runtime value and clears it when unset", () => {
    const html = '<head><meta name="atlas-demo-today" content="2026-12-07" /></head>';
    expect(applyDemoToday(html, "2026-12-11")).toContain('content="2026-12-11"');
    expect(applyDemoToday(html)).toContain('content=""');
    expect(() => applyDemoToday(html, '"><script>')).toThrow("ATLAS_DEMO_TODAY");
  });
});
