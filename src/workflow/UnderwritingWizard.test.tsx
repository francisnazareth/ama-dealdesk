import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UnderwritingWizard, type UnderwritingWizardStep } from "./UnderwritingWizard";

describe("UnderwritingWizard", () => {
  const containers: HTMLDivElement[] = [];

  afterEach(() => {
    containers.splice(0).forEach((container) => container.remove());
  });

  it("shows all five stages and marks completed stages", async () => {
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
    expect(container.textContent).toContain("Contract Finalization");
    expect(container.querySelectorAll("li")).toHaveLength(5);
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

  it.each<UnderwritingWizardStep>(["reconstruction", "pricing", "terms", "contract"])(
    "allows returning to Document Intake from %s",
    async (currentStep) => {
      const container = document.createElement("div");
      containers.push(container);
      document.body.appendChild(container);
      const root = createRoot(container);
      const onStepSelect = vi.fn();
      await act(async () => root.render(<UnderwritingWizard currentStep={currentStep} onStepSelect={onStepSelect} />));
      const intake = container.querySelector<HTMLButtonElement>("button")!;
      expect(intake.disabled).toBe(false);
      await act(async () => intake.click());
      expect(onStepSelect).toHaveBeenCalledWith("intake");
      await act(async () => root.unmount());
    },
  );

  it("does not enable workflow navigation before a selection handler is available", async () => {
    const container = document.createElement("div");
    containers.push(container);
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<UnderwritingWizard currentStep="intake" />));
    expect([...container.querySelectorAll("button")].every(button => button.disabled)).toBe(true);
    await act(async () => root.unmount());
  });
});
