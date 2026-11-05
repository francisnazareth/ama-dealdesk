import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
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

  function renderBanner(
    result: IntakeResult,
    onConfirm = vi.fn(),
  ): HTMLDivElement {
    const container = document.createElement("div");
    containers.push(container);
    document.body.appendChild(container);
    act(() => {
      createRoot(container).render(
        <IntakeStatusBanner
          intakeResult={result}
          confirming={false}
          saving={false}
          onConfirm={onConfirm}
        />,
      );
    });
    return container;
  }

  it("shows blocking reasons without offering confirmation", () => {
    const container = renderBanner(
      intakeResult("BLOCKED_HUMAN_REVIEW"),
    );

    expect(container.textContent).toContain("Human review required · v3");
    expect(container.textContent).toContain("Deterministic status reason");
    expect(
      [...container.querySelectorAll("button")].some((button) =>
        button.textContent?.includes("Confirm treaty details"),
      ),
    ).toBe(false);
  });

  it("allows completed intake details to be confirmed", () => {
    const onConfirm = vi.fn();
    const container = renderBanner(
      intakeResult("INTAKE_COMPLETE"),
      onConfirm,
    );
    const button = [...container.querySelectorAll("button")].find(
      (candidate) =>
        candidate.textContent?.includes("Confirm treaty details"),
    );

    act(() => button?.click());

    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("shows confirmed state without a second confirmation action", () => {
    const container = renderBanner(
      intakeResult("INTAKE_COMPLETE", true),
    );

    expect(container.textContent).toContain("Treaty details confirmed");
    expect(container.querySelector("button")).toBeNull();
  });
});
