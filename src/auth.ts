import type { DemoUser } from "./domain";
import underwriters from "./underwriters.json";

export const DEMO_PASSWORD = "atlas-demo";
export const SESSION_STORAGE_KEY = "atlas.demo.session";
const COMPANY_EMAIL_PATTERN = /^[^\s@]+@alpenkreuz\.ch$/i;

export const demoUsers: DemoUser[] = [
  {
    id: "usr-underwriter",
    name: "Charlotte Waltson",
    email: "charloette@alpenkreuz.ch",
    role: "Treaty Underwriter",
    initials: "CW",
  },
  {
    id: "usr-manager",
    name: "Elena Rossi",
    email: "elena.rossi@alpenkreuz.ch",
    role: "Underwriting Manager",
    initials: "ER",
  },
  {
    id: "usr-pricing",
    name: "Noah Williams",
    email: "noah.williams@alpenkreuz.ch",
    role: "Pricing Actuary",
    initials: "NW",
  },
  {
    id: "usr-model-risk",
    name: "Aisha Rahman",
    email: "aisha.rahman@alpenkreuz.ch",
    role: "Model Risk Reviewer",
    initials: "AR",
  },
  {
    id: "usr-compliance",
    name: "Lucas Meyer",
    email: "lucas.meyer@alpenkreuz.ch",
    role: "Compliance Reviewer",
    initials: "LM",
  },
  {
    id: "usr-admin",
    name: "Sofia Andersson",
    email: "sofia.andersson@alpenkreuz.ch",
    role: "Platform Administrator",
    initials: "SA",
  },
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
  if ((!user && !COMPANY_EMAIL_PATTERN.test(normalizedEmail)) || !password) {
    throw new Error("Enter an @alpenkreuz.ch email address or a listed underwriter's work email, and any password.");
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
    const email = stored.email.replace(/@atlas\.ch$/i, "@alpenkreuz.ch");
    if (!COMPANY_EMAIL_PATTERN.test(email)) return null;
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
