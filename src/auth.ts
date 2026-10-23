import type { DemoUser } from "./domain";

export const DEMO_PASSWORD = "atlas-demo";
export const SESSION_STORAGE_KEY = "atlas.demo.session";
const ATLAS_EMAIL_PATTERN = /^[^\s@]+@atlas\.ch$/i;

export const demoUsers: DemoUser[] = [
  {
    id: "usr-underwriter",
    name: "Maya Chen",
    email: "maya.chen@atlas.ch",
    role: "Treaty Underwriter",
    initials: "MC",
  },
  {
    id: "usr-manager",
    name: "Elena Rossi",
    email: "elena.rossi@atlas.ch",
    role: "Underwriting Manager",
    initials: "ER",
  },
  {
    id: "usr-pricing",
    name: "Noah Williams",
    email: "noah.williams@atlas.ch",
    role: "Pricing Actuary",
    initials: "NW",
  },
  {
    id: "usr-model-risk",
    name: "Aisha Rahman",
    email: "aisha.rahman@atlas.ch",
    role: "Model Risk Reviewer",
    initials: "AR",
  },
  {
    id: "usr-compliance",
    name: "Lucas Meyer",
    email: "lucas.meyer@atlas.ch",
    role: "Compliance Reviewer",
    initials: "LM",
  },
  {
    id: "usr-admin",
    name: "Sofia Andersson",
    email: "sofia.andersson@atlas.ch",
    role: "Platform Administrator",
    initials: "SA",
  },
];

export function authenticateDemoUser(email: string, password: string): DemoUser {
  const normalizedEmail = email.trim().toLowerCase();
  if (!ATLAS_EMAIL_PATTERN.test(normalizedEmail) || !password) {
    throw new Error("Enter an @atlas.ch email address and any password.");
  }

  const user = demoUsers.find(
    (candidate) => candidate.email.toLowerCase() === normalizedEmail,
  );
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
    if (typeof stored.email !== "string" || !ATLAS_EMAIL_PATTERN.test(stored.email)) return null;
    return authenticateDemoUser(stored.email, DEMO_PASSWORD);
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
