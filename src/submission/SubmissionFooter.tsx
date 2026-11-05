import { Save, Send } from "lucide-react";

interface SubmissionFooterProps {
  satisfiedCount: number;
  submitEnabled: boolean;
  saving: boolean;
  submitting: boolean;
  disabledReason?: string;
  onSave: () => void;
  onSubmit: () => void;
}

export function SubmissionFooter({
  satisfiedCount,
  submitEnabled,
  saving,
  submitting,
  disabledReason,
  onSave,
  onSubmit,
}: SubmissionFooterProps) {
  return (
    <footer className="submission-footer">
      <div>
        <strong>{satisfiedCount} of 4 required documents ready</strong>
        <div className="submission-progress" aria-label={`${satisfiedCount} of 4 required documents ready`}>
          <span style={{ width: `${(satisfiedCount / 4) * 100}%` }} />
        </div>
      </div>
      <div>
        <button type="button" className="button secondary" onClick={onSave} disabled={saving}>
          <Save /> {saving ? "Saving..." : "Save and close"}
        </button>
        <span className="submission-primary-action">
          <button
            type="button"
            className="button primary"
            onClick={onSubmit}
            disabled={!submitEnabled || submitting}
            aria-describedby={
              !submitEnabled && disabledReason
                ? "start-underwriting-disabled-reason"
                : undefined
            }
          >
            <Send /> {submitting ? "Starting underwriting..." : "Start underwriting"}
          </button>
          {!submitEnabled && disabledReason && (
            <span
              id="start-underwriting-disabled-reason"
              className="button-disabled-reason"
              role="tooltip"
            >
              {disabledReason}
            </span>
          )}
        </span>
      </div>
    </footer>
  );
}
