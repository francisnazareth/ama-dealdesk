import { Check } from "lucide-react";

export type UnderwritingWizardStep =
  | "intake"
  | "reconstruction"
  | "pricing"
  | "terms"
  | "contract";

const steps: Array<{
  id: UnderwritingWizardStep;
  label: string;
}> = [
  { id: "intake", label: "Document Intake" },
  { id: "reconstruction", label: "Exposure Reconstruction" },
  { id: "pricing", label: "Technical Pricing" },
  { id: "terms", label: "Terms Drafting" },
  { id: "contract", label: "Contract Finalization" },
];

export function UnderwritingWizard({
  currentStep,
  onStepSelect,
}: {
  currentStep: UnderwritingWizardStep;
  onStepSelect?: (step: UnderwritingWizardStep) => void;
}) {
  const currentIndex = steps.findIndex((step) => step.id === currentStep);

  return (
    <nav className="underwriting-wizard panel" aria-label="Underwriting workflow">
      <ol>
        {steps.map((step, index) => {
          const complete = index < currentIndex;
          const current = index === currentIndex;
          const selectable = Boolean(onStepSelect) && step.id !== "intake";
          return (
            <li
              className={`${complete ? "complete" : ""}${current ? " current" : ""}`}
              key={step.id}
              aria-current={current ? "step" : undefined}
            >
              <button
                type="button"
                disabled={!selectable}
                onClick={() => selectable && onStepSelect?.(step.id)}
              >
                <span className="wizard-step-number">
                  {complete ? <Check aria-hidden="true" /> : index + 1}
                </span>
                <span className="wizard-step-copy">
                  <small>Step {index + 1}</small>
                  <strong>{step.label}</strong>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
