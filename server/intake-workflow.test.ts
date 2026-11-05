import { describe, expect, it } from "vitest";
import {
  assertCanStartUnderwriting,
  buildExposureReconstructionRequest,
  expectedIdempotencyKey,
  orchestrationStartedEvent,
  StartUnderwritingConflict,
} from "./intake-workflow.mjs";
import { validateContract } from "./contract-validator.mjs";

const artifact = (name: string) => ({
  artifactId: `${name}-1`,
  schemaName: name,
  schemaVersion: "1.0.0",
  uri: `https://storage.example/${name}.json`,
  sha256: "a".repeat(64),
});

function completeIntake() {
  return {
    intakeResultId: "INTAKE-1",
    submissionId: "SUB-1",
    version: 4,
    status: "INTAKE_COMPLETE",
    treatyDetailsConfirmed: true,
    normalizedArtifacts: {
      treatyTerms: artifact("treatyTerms"),
      exposure: artifact("exposure"),
      lossHistory: artifact("lossHistory"),
      catModelResults: artifact("catModelResults"),
    },
    issues: [
      {
        id: "bavaria-growth",
        severity: "warning",
        category: "threshold",
        message: "Bavaria TIV increased 14.3%",
      },
    ],
    overallConfidence: 0.97,
  };
}

describe("start underwriting workflow", () => {
  it("rejects stale intake results with the latest status", () => {
    expect(() =>
      assertCanStartUnderwriting({
        requestedIntakeResultId: "INTAKE-OLD",
        requestedVersion: 3,
        latestIntakeResult: completeIntake(),
        idempotencyKey: "SUB-1:4",
        expectedIdempotencyKey: "SUB-1:4",
      }),
    ).toThrow(StartUnderwritingConflict);

    try {
      assertCanStartUnderwriting({
        requestedIntakeResultId: "INTAKE-OLD",
        requestedVersion: 3,
        latestIntakeResult: completeIntake(),
        idempotencyKey: "SUB-1:4",
        expectedIdempotencyKey: "SUB-1:4",
      });
    } catch (error) {
      expect(error).toMatchObject({
        statusCode: 409,
        latestIntakeResult: { intakeResultId: "INTAKE-1", version: 4 },
      });
    }
  });

  it("requires the deterministic idempotency key", () => {
    expect(() =>
      assertCanStartUnderwriting({
        requestedIntakeResultId: "INTAKE-1",
        requestedVersion: 4,
        latestIntakeResult: completeIntake(),
        idempotencyKey: "wrong",
        expectedIdempotencyKey: "SUB-1:4",
      }),
    ).toThrow("valid Idempotency-Key");
  });

  it("builds a typed reference-only handoff", () => {
    const request = buildExposureReconstructionRequest({
      submissionId: "SUB-1",
      intakeResult: completeIntake(),
      draft: {
        normalizedArtifactSummaries: {
          exposure: {
            confidence: 1,
            totals: { tivTotal: 434_000_000_000 },
          },
          treatyTerms: { confidence: 1 },
          lossHistory: { confidence: 1 },
          catModelResults: { confidence: 1 },
        },
      },
      createdAt: "2026-11-05T13:00:00.000Z",
    });

    expect(request.schemaVersion).toBe("1.0.0");
    expect(request.inputs.exposure.uri).toContain("exposure.json");
    expect(request.exposureSummary.totals.tivTotal).toBe(434_000_000_000);
    expect(request.escalationThresholds.exposureDeltaPct).toBe(0.1);
    expect(request.issuesCarriedForward[0].id).toBe("bavaria-growth");
    expect(JSON.stringify(request)).not.toContain("\"records\"");
    expect(request.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(
      validateContract("exposure-reconstruction-request", request),
    ).toBe(request);
  });

  it("uses one stable idempotency key per intake version", () => {
    expect(expectedIdempotencyKey("SUB-1", 4)).toBe("SUB-1:4");
  });

  it("builds an orchestration event referencing the handoff", () => {
    const request = buildExposureReconstructionRequest({
      submissionId: "SUB-1",
      intakeResult: completeIntake(),
      draft: { normalizedArtifactSummaries: {} },
    });
    const event = orchestrationStartedEvent({
      request,
      requestBlobUrl: "https://storage.example/handoff.json",
      requestBlobSha256: "b".repeat(64),
    });

    expect(event.messageType).toBe("treaty.orchestration.started");
    expect(event.payload.nextAgent).toBe("exposure-reconstruction");
    expect(event.payload.request.sha256).toBe("b".repeat(64));
    expect(validateContract("agent-message-envelope", event)).toBe(event);
  });
});
