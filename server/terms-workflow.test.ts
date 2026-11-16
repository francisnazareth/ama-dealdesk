import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  editTermsDraft,
  escalationKey,
  materializeTermsDraft,
  releaseTermsDraft,
  resolveTermsEscalation,
} from "./terms-workflow.mjs";
import { validateContract } from "./contract-validator.mjs";

const library = {
  clauses: [
    {
      clauseId: "CL-EXC-020",
      version: "2.1",
      title: "Standard terrorism exclusion",
      category: "exclusion",
      status: "approved",
      standard: true,
      text: "Approved standard wording.",
    },
  ],
};

function draft() {
  return {
    id: "td-TR-1-v1",
    partitionKey: "TR-1",
    treatyId: "TR-1",
    requestId: "TDR-1",
    correlationId: "corr-1",
    status: "AWAITING_UNDERWRITER_APPROVAL",
    draftVersion: "0.1",
    clauseLibraryVersion: "2026.4",
    draftingRulesVersion: "2026.4",
    layers: [
      {
        layer: "Layer 1",
        limit: 50_000_000,
        slipRateOnLine: 0.18,
        agreedRateOnLine: 0.225,
        technicalRateOnLine: 0.2397,
        agreedToTechnicalRatio: 0.9387,
        depositPremium: 11_250_000,
        adjustmentRateOfGnpi: 0.009,
      },
    ],
    premium: {
      depositPremiumTotal: 11_250_000,
      slipDepositPremiumTotal: 9_000_000,
      minimumAndDeposit: 10_125_000,
      gnpiEstimate: 1_250_000_000,
    },
    clauses: [
      {
        clauseId: "CL-EXC-021",
        version: "1.0",
        source: "slip",
        title: "Non-standard terrorism exclusion",
        text: "Broker wording.",
      },
    ],
    escalations: [
      {
        rule: "rate_below_technical_authority",
        layer: "Layer 1",
        agreed: 0.225,
        technical: 0.2397,
        ratio: 0.9387,
      },
      {
        rule: "non_standard_clause",
        clauseId: "CL-EXC-021",
        standardAlternative: "CL-EXC-020",
      },
    ],
    approvals: [],
    automaticActions: [],
    changesVsSlip: [],
    auditEvents: [],
    provenance: { agentVersion: "1.0.0" },
  };
}

