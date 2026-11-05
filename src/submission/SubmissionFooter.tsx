import { Save, Send } from "lucide-react";

interface SubmissionFooterProps {
  satisfiedCount: number;
  submitEnabled: boolean;
  saving: boolean;
  submitting: boolean;
  onSave: () => void;
  onSubmit: () => void;
}

export function SubmissionFooter({
  satisfiedCount,
  submitEnabled,
  saving,
  submitting,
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
        <button
          type="button"
          className="button primary"
          onClick={onSubmit}
          disabled={!submitEnabled || submitting}
        >
          <Send /> {submitting ? "Starting underwriting..." : "Start underwriting"}
        </button>
      </div>
    </footer>
  );
}
