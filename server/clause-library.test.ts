import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getHouseStandardClause, normalizeClauseLibrary } from "./clause-library.mjs";
import { validateContract } from "./contract-validator.mjs";

describe("house-standard clause mapping", () => {
  it.each([
    join("terms-drafting-seed", "71_clause_library.json"),
    join("sample-documents", "agravis", "agravis-seed-data", "71_clause_library.json"),
    join("sample-documents", "nordmarsch-inputs", "nordmarsch-seed-data", "71_clause_library.json"),
  ])("loads the existing 2026.4 house standard and mapping without changing source data: %s", async path => {
    const bytes = await readFile(path, "utf8");
    const source = JSON.parse(bytes);
    const before = structuredClone(source);
    const loaded = normalizeClauseLibrary(source);
    const standard = getHouseStandardClause(loaded, "CL-EXC-021", "1.0");
    expect(loaded.version).toBe("2026.4");
    expect(standard).toMatchObject({
      clauseId: "CL-EXC-020", version: "2.1", status: "approved", standard: true, isHouseStandard: true,
    });
    expect(standard?.text).toBe(before.clauses.find(item => item.clauseId === "CL-EXC-020").text);
    expect(standard?.text.trim().length).toBeGreaterThan(0);
    expect(loaded.clauses.find(item => item.clauseId === "CL-EXC-021")).toMatchObject({
      isHouseStandard: false, houseStandardEquivalent: "CL-EXC-020",
    });
    expect(normalizeClauseLibrary(loaded)).toEqual(loaded);
    expect(loaded.clauses).toHaveLength(source.clauses.length);
    expect(source).toEqual(before);
  });

  it("uses the mapping data for other clause IDs and refuses missing or unapproved equivalents", () => {
    const library = { clauses: [
      { clauseId: "CUSTOM-1", version: "1", standard: false, variantOf: "HOUSE-9", text: "Broker text." },
      { clauseId: "HOUSE-9", version: "3", standard: true, status: "approved", text: "Approved house text." },
    ] };
    expect(getHouseStandardClause(library, "CUSTOM-1")?.clauseId).toBe("HOUSE-9");
    expect(getHouseStandardClause(library, "HOUSE-9")).toBeNull();
    expect(() => normalizeClauseLibrary({ clauses: [library.clauses[0]] })).toThrow("approved house standard");
    expect(() => normalizeClauseLibrary({
      clauses: [library.clauses[0], { ...library.clauses[1], status: "withdrawn" }],
    })).toThrow("approved house standard");
  });

  it("keys loaded clauses by ID and version without overwriting conflicting wording", () => {
    const clause = { clauseId: "HOUSE-9", version: "3", standard: true, status: "approved", text: "Existing wording." };
    expect(normalizeClauseLibrary({ clauses: [clause, { ...clause }] }).clauses).toHaveLength(1);
    expect(() => normalizeClauseLibrary({
      clauses: [clause, { ...clause, text: "Different wording." }],
    })).toThrow("Conflicting clause");
    expect(clause.text).toBe("Existing wording.");
  });

  it("seeds an attributed, versioned mapping audit without claiming a source-wording update", async () => {
    const event = JSON.parse(await readFile(join("terms-drafting-seed", "71_clause_library_audit.jsonl"), "utf8"));
    expect(() => validateContract("audit-event", event)).not.toThrow();
    expect(event).toMatchObject({
      type: "ClauseLibraryUpdated",
      actor: { type: "system", name: "clause-library-loader" },
      payload: {
        isSample: true, libraryVersion: "2026.4", sourceLibraryUnchanged: true,
        clauseId: "CL-EXC-021", isHouseStandard: false, houseStandardEquivalent: "CL-EXC-020",
      },
    });
  });
});
