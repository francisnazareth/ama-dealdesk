import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { demoUsers, serializeDemoSession, SESSION_STORAGE_KEY } from "../auth";
import { I18nProvider } from "../i18n";
import { NewSubmissionPage } from "../submission/NewSubmissionPage";

vi.mock("../home/homeService", () => ({
  loadHomeData: vi.fn().mockResolvedValue({ submissions: [], drafts: [] }),
  assignOwner: vi.fn(),
}));
vi.mock("../governance/GovernanceBadge", () => ({ GovernanceBadge: () => null }));
vi.mock("../submission/NewSubmissionPage", () => ({
  NewSubmissionPage: vi.fn(() => <div>Saved intake editor</div>),
}));
vi.mock("../reconstruction/ExposureReconstructionView", () => ({
  ExposureReconstructionView: () => <div>Saved reconstruction</div>,
}));
vi.mock("../pricing/TechnicalPricingView", () => ({
  TechnicalPricingView: () => <div>Saved pricing</div>,
}));
vi.mock("../terms/TermsDraftingView", () => ({
  TermsDraftingView: () => <div>Saved terms</div>,
}));
vi.mock("../terms/ContractFinalizationView", () => ({
  ContractFinalizationView: () => <div>Saved contract</div>,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("saved submission workflow navigation", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem(SESSION_STORAGE_KEY, serializeDemoSession(demoUsers[0]));
    window.history.replaceState({}, "", "/treaties/SUB-NAVIGATION/contract");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  async function reopenIntake() {
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>));
    const intake = [...container.querySelectorAll<HTMLButtonElement>(".underwriting-wizard button")]
      .find(button => button.textContent?.includes("Document Intake"))!;
    expect(intake.disabled).toBe(false);
    await act(async () => intake.click());
    expect(window.location.pathname).toBe("/submissions/SUB-NAVIGATION/edit");
    const props = vi.mocked(NewSubmissionPage).mock.lastCall![0];
    expect(props.submissionId).toBe("SUB-NAVIGATION");
    return props;
  }

  it.each(["reconstruction", "pricing", "terms", "contract"] as const)(
    "reopens the same saved intake and returns to %s without resubmitting",
    async step => {
      const props = await reopenIntake();
      expect(props.onStepSelect).toBeTypeOf("function");
      await act(async () => props.onStepSelect?.(step));
      expect(window.location.pathname).toBe(`/treaties/SUB-NAVIGATION/${step}`);
      expect(container.textContent).not.toContain("Saved intake editor");
      expect(container.querySelector('[aria-current="step"]')?.textContent).toContain(
        { reconstruction: "Exposure Reconstruction", pricing: "Technical Pricing", terms: "Terms Drafting", contract: "Contract Finalization" }[step],
      );
    },
  );

  it("keeps the existing unsaved-change confirmation when leaving intake via a step", async () => {
    const props = await reopenIntake();
    await act(async () => {
      props.onDirtyChange(true);
      props.onStepSelect?.("pricing");
    });
    expect(window.location.pathname).toBe("/submissions/SUB-NAVIGATION/edit");
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Leave this submission?");
    const stay = [...container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find(button => button.textContent === "Stay on this page")!;
    await act(async () => stay.click());
    expect(window.location.pathname).toBe("/submissions/SUB-NAVIGATION/edit");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
});
