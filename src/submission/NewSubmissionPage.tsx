import { useEffect, useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { BundleDropZone } from "./BundleDropZone";
import { DocumentCard } from "./DocumentCard";
import { SubmissionFooter } from "./SubmissionFooter";
import { SubmissionActivity } from "./SubmissionActivity";
import { IntakeStatusBanner } from "./IntakeStatusBanner";
import { submissionService, type SubmissionService } from "./submissionService";
import { LossTriangleCard } from "./triangles/LossTriangleCard";
import { ExposureInputCard } from "./visualisation/ExposureInputCard";
import type { ExposureData } from "./visualisation/exposure/parseExposureSchedule";
import { CatModelInputCard } from "./visualisation/CatModelInputCard";
import type { CatModelData } from "./visualisation/model/CatModelVisualisation";
import { SlipInputCard, type SlipData } from "./visualisation/SlipVisualisation";
import { TreatyDetailsPanel } from "./TreatyDetailsPanel";
import {
  REQUIRED_DOCUMENT_TYPES,
  type DocumentType,
  type NewSubmissionPageProps,
} from "./types";
import { useSubmissionUpload } from "./useSubmissionUpload";
import { UnderwritingWizard } from "../workflow/UnderwritingWizard";
import { BrokerRelationshipPanel } from "./BrokerRelationshipPanel";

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
  onIssuesChange,
  onSubmissionIdChange,
  onDraftBrokerQuery,
  onSubmitted,
  onStepSelect,
  service,
}: NewSubmissionPageProps & { service?: SubmissionService }) {
  const upload = useSubmissionUpload({
    user: currentUser,
    service,
    submissionId,
  });
  const [showIssueDialog, setShowIssueDialog] = useState(false);
  const [modelData, setModelData] = useState<CatModelData>();
  const [exposureData, setExposureData] = useState<ExposureData>();
  const [slipData, setSlipData] = useState<SlipData>();
  const dirty = upload.state.files.length > 0;
  const manualAssignmentFiles = upload.filesByType.unassigned.filter(
    (file) =>
      typeof file.confidence === "number" &&
      file.confidence < 0.7,
  );
  const processingFileEvents = upload.activities.filter(
    (activity) => activity.fileId,
  );
  const processingFileIds = new Set(
    processingFileEvents.map((activity) => activity.fileId),
  );
  const completedProcessingFileIds = new Set(
    processingFileEvents
      .filter(
        (activity) =>
          activity.stage === "classified" || activity.status === "error",
      )
      .map((activity) => activity.fileId),
  );
  const classificationComplete =
    processingFileIds.size > 0 &&
    [...processingFileIds].every((fileId) =>
      completedProcessingFileIds.has(fileId),
    );
  const processing =
    processingFileIds.size > 0 && !classificationComplete;
  const missingTypes = classificationComplete
    ? REQUIRED_DOCUMENT_TYPES.filter(
        (documentType) =>
          !upload.filesByType[documentType].some(
            (file) =>
              file.state === "ready" || file.state === "needs_review",
          ),
      )
    : [];
  const needsReviewCount = upload.state.files.filter(
    (file) =>
      REQUIRED_DOCUMENT_TYPES.includes(file.documentType) &&
      file.state === "needs_review",
  ).length;
  const issueNotifications = useMemo(
    () =>
      upload.state.files.flatMap((file) =>
        file.issues
          .filter(
            (issue) =>
              issue.severity === "critical" || issue.severity === "warning",
          )
          .map((issue, index) => ({
            ...issue,
            id: `${file.localId}-${issue.severity}-${index}`,
            documentType: file.documentType,
            fileName: file.displayName ?? file.file.name,
          })),
      ),
    [upload.state.files],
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

  useEffect(() => {
    onIssuesChange?.(issueNotifications);
  }, [issueNotifications, onIssuesChange]);

  useEffect(() => {
    onSubmissionIdChange?.(upload.submissionId);
    return () => onSubmissionIdChange?.(undefined);
  }, [upload.submissionId, onSubmissionIdChange]);

  const cancel = () => {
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

  const startUnderwriting = async () => {
    if (needsReviewCount > 0) {
      setShowIssueDialog(true);
      return;
    }
    const result = await upload.submit();
    if (result) onSubmitted(result);
  };

  const continueWithIssues = async () => {
    setShowIssueDialog(false);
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
      <UnderwritingWizard currentStep="intake" onStepSelect={
        submissionId && upload.intakeResult?.status === "READY_FOR_EXPOSURE_RECONSTRUCTION"
          ? onStepSelect
          : undefined
      } />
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
          Cancel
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
        processingDocumentCount={processingFileIds.size}
        processing={processing}
        classificationComplete={classificationComplete}
        missingTypes={missingTypes}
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
              issueCount={upload.state.files.reduce(
                (count, file) => count + file.issues.length,
                0,
              )}
            />
          ) : undefined
        }
      />

      <div className="submission-work-area">
        <div className="document-card-grid">
          {cardDetails.map(({ documentType, helperText }) => {
            const props = {
              helperText,
              files: upload.filesByType[documentType],
              required: true,
              missing: upload.state.missingTypes.includes(documentType),
              error: upload.errors[documentType],
              onFiles: (files: File[], target: DocumentType) => void upload.addFiles(files, target),
              onRemove: (file: (typeof upload.state.files)[number]) => void upload.removeFile(file),
              onRetry: (file: (typeof upload.state.files)[number]) => void upload.retryFile(file),
              submissionId: upload.submissionId,
              intakeResultId: upload.intakeResult?.intakeResultId,
              umr: upload.details.umr,
              service: service ?? submissionService,
            };
            if (documentType === "broker_slip") return <SlipInputCard key={documentType} {...props} modelEp={modelData?.ep}
              modelAal={modelData?.aalTotal.blended} modelLosses={modelData?.layerLossCost} exposure={exposureData}
              quoteDeadline={upload.details.quoteDeadline} onData={setSlipData} />;
            if (documentType === "exposure_schedule") return <ExposureInputCard key={documentType} {...props}
              sourceVersion={upload.filesByType.supporting.map(file => file.fileId ?? file.localId).join(",")} onData={setExposureData} />;
            if (documentType === "cat_model_outputs") return <CatModelInputCard key={documentType} {...props} slipLayers={slipData?.layers} onData={setModelData} />;
            return <LossTriangleCard key={documentType} {...props} />;
          })}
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
          referenceId={upload.submissionId}
          artifactId={upload.intakeResult?.intakeResultId}
          details={upload.details}
          fieldExtractions={upload.fieldExtractions}
          saving={upload.saving}
          confirming={upload.confirming}
          extractionRunning={processing}
          confirmation={upload.detailsConfirmation}
          onChange={upload.updateField}
          onConfirm={() => void upload.confirmTreatyDetails()}
        />
      </div>

      {upload.submissionId && <BrokerRelationshipPanel key={upload.submissionId} submissionId={upload.submissionId} />}
      <SubmissionFooter
        satisfiedCount={upload.satisfiedCount}
        submitEnabled={upload.submitEnabled}
        saving={upload.saving}
        submitting={upload.submitting}
        detailsConfirmed={Boolean(upload.detailsConfirmation)}
        disabledReason={disabledReason}
        onSave={() => void saveAndClose()}
        onSubmit={() => void startUnderwriting()}
      />
      {showIssueDialog && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={() => setShowIssueDialog(false)}
        >
          <section
            className="modal submission-issues-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="submission-issues-title"
            aria-describedby="submission-issues-description"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <span className="modal-icon warning">
              <AlertTriangle aria-hidden="true" />
            </span>
            <h2 id="submission-issues-title">
              Continue to Exposure Reconstruction?
            </h2>
            <p id="submission-issues-description">
              {needsReviewCount}{" "}
              {needsReviewCount === 1 ? "document has" : "documents have"} issues
              that need review. They will remain tracked in Exceptions &amp;
              approvals while the Exposure Reconstruction Agent runs.
            </p>
            <div className="submission-issues-summary">
              <strong>Nothing will be approved automatically.</strong>
              <span>You can return now to review or replace the documents.</span>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="button secondary"
                disabled={!upload.submissionId || !onDraftBrokerQuery}
                onClick={() => {
                  if (upload.submissionId && onDraftBrokerQuery) {
                    setShowIssueDialog(false);
                    onDraftBrokerQuery(upload.submissionId);
                  }
                }}
              >
                Draft Email
              </button>
              <button
                type="button"
                className="button secondary"
                autoFocus
                onClick={() => setShowIssueDialog(false)}
              >
                Go back and fix
              </button>
              <button
                type="button"
                className="button primary"
                onClick={() => void continueWithIssues()}
              >
                Continue to Exposure Reconstruction
              </button>
            </div>
          </section>
        </div>
      )}
      <div className="submission-toasts" aria-live="polite" aria-label="Upload notifications">
        {upload.errors.draft && <div role="alert">{upload.errors.draft}</div>}
        {upload.errors.workflow && <div role="alert">{upload.errors.workflow}</div>}
        {upload.toasts.map((toast) => <div key={toast.id}>{toast.message}</div>)}
      </div>
    </div>
  );
}
