import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UnderwritingWizard } from "./UnderwritingWizard";

describe("UnderwritingWizard", () => {
  const containers: HTMLDivElement[] = [];

  afterEach(() => {
    containers.splice(0).forEach((container) => container.remove());
  });

  it("shows all four stages and marks completed stages", async () => {
    const container = document.createElement("div");
    containers.push(container);
    document.body.appendChild(container);
    const root = createRoot(container);
    const onStepSelect = vi.fn();

    await act(async () => {
      root.render(
        <UnderwritingWizard
          currentStep="reconstruction"
          onStepSelect={onStepSelect}
        />,
      );
    });

    expect(container.textContent).toContain("Document Intake");
    expect(container.textContent).toContain("Exposure Reconstruction");
    expect(container.textContent).toContain("Technical Pricing");
    expect(container.textContent).toContain("Terms Drafting");
    expect(
      container.querySelector('[aria-current="step"]')?.textContent,
    ).toContain("Exposure Reconstruction");
    expect(container.querySelector("li.complete")?.textContent).toContain(
      "Document Intake",
    );

    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.includes("Technical Pricing"))
        ?.click();
    });
    expect(onStepSelect).toHaveBeenCalledWith("pricing");

    await act(async () => root.unmount());
  });
});
