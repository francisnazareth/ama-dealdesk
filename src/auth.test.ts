import { describe, expect, it } from "vitest";
import {
  authenticateDemoUser,
  canRecordBindDecision,
  DEMO_PASSWORD,
  demoUsers,
  restoreDemoSession,
  serializeDemoSession,
} from "./auth";

describe("demo authentication", () => {
  it("authenticates every configured account with any password", () => {
    for (const user of demoUsers) {
      expect(authenticateDemoUser(user.email.toUpperCase(), "anything")).toEqual(user);
    }
  });

  it("creates an underwriter profile for any atlas.ch email", () => {
    expect(authenticateDemoUser("john.smith@atlas.ch", "any password")).toEqual({
      id: "usr-atlas-john.smith",
      name: "John Smith",
      email: "john.smith@atlas.ch",
      role: "Treaty Underwriter",
      initials: "JS",
    });
  });

  it("rejects non-atlas emails and empty passwords", () => {
    expect(() => authenticateDemoUser("unknown@example.com", DEMO_PASSWORD)).toThrow();
    expect(() => authenticateDemoUser(demoUsers[0].email, "")).toThrow();
  });

  it("restores only known user identifiers", () => {
    expect(restoreDemoSession(serializeDemoSession(demoUsers[1]))).toEqual(demoUsers[1]);
    expect(restoreDemoSession('{"userId":"unknown"}')).toBeNull();
    expect(restoreDemoSession("invalid-json")).toBeNull();
  });

  it("restores dynamically created atlas.ch users", () => {
    const user = authenticateDemoUser("new.user@atlas.ch", "password");
    expect(restoreDemoSession(serializeDemoSession(user))).toEqual(user);
  });

  it("restricts final bind decisions to treaty underwriters", () => {
    expect(canRecordBindDecision(demoUsers[0])).toBe(true);
    expect(demoUsers.slice(1).every((user) => !canRecordBindDecision(user))).toBe(true);
  });
});