describe("terms drafting L3 workflow", () => {
  it("uses the confirmed quoted premium without rounding it back to the broker premium", () => {
    const request = JSON.parse(readFileSync(resolve("terms-drafting-seed/70_terms_drafting_request.json"), "utf8"));
    const expected = JSON.parse(readFileSync(resolve("terms-drafting-seed/97_expected_terms_draft.json"), "utf8"));
    request.layerDecisions[0].agreedRateOnLine = .239712345;
    request.layerDecisions[0].quotedPremium = .239712345 * expected.layers[0].limit;
    const quoted = materializeTermsDraft(request, expected, "sha256:quote");
    expect(quoted.layers[0].agreedRateOnLine).toBe(.239712345);
    expect(quoted.layers[0].depositPremium).toBe(request.layerDecisions[0].quotedPremium);
    expect(() => validateContract("terms-draft", quoted)).not.toThrow();
  });

  it("materializes the deterministic JSON demo draft from pricing decisions", () => {
    const request = JSON.parse(
      readFileSync(resolve("terms-drafting-seed/70_terms_drafting_request.json"), "utf8"),
    );
    const expected = JSON.parse(
      readFileSync(resolve("terms-drafting-seed/97_expected_terms_draft.json"), "utf8"),
    );
    const draft = materializeTermsDraft(
      request,
      expected,
      "sha256:177e8b8cf363c96bf4b6c38c950ce3644e4a3ca28dc55b1aa1c99b37d7134303",
      "2026-11-08T11:05:00Z",
    );

    expect(() => validateContract("terms-draft", draft)).not.toThrow();
    expect(draft).toMatchObject({
      id: "td-SUB-20261105-9F1C7DCC-v1",
      status: "AWAITING_UNDERWRITER_APPROVAL",
      premium: { depositPremiumTotal: 36000000 },
    });
    expect(draft.layers).toHaveLength(4);
    expect(draft.documentId).toBe(
      "terms-doc-SUB-20261105-9F1C7DCC-v0-1",
    );
    expect(draft.documentHash).toMatch(/^sha256:[a-f0-9]{64}$/);
  });

  it("saves section edits as a new auditable draft version", () => {
    const request = JSON.parse(
      readFileSync(resolve("terms-drafting-seed/70_terms_drafting_request.json"), "utf8"),
    );
    const expected = JSON.parse(
      readFileSync(resolve("terms-drafting-seed/97_expected_terms_draft.json"), "utf8"),
    );
    const value = materializeTermsDraft(
      request,
      expected,
      "sha256:177e8b8cf363c96bf4b6c38c950ce3644e4a3ca28dc55b1aa1c99b37d7134303",
      "2026-11-08T11:05:00Z",
    );
    const { updated } = editTermsDraft({
      draft: value,
      clauses: value.clauses.map((clause) =>
        clause.clauseId === "CL-EXC-021"
          ? {
              clauseId: clause.clauseId,
              title: "Edited exclusion",
              text: "Edited approved wording.",
            }
          : clause,
      ),
      subjectivities: value.subjectivities.map((item, index) => ({
        ...item,
        text: index === 0 ? "Edited condition." : item.text,
      })),
      actor: { email: "maya.chen@alpenkreuz.ch" },
      reason: "Updated the final wording.",
      occurredAt: "2026-11-08T13:00:00Z",
    });

    expect(updated).toMatchObject({
      id: "td-SUB-20261105-9F1C7DCC-v0-2",
      draftVersion: "0.2",
      supersedesDraftId: "td-SUB-20261105-9F1C7DCC-v1",
      documentId: "terms-doc-SUB-20261105-9F1C7DCC-v0-2",
    });
    expect(updated.subjectivities[0].text).toBe("Edited condition.");
    expect(
      updated.clauses.find((clause) => clause.clauseId === "CL-EXC-021"),
    ).toMatchObject({
      title: "Edited exclusion",
      text: "Edited approved wording.",
    });
    expect(updated.documentHash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(updated.auditEvents.at(-1)?.eventType).toBe("TermsDraftEdited");
    expect(() => validateContract("terms-draft", updated)).not.toThrow();
  });

  it("requires a SeniorUnderwriter to approve a rate referral", () => {
    const value = draft();
    expect(() =>
      resolveTermsEscalation({
        draft: value,
        escalationKey: escalationKey(value.escalations[0]),
        input: { action: "APPROVE", reason: "Commercially justified." },
        actor: {
          email: "maya.chen@alpenkreuz.ch",
          role: "TreatyUnderwriter",
        },
        clauseLibrary: library,
      }),
    ).toThrow("SeniorUnderwriter");
  });

  it("rejects the non-standard clause and creates draft v0.2", () => {
    const value = draft();
    const { updated } = resolveTermsEscalation({
      draft: value,
      escalationKey: escalationKey(value.escalations[1]),
      input: {
        action: "REJECT",
        reason: "Use the approved house wording.",
        alternativeClauseId: "CL-EXC-020",
      },
      actor: {
        email: "maya.chen@alpenkreuz.ch",
        role: "TreatyUnderwriter",
      },
      clauseLibrary: library,
      occurredAt: "2026-11-08T12:00:00Z",
    });
    expect(updated.draftVersion).toBe("0.2");
    expect(updated.escalations).toHaveLength(1);
    expect(updated.clauses.map((clause) => clause.clauseId)).toEqual([
      "CL-EXC-020",
    ]);
  });

  it("blocks release until all escalations resolve", () => {
    expect(() =>
      releaseTermsDraft({
        draft: draft(),
        actor: { email: "maya.chen@alpenkreuz.ch", role: "TreatyUnderwriter" },
      }),
    ).toThrow("unresolved");
    const ready = {
      ...draft(),
      status: "READY_FOR_RELEASE",
      approvals: draft().escalations.map((escalation) => ({
        kind: "ESCALATION",
        escalationKey: escalationKey(escalation),
      })),
      documentId: "terms.docx",
      documentHash: "sha256:abc",
    };
    const { updated } = releaseTermsDraft({
      draft: ready,
      actor: { email: "maya.chen@alpenkreuz.ch", role: "TreatyUnderwriter" },
      occurredAt: "2026-11-08T12:30:00Z",
    });
    expect(updated.status).toBe("RELEASED");
    expect(updated.draftVersion).toBe("0.2");
  });
});
