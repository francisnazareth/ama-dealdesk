import { describe, expect, it } from "vitest";
import {
  initialSubmissionState,
  isSubmitEnabled,
  submissionReducer,
} from "./submissionState";
import type { SubmissionFile, TreatyDetails } from "./types";

function testFile(
  localId: string,
  documentType: SubmissionFile["documentType"],
  state: SubmissionFile["state"] = "ready",
): SubmissionFile {
  return {
    localId,
    file: new File(["test"], `${localId}.xlsx`),
    documentType,
    state,
    progress: 100,
    facts: [],
    issues: [],
  };
}

const completeDetails: TreatyDetails = {
  cedent: "Rheinland Mutual",
  broker: "Meridian Re Brokers",
  umr: "B9999MRB2701234",
  lineOfBusiness: "Property Cat",
  inceptionDate: "2027-01-01",
  quoteDeadline: "2026-12-01",
  assignedUnderwriter: "Maya Chen",
};

describe("submission card state reducer", () => {
  it("adds, updates, reassigns and removes a file without mutating state", () => {
    const added = submissionReducer(initialSubmissionState, {
      type: "add",
      file: testFile("file-1", "unassigned", "uploading"),
    });
    expect(added.files).toHaveLength(1);
    expect(initialSubmissionState.files).toHaveLength(0);

    const updated = submissionReducer(added, {
      type: "update",
      localId: "file-1",
      changes: { progress: 74, state: "processing" },
    });
    expect(updated.files[0]).toMatchObject({ progress: 74, state: "processing" });

    const assigned = submissionReducer(updated, {
      type: "reassign",
      localId: "file-1",
      documentType: "broker_slip",
    });
    expect(assigned.files[0].documentType).toBe("broker_slip");

    const removed = submissionReducer(assigned, {
      type: "remove",
      localId: "file-1",
    });
    expect(removed.files).toHaveLength(0);
  });

  it("marks only unsatisfied required cards as missing", () => {
    const state = {
      files: [
        testFile("slip", "broker_slip"),
        testFile("exposure", "exposure_schedule", "needs_review"),
      ],
      missingTypes: [],
    };
    const result = submissionReducer(state, { type: "mark-missing" });
    expect(result.missingTypes).toEqual(["loss_triangles", "cat_model_outputs"]);
  });
});

describe("submit enabled logic", () => {
  const completeState = {
    files: [
      testFile("slip", "broker_slip"),
      testFile("exposure", "exposure_schedule", "needs_review"),
      testFile("loss", "loss_triangles"),
      testFile("models", "cat_model_outputs", "needs_review"),
    ],
    missingTypes: [],
  };

  it("accepts ready and needs-review cards when required details exist", () => {
    expect(isSubmitEnabled(completeState, completeDetails)).toBe(true);
  });

  it("requires cedent and inception date", () => {
    expect(isSubmitEnabled(completeState, { ...completeDetails, cedent: "" })).toBe(false);
    expect(isSubmitEnabled(completeState, { ...completeDetails, inceptionDate: "" })).toBe(false);
  });

  it("rejects processing and failed required cards", () => {
    expect(
      isSubmitEnabled(
        {
          ...completeState,
          files: completeState.files.map((file) =>
            file.documentType === "loss_triangles"
              ? { ...file, state: "processing" as const }
              : file,
          ),
        },
        completeDetails,
      ),
    ).toBe(false);
  });
});
