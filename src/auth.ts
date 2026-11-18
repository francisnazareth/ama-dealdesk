import type { DemoUser } from "./domain";
import underwriters from "./underwriters.json";
import organization from "../appsettings/organization.json";

export const DEMO_PASSWORD = "atlas-demo";
export const SESSION_STORAGE_KEY = "atlas.demo.session";
export function principalDisplayName(name: string): string {
  return name.trim().replace(/\s+\([^()]+\)$/, "");
}
const isCompanyEmail = (email: string) => /^[^\s@]+@[^\s@]+$/.test(email) &&
  email.toLowerCase().endsWith(`@${organization.emailDomain.toLowerCase()}`);
const roles: DemoUser["role"][] = ["Treaty Underwriter", "Underwriting Manager", "Senior Underwriter", "Pricing Actuary",
  "Model Risk Reviewer", "Compliance Reviewer", "Platform Administrator"];

export const demoUsers: DemoUser[] = [
  ...organization.users.map(user => {
    const role = roles.find(role => role === user.role);
    if (!role) throw new Error(`Unknown configured role for ${user.id}.`);
    return { id: user.id, name: user.name, email: user.upn ?? `${user.localPart}@${organization.emailDomain}`, role, initials: user.initials,
      ...(user.photoUrl ? { photoUrl: user.photoUrl } : {}) };
  }),
  ...underwriters.filter(user => user.id !== "usr-underwriter").map(user => ({
    ...user, role: "Treaty Underwriter" as const,
  })),
];

export function authenticateDemoUser(email: string, password: string): DemoUser {
  const normalizedEmail = email.trim().toLowerCase();
  const user = demoUsers.find(
    (candidate) => candidate.email.toLowerCase() === normalizedEmail,
  ) ?? demoUsers.find(candidate => candidate.id === underwriters.find(
    person => person.email.toLowerCase() === normalizedEmail,
  )?.id);
  if ((!user && !isCompanyEmail(normalizedEmail)) || !password) {
    throw new Error(`Enter an @${organization.emailDomain} email address or a listed underwriter's work email, and any password.`);
  }
  if (user) return user;

  const localPart = normalizedEmail.slice(0, normalizedEmail.indexOf("@"));
  const name = localPart
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ") || "Atlas User";
  const initials = name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return {
    id: `usr-atlas-${localPart}`,
    name,
    email: normalizedEmail,
    role: "Treaty Underwriter",
    initials,
  };
}

export function restoreDemoSession(serialized: string | null): DemoUser | null {
  if (!serialized) return null;
  try {
    const stored = JSON.parse(serialized) as { userId?: unknown; email?: unknown };
    if (typeof stored.userId !== "string") return null;
    const configuredUser = demoUsers.find((user) => user.id === stored.userId);
    if (configuredUser) return configuredUser;
    if (typeof stored.email !== "string") return null;
    const email = stored.email.replace(/@atlas\.ch$/i, `@${organization.emailDomain}`);
    if (!isCompanyEmail(email)) return null;
    return authenticateDemoUser(email, DEMO_PASSWORD);
  } catch {
    return null;
  }
}

export function serializeDemoSession(user: DemoUser): string {
  return JSON.stringify({ userId: user.id, email: user.email });
}

export function canRecordBindDecision(user: DemoUser): boolean {
  return user.role === "Treaty Underwriter";
}
