import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import {
  DOCUMENT_LABELS,
  type DocumentType,
  type IntakeResult,
} from "./types";

interface IntakeStatusBannerProps {
  intakeResult?: IntakeResult;
  processingDocumentCount?: number;
  processing?: boolean;
  classificationComplete?: boolean;
  missingTypes?: DocumentType[];
}

const labels = {
  INCOMPLETE_AWAITING_DOCUMENTS: "Awaiting documents",
  BLOCKED_HUMAN_REVIEW: "Human review required",
  INTAKE_COMPLETE: "Intake complete",
  READY_FOR_EXPOSURE_RECONSTRUCTION: "Ready for exposure reconstruction",
} as const;

function displayStatusReason(message: string): string {
  return Object.entries(DOCUMENT_LABELS).reduce(
    (displayMessage, [documentType, displayName]) =>
      displayMessage.replaceAll(documentType, displayName),
    message,
  );
}

export function IntakeStatusBanner({
  intakeResult,
  processingDocumentCount = 0,
  processing = false,
  classificationComplete = false,
  missingTypes = [],
}: IntakeStatusBannerProps) {
  if (processing) {
    return (
      <section className="intake-status-banner pending" aria-live="polite">
        <LoaderCircle className="spin" aria-hidden="true" />
        <div>
          <strong>
            Processing {processingDocumentCount}{" "}
            {processingDocumentCount === 1 ? "document" : "documents"}…
          </strong>
        </div>
      </section>
    );
  }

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
        <strong>{labels[intakeResult.status]}</strong>
        <ul>
          {classificationComplete && missingTypes.length > 0 ? (
            <li>
              Missing:{" "}
              {missingTypes.map((type) => DOCUMENT_LABELS[type]).join(", ")}
            </li>
          ) : (
            intakeResult.statusReasons.map((reason) => (
              <li key={reason.code}>{displayStatusReason(reason.message)}</li>
            ))
          )}
        </ul>
      </div>
      {complete && intakeResult.treatyDetailsConfirmed && (
        <span className="intake-confirmed">
          <ShieldCheck /> Treaty details confirmed
        </span>
      )}
    </section>
  );
}
