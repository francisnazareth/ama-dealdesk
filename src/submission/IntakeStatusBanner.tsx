import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  ShieldCheck,
} from "lucide-react";
import type { IntakeResult } from "./types";

interface IntakeStatusBannerProps {
  intakeResult?: IntakeResult;
  confirming: boolean;
  saving: boolean;
  onConfirm: () => void;
}

const labels = {
  INCOMPLETE_AWAITING_DOCUMENTS: "Awaiting documents",
  BLOCKED_HUMAN_REVIEW: "Human review required",
  INTAKE_COMPLETE: "Intake complete",
  READY_FOR_EXPOSURE_RECONSTRUCTION: "Ready for exposure reconstruction",
} as const;

export function IntakeStatusBanner({
  intakeResult,
  confirming,
  saving,
  onConfirm,
}: IntakeStatusBannerProps) {
  if (!intakeResult) {
    return (
      <section
        className="intake-status-banner pending"
        aria-live="polite"
      >
        <Clock3 aria-hidden="true" />
        <div>
          <strong>Intake status initializing</strong>
          <span>
            Upload the broker bundle to create the first validated intake
            result.
          </span>
        </div>
      </section>
    );
  }

  const blocked = intakeResult.status === "BLOCKED_HUMAN_REVIEW";
  const complete = intakeResult.status === "INTAKE_COMPLETE";
  const ready =
    intakeResult.status === "READY_FOR_EXPOSURE_RECONSTRUCTION";
  const Icon = blocked
    ? AlertTriangle
    : ready
      ? ShieldCheck
      : complete
        ? CheckCircle2
        : Clock3;

  return (
    <section
      className={`intake-status-banner ${
        blocked ? "blocked" : ready ? "ready" : complete ? "complete" : "pending"
      }`}
      aria-live="polite"
    >
      <Icon aria-hidden="true" />
      <div>
        <strong>
          {labels[intakeResult.status]} · v{intakeResult.version}
        </strong>
        <ul>
          {intakeResult.statusReasons.map((reason) => (
            <li key={reason.code}>{reason.message}</li>
          ))}
        </ul>
      </div>
      {complete && !intakeResult.treatyDetailsConfirmed && (
        <button
          type="button"
          className="button secondary compact"
          onClick={onConfirm}
          disabled={confirming || saving}
        >
          <CheckCircle2 />
          {confirming ? "Confirming..." : "Confirm treaty details"}
        </button>
      )}
      {complete && intakeResult.treatyDetailsConfirmed && (
        <span className="intake-confirmed">
          <ShieldCheck /> Treaty details confirmed
        </span>
      )}
    </section>
  );
}
