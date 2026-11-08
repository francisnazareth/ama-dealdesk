import { useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";

interface UnsavedChangesDialogProps {
  onStay: () => void;
  onDiscard: () => void;
}

export function UnsavedChangesDialog({
  onStay,
  onDiscard,
}: UnsavedChangesDialogProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onStay();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onStay]);

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={onStay}
    >
      <section
        className="modal leave-submission-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="leave-submission-title"
        aria-describedby="leave-submission-description"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="modal-close"
          onClick={onStay}
          aria-label="Stay on this submission"
        >
          <X />
        </button>
        <span className="modal-icon warning">
          <AlertTriangle aria-hidden="true" />
        </span>
        <h2 id="leave-submission-title">Leave this submission?</h2>
        <p id="leave-submission-description">
          You have unsaved changes in this draft. If you leave now, those
          changes will be discarded.
        </p>
        <div className="leave-submission-note">
          Your previously saved draft will remain available in the submission
          queue.
        </div>
        <div className="modal-actions">
          <button
            type="button"
            className="button secondary"
            onClick={onStay}
            autoFocus
          >
            Stay on this page
          </button>
          <button
            type="button"
            className="button danger"
            onClick={onDiscard}
          >
            Discard changes
          </button>
        </div>
      </section>
    </div>
  );
}
