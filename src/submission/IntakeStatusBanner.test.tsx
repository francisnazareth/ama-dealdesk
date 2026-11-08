import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { IntakeStatusBanner } from "./IntakeStatusBanner";
import type { IntakeResult } from "./types";

function intakeResult(
  status: IntakeResult["status"],
  treatyDetailsConfirmed = false,
): IntakeResult {
  return {
    schemaName: "intake-result",
    schemaVersion: "1.0.0",
    intakeResultId: "INTAKE-1",
    submissionId: "SUB-1",
    version: 3,
    status,
    statusReasons: [
      {
        code: "test_reason",
        message: "Deterministic status reason",
        evidenceRefs: [],
      },
    ],
    createdAt: "2026-11-05T12:00:00Z",
    treatyDetailsConfirmed,
    overallConfidence: 0.97,
    sha256: "a".repeat(64),
  };
}

describe("IntakeStatusBanner", () => {
  const containers: HTMLDivElement[] = [];

  afterEach(() => {
    containers.splice(0).forEach((container) => container.remove());
  });

  function renderBanner(result: IntakeResult): HTMLDivElement {
    const container = document.createElement("div");
    containers.push(container);
    document.body.appendChild(container);
    act(() => {
      createRoot(container).render(
        <IntakeStatusBanner
          intakeResult={result}
        />,
      );
    });
    return container;
  }

  it("shows blocking reasons without offering confirmation", () => {
    const container = renderBanner(
      intakeResult("BLOCKED_HUMAN_REVIEW"),
    );

    expect(container.textContent).toContain("Human review required");
    expect(container.textContent).not.toContain("v3");
    expect(container.textContent).toContain("Deterministic status reason");
    expect(
      [...container.querySelectorAll("button")].some((button) =>
        button.textContent?.includes("Confirm treaty details"),
      ),
    ).toBe(false);
  });

  it("uses document display names instead of internal keys", () => {
    const result = intakeResult("INCOMPLETE_AWAITING_DOCUMENTS");
    result.statusReasons = [
      {
        code: "missing_documents",
        message: "Missing broker_slip and cat_model_outputs",
        evidenceRefs: [],
      },
    ];

    const container = renderBanner(result);

    expect(container.textContent).toContain(
      "Missing Broker slip and Cat model outputs",
    );
    expect(container.textContent).not.toContain("broker_slip");
    expect(container.textContent).not.toContain("cat_model_outputs");
  });

  it("leaves confirmation actions to the Treaty details panel", () => {
    const container = renderBanner(intakeResult("INTAKE_COMPLETE"));

    expect(container.textContent).toContain("Intake complete");
    expect(container.querySelector("button")).toBeNull();
  });

  it("shows confirmed state without a second confirmation action", () => {
    const container = renderBanner(
      intakeResult("INTAKE_COMPLETE", true),
    );

    expect(container.textContent).toContain("Treaty details confirmed");
    expect(container.querySelector("button")).toBeNull();
  });
});
