import { describe, expect, it } from "vitest";
import {
  authenticateDemoUser,
  canRecordBindDecision,
  DEMO_PASSWORD,
  demoUsers,
  principalDisplayName,
  restoreDemoSession,
  serializeDemoSession,
} from "./auth";
import underwriters from "./underwriters.json";

describe("demo authentication", () => {
  it.each([
    ["Charlotte Waltson (Alpenkreuz Re)", "Charlotte Waltson"],
    ["  Charlotte Waltson (Alpenkreuz Re)  ", "Charlotte Waltson"],
    ["Charlotte (Charlie) Waltson", "Charlotte (Charlie) Waltson"],
    ["Charlotte Waltson", "Charlotte Waltson"],
  ])("formats the principal display name %s without changing internal parentheses", (name, expected) => {
    expect(principalDisplayName(name)).toBe(expected);
  });
  it("authenticates every configured account with any password", () => {
    for (const user of demoUsers) {
      expect(authenticateDemoUser(user.email.toUpperCase(), "anything")).toEqual(user);
    }
  });

  it("keeps the existing underwriter identity for Charlotte's login and saved Maya sessions", () => {
    const user = authenticateDemoUser(" CHARLOETTE@ALPENKREUZ.CH ", DEMO_PASSWORD);
    expect(user).toEqual({
      id: "usr-underwriter",
      name: "Charlotte Waltson",
      email: "charloette@alpenkreuz.ch",
      role: "Treaty Underwriter",
      initials: "CW",
      photoUrl: "/maya-chen.png",
    });
    expect(restoreDemoSession(JSON.stringify({
      userId: "usr-underwriter", email: "maya.chen@alpenkreuz.ch",
    }))).toEqual(user);
  });

  it("creates an underwriter profile for any alpenkreuz.ch email", () => {
    expect(authenticateDemoUser("john.smith@alpenkreuz.ch", "any password")).toEqual({
      id: "usr-atlas-john.smith",
      name: "John Smith",
      email: "john.smith@alpenkreuz.ch",
      role: "Treaty Underwriter",
      initials: "JS",
    });
  });

  it("maps listed work emails to stable underwriter identities without accepting arbitrary tenant accounts", () => {
    for (const person of underwriters) {
      const user = authenticateDemoUser(` ${person.email.toUpperCase()} `, DEMO_PASSWORD);
      expect(user).toMatchObject({ id: person.id, name: person.name, role: "Treaty Underwriter" });
      expect(restoreDemoSession(serializeDemoSession(user))).toEqual(user);
    }
    expect(authenticateDemoUser(underwriters[0].email, DEMO_PASSWORD)).toEqual(demoUsers[0]);
    expect(() => authenticateDemoUser("unknown@Caldova27253403.onmicrosoft.com", DEMO_PASSWORD)).toThrow();
  });

  it("rejects other email domains and empty passwords", () => {
    expect(() => authenticateDemoUser("unknown@example.com", DEMO_PASSWORD)).toThrow();
    expect(() => authenticateDemoUser("maya.chen@atlas.ch", DEMO_PASSWORD)).toThrow("@alpenkreuz.ch");
    expect(() => authenticateDemoUser(demoUsers[0].email, "")).toThrow();
  });

  it("restores only known user identifiers", () => {
    expect(restoreDemoSession(serializeDemoSession(demoUsers[1]))).toEqual(demoUsers[1]);
    expect(restoreDemoSession('{"userId":"unknown"}')).toBeNull();
    expect(restoreDemoSession("invalid-json")).toBeNull();
  });

  it("restores dynamically created alpenkreuz.ch users", () => {
    const user = authenticateDemoUser("new.user@alpenkreuz.ch", "password");
    expect(restoreDemoSession(serializeDemoSession(user))).toEqual(user);
  });

  it("migrates existing sessions without changing user IDs or role-specific access", () => {
    expect(restoreDemoSession(JSON.stringify({
      userId: "usr-manager", email: "elena.rossi@atlas.ch",
    }))).toEqual(demoUsers[1]);
    const restored = restoreDemoSession(JSON.stringify({
      userId: "usr-atlas-john.smith", email: "john.smith@atlas.ch",
    }));
    expect(restored).toMatchObject({
      id: "usr-atlas-john.smith", email: "john.smith@alpenkreuz.ch",
    });
  });

  it("restricts final bind decisions to treaty underwriters", () => {
    expect(canRecordBindDecision(demoUsers[0])).toBe(true);
    expect(demoUsers.filter(user => user.role !== "Treaty Underwriter")
      .every(user => !canRecordBindDecision(user))).toBe(true);
  });

  it("restores the configured supervisor photo without granting bind authority", () => {
    const senior = demoUsers.find(user => user.role === "Senior Underwriter")!;
    const user = authenticateDemoUser(senior.email, DEMO_PASSWORD);
    expect(user.photoUrl).toBe("/images/kian-photo.jpg");
    expect(restoreDemoSession(serializeDemoSession(user))).toEqual(user);
    expect(canRecordBindDecision(user)).toBe(false);
  });
});
