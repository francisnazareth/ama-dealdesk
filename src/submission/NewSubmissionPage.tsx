import { useEffect } from "react";
import { ArrowLeft } from "lucide-react";
import { BundleDropZone } from "./BundleDropZone";
import { DocumentCard } from "./DocumentCard";
import { SubmissionFooter } from "./SubmissionFooter";
import { SubmissionActivity } from "./SubmissionActivity";
import { IntakeStatusBanner } from "./IntakeStatusBanner";
import type { SubmissionService } from "./submissionService";
import { TreatyDetailsPanel } from "./TreatyDetailsPanel";
import {
  REQUIRED_DOCUMENT_TYPES,
  type DocumentType,
  type NewSubmissionPageProps,
} from "./types";
import { useSubmissionUpload } from "./useSubmissionUpload";

const cardDetails: Array<{
  documentType: DocumentType;
  helperText: string;
}> = [
  { documentType: "broker_slip", helperText: "Layers, limits, rates, clauses" },
  { documentType: "exposure_schedule", helperText: "TIV by region and line of business" },
  { documentType: "loss_triangles", helperText: "Event listing and development triangles" },
  { documentType: "cat_model_outputs", helperText: "EP curves, AAL, layer loss cost, run metadata" },
];

export function NewSubmissionPage({
  currentUser,
  submissionId,
  onCancel,
  onSaved,
  onDirtyChange,
  onSubmitted,
  service,
}: NewSubmissionPageProps & { service?: SubmissionService }) {
  const upload = useSubmissionUpload({
    user: currentUser,
    service,
    submissionId,
  });
  const dirty = upload.state.files.length > 0;
  const manualAssignmentFiles = upload.filesByType.unassigned.filter(
    (file) =>
      typeof file.confidence === "number" &&
      file.confidence < 0.7,
  );

  useEffect(() => {
    onDirtyChange(dirty);
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      onDirtyChange(false);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [dirty, onDirtyChange]);

  const cancel = () => {
    if (
      dirty &&
      !window.confirm("Leave this draft? Saved changes will remain available in the submission queue.")
    ) {
      return;
    }
    onCancel();
  };

  const saveAndClose = async () => {
    try {
      await upload.saveDraft();
      onDirtyChange(false);
      onSaved?.();
    } catch {
      // The hook exposes the API error in the page.
    }
  };

  const submit = async () => {
    const needsReviewCount = upload.state.files.filter(
      (file) =>
        REQUIRED_DOCUMENT_TYPES.includes(file.documentType) &&
        file.state === "needs_review",
    ).length;
    if (
      needsReviewCount > 0 &&
      !window.confirm(
        `${needsReviewCount} documents have issues. They will be routed to Exceptions & approvals. Continue?`,
      )
    ) {
      return;
    }
    const result = await upload.submit();
    if (result) onSubmitted(result);
  };
  const disabledReason = !upload.intakeResult
    ? "Validated intake status is not available yet."
    : upload.intakeResult.status === "BLOCKED_HUMAN_REVIEW"
      ? upload.intakeResult.statusReasons.map((reason) => reason.message).join(" ")
      : upload.intakeResult.status === "INCOMPLETE_AWAITING_DOCUMENTS"
        ? upload.intakeResult.statusReasons.map((reason) => reason.message).join(" ")
        : !upload.intakeResult.treatyDetailsConfirmed
          ? "Confirm the treaty details before starting underwriting."
          : !upload.submitEnabled
            ? "Complete all required documents and treaty fields."
            : undefined;

  return (
    <div className="new-submission-page">
      <header className="page-header submission-page-header">
        <div>
          <div className="submission-draft-id">
            {upload.submissionId
              ? `Draft · ${upload.submissionId}`
              : submissionId
                ? "Loading draft..."
                : "Creating draft..."}
          </div>
          <h1>{submissionId ? "Edit submission" : "New submission"}</h1>
          <p>Upload the broker bundle. Our AI agents will classify, validate and prepare a draft for your review.</p>
        </div>
        <button type="button" className="inline-link cancel-submission" onClick={cancel}>
          <ArrowLeft /> Cancel
        </button>
      </header>
      {upload.creationError && (
        <div className="submission-api-error" role="alert">
          <div>
            <strong>{submissionId ? "Draft loading failed." : "Draft creation failed."}</strong>
            <span>{upload.creationError}</span>
          </div>
          <button type="button" className="button secondary compact" onClick={upload.retryDraftCreation}>
            Retry
          </button>
        </div>
      )}
      <IntakeStatusBanner
        intakeResult={upload.intakeResult}
        confirming={upload.confirming}
        saving={upload.saving}
        onConfirm={() => void upload.confirmTreatyDetails()}
      />

      <BundleDropZone
        onFiles={(files) => void upload.addFiles(files)}
        unassignedFiles={manualAssignmentFiles}
        onAssign={(file, documentType) => void upload.assignFile(file, documentType)}
        error={upload.errors.bundle ?? upload.errors.unassigned}
        replacement={
          upload.activities.length > 0 ? (
            <SubmissionActivity
              activities={upload.activities}
            />
          ) : undefined
        }
      />

      <div className="submission-work-area">
        <div className="document-card-grid">
          {cardDetails.map(({ documentType, helperText }) => (
            <DocumentCard
              key={documentType}
              documentType={documentType}
              helperText={helperText}
              files={upload.filesByType[documentType]}
              required
              missing={upload.state.missingTypes.includes(documentType)}
              error={upload.errors[documentType]}
              onFiles={(files, target) => void upload.addFiles(files, target)}
              onRemove={(file) => void upload.removeFile(file)}
              onRetry={(file) => void upload.retryFile(file)}
            />
          ))}
          <DocumentCard
            documentType="supporting"
            helperText="Additional correspondence, wordings and evidence"
            files={upload.filesByType.supporting}
            collapsible
            notices={upload.missingDocuments}
            error={upload.errors.supporting}
            onFiles={(files, target) => void upload.addFiles(files, target)}
            onRemove={(file) => void upload.removeFile(file)}
            onRetry={(file) => void upload.retryFile(file)}
          />
        </div>
        <TreatyDetailsPanel
          details={upload.details}
          fieldExtractions={upload.fieldExtractions}
          saving={upload.saving}
          onChange={upload.updateField}
        />
      </div>

      <SubmissionFooter
        satisfiedCount={upload.satisfiedCount}
        submitEnabled={upload.submitEnabled}
        saving={upload.saving}
        submitting={upload.submitting}
        disabledReason={disabledReason}
        onSave={() => void saveAndClose()}
        onSubmit={() => void submit()}
      />
      <div className="submission-toasts" aria-live="polite" aria-label="Upload notifications">
        {upload.errors.draft && <div role="alert">{upload.errors.draft}</div>}
        {upload.errors.workflow && <div role="alert">{upload.errors.workflow}</div>}
        {upload.toasts.map((toast) => <div key={toast.id}>{toast.message}</div>)}
      </div>
    </div>
  );
}
