import { isDeepStrictEqual } from "node:util";

function approvedHouseStandard(clause) {
  return clause.isHouseStandard && clause.status === "approved" &&
    typeof clause.text === "string" && clause.text.trim().length > 0;
}

export function normalizeClauseLibrary(library) {
  if (!Array.isArray(library?.clauses)) {
    throw new TypeError("The clause library must contain a clauses array.");
  }
  const unique = new Map();
  for (const clause of library.clauses) {
    if (typeof clause.clauseId !== "string" || !clause.clauseId ||
      typeof clause.version !== "string" || !clause.version) {
      throw new TypeError("Each library clause requires an ID and version.");
    }
    const key = JSON.stringify([clause.clauseId, clause.version]);
    if (unique.has(key) && !isDeepStrictEqual(unique.get(key), clause)) {
      throw new TypeError(`Conflicting clause ${clause.clauseId} v${clause.version}.`);
    }
    unique.set(key, clause);
  }
  const clauses = [...unique.values()].map(clause => ({
    ...clause,
    isHouseStandard: clause.standard === true,
    ...(!clause.standard && clause.variantOf ? { houseStandardEquivalent: clause.variantOf } : {}),
  }));
  for (const clause of clauses.filter(item => item.houseStandardEquivalent)) {
    const equivalents = clauses.filter(item => item.clauseId === clause.houseStandardEquivalent &&
      approvedHouseStandard(item));
    if (equivalents.length !== 1) {
      throw new TypeError(`Clause ${clause.clauseId} requires one approved house standard ${clause.houseStandardEquivalent}.`);
    }
  }
  return { ...library, clauses };
}

export function getHouseStandardClause(library, clauseId, version) {
  const { clauses } = normalizeClauseLibrary(library);
  const source = clauses.filter(item => item.clauseId === clauseId && (!version || item.version === version));
  if (source.length > 1) throw new TypeError(`The source version of clause ${clauseId} is ambiguous.`);
  const equivalent = source[0]?.isHouseStandard ? null : source[0]?.houseStandardEquivalent;
  return equivalent ? clauses.find(item => item.clauseId === equivalent && approvedHouseStandard(item)) : null;
}
