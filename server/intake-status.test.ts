import { describe, expect, it } from "vitest";
import {
  createIntakeResult,
  deriveIntakeStatus,
  INTAKE_STATUSES,
} from "./intake-status.mjs";

const requiredDocumentTypes = [
  "broker_slip",
  "exposure_schedule",
  "loss_triangles",
  "cat_model_outputs",
];

function completedState(overrides = {}) {
  return {
    requiredDocumentTypes,
    documents: requiredDocumentTypes.map((documentType) => ({
      documentType,
      state: "ready",
      fileName: `${documentType}.dat`,
    })),
    issues: [],
    schemaValidationErrors: [],
    reconciliationBreaches: [],
    overallConfidence: 0.98,
    treatyDetailsConfirmed: false,
    handoffBuilt: false,
    ...overrides,
  };
}

describe("deriveIntakeStatus", () => {
  it("awaits missing required documents", () => {
    const state = completedState({
      documents: completedState().documents.slice(0, 3),
    });

    expect(deriveIntakeStatus(state).status).toBe(
      INTAKE_STATUSES.INCOMPLETE_AWAITING_DOCUMENTS,
    );
    expect(deriveIntakeStatus(state).reasons[0].code).toBe(
      "required_documents_missing",
    );
  });

  it("awaits unfinished Stage A processing", () => {
    const state = completedState({
      documents: completedState().documents.map((document, index) =>
        index === 0 ? { ...document, state: "processing" } : document,
      ),
    });

    expect(deriveIntakeStatus(state).status).toBe(
      INTAKE_STATUSES.INCOMPLETE_AWAITING_DOCUMENTS,
    );
  });

  it("blocks schema failures", () => {
    const result = deriveIntakeStatus(
      completedState({ schemaValidationErrors: ["exposure:/records/0"] }),
    );

    expect(result.status).toBe(INTAKE_STATUSES.BLOCKED_HUMAN_REVIEW);
    expect(result.reasons[0].code).toBe("schema_validation_failed");
  });

  it("blocks deterministic reconciliation breaches", () => {
    expect(
      deriveIntakeStatus(
        completedState({ reconciliationBreaches: ["exposure-total"] }),
      ).status,
    ).toBe(INTAKE_STATUSES.BLOCKED_HUMAN_REVIEW);
  });

  it("blocks configured layer-term mismatches", () => {
    const result = deriveIntakeStatus(
      completedState({
        issues: [
          {
            id: "layer-mismatch",
            severity: "critical",
            category: "layer_terms_mismatch",
          },
        ],
      }),
    );

    expect(result.status).toBe(INTAKE_STATUSES.BLOCKED_HUMAN_REVIEW);
  });

  it("carries a Bavaria-style threshold issue without blocking", () => {
    const result = deriveIntakeStatus(
      completedState({
        issues: [
          {
            id: "bavaria-growth",
            severity: "critical",
            category: "threshold",
            blocking: false,
          },
        ],
      }),
    );

    expect(result.status).toBe(INTAKE_STATUSES.INTAKE_COMPLETE);
  });

  it("blocks overall confidence below 70 percent", () => {
    expect(
      deriveIntakeStatus(
        completedState({ overallConfidence: 0.69 }),
      ).status,
    ).toBe(INTAKE_STATUSES.BLOCKED_HUMAN_REVIEW);
  });

  it("completes intake before treaty confirmation and handoff", () => {
    expect(deriveIntakeStatus(completedState()).status).toBe(
      INTAKE_STATUSES.INTAKE_COMPLETE,
    );
  });

  it("becomes ready only after confirmation and handoff creation", () => {
    expect(
      deriveIntakeStatus(
        completedState({
          treatyDetailsConfirmed: true,
          handoffBuilt: true,
        }),
      ).status,
    ).toBe(INTAKE_STATUSES.READY_FOR_EXPOSURE_RECONSTRUCTION);
  });

  it("creates immutable versioned results with hashes", () => {
    const result = createIntakeResult({
      submissionId: "SUB-1",
      version: 3,
      state: completedState(),
      previousIntakeResultId: "INTAKE-OLD",
      createdAt: "2026-11-05T12:00:00.000Z",
    });

    expect(result.intakeResultId).toMatch(/^INTAKE-/);
    expect(result.version).toBe(3);
    expect(result.previousIntakeResultId).toBe("INTAKE-OLD");
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
  });
});
