import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { DemoUser } from "../domain";
import {
  initialSubmissionState,
  isIntakeReadyToStart,
  isSubmitEnabled,
  satisfiedRequiredCount,
  submissionReducer,
} from "./submissionState";
import {
  submissionService,
  type SubmissionService,
} from "./submissionService";
import {
  DOCUMENT_ACCEPTS,
  DOCUMENT_LABELS,
  EMPTY_TREATY_DETAILS,
  REQUIRED_DOCUMENT_TYPES,
  type DocumentType,
  type IntakeResult,
  type SubmissionActivityEvent,
  type SubmissionAuditRecord,
  type SubmissionDraft,
  type SubmissionFile,
  type SavedSubmissionFile,
  type TreatyDetails,
  type TreatyField,
  type TreatyFieldExtractions,
} from "./types";

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const POLL_INTERVAL = import.meta.env.MODE === "test" ? 5 : 2000;

export interface SubmissionToast {
  id: string;
  message: string;
}

interface UseSubmissionUploadOptions {
  user: DemoUser;
  service?: SubmissionService;
  submissionId?: string;
}

function extensionOf(name: string): string {
  const index = name.lastIndexOf(".");
  return index < 0 ? "" : name.slice(index).toLowerCase();
}

async function hashFile(file: File): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

function restoreFile(saved: SavedSubmissionFile): SubmissionFile {
  return {
    localId: saved.fileId,
    fileId: saved.fileId,
    file: new File([], saved.fileName, { type: saved.contentType }),
    displayName: saved.fileName,
    displaySize: saved.size,
    retryable: false,
    documentType: saved.documentType,
    state: saved.state,
    progress: 100,
    confidence: saved.confidence,
    facts: saved.facts,
    issues: saved.issues,
    error: saved.error,
    hash: saved.sha256,
    provenance: saved.provenance,
    activity:
      saved.state === "processing"
        ? `Resuming processing for ${saved.fileName}`
        : undefined,
  };
}

export function useSubmissionUpload({
  user,
  service = submissionService,
  submissionId: existingSubmissionId,
}: UseSubmissionUploadOptions) {
  const [state, dispatch] = useReducer(submissionReducer, initialSubmissionState);
  const [submissionId, setSubmissionId] = useState(existingSubmissionId ?? "");
  const [loaded, setLoaded] = useState(false);
  const [creationError, setCreationError] = useState("");
  const [details, setDetails] = useState<TreatyDetails>(() => EMPTY_TREATY_DETAILS());
  const [fieldExtractions, setFieldExtractions] =
    useState<TreatyFieldExtractions>({});
  const [detailsConfirmation, setDetailsConfirmation] =
    useState<SubmissionDraft["detailsConfirmed"]>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toasts, setToasts] = useState<SubmissionToast[]>([]);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [intakeResult, setIntakeResult] = useState<IntakeResult>();
  const [exposureReconstructionRequest, setExposureReconstructionRequest] =
    useState<SubmissionDraft["exposureReconstructionRequest"]>();
  const [activities, setActivities] = useState<SubmissionActivityEvent[]>([]);
  const [missingDocuments, setMissingDocuments] = useState<string[]>([]);
  const [eventsConnected, setEventsConnected] = useState(false);
  const submissionIdRef = useRef<string | undefined>(existingSubmissionId);
  const creationRef = useRef<Promise<string>>();
  const stateRef = useRef(state);
  const fieldExtractionsRef = useRef(fieldExtractions);
  const intakeResultRef = useRef(intakeResult);
  const exposureReconstructionRequestRef = useRef(exposureReconstructionRequest);
  const manuallyEditedFieldsRef = useRef(new Set<TreatyField>());
  const auditRef = useRef<SubmissionAuditRecord[]>([]);
  const patchTimerRef = useRef<number>();
  const resumedFileIdsRef = useRef(new Set<string>());
  const skipHydratedDraftPatchRef = useRef(Boolean(existingSubmissionId));
  stateRef.current = state;
  fieldExtractionsRef.current = fieldExtractions;
  intakeResultRef.current = intakeResult;
  exposureReconstructionRequestRef.current = exposureReconstructionRequest;

  const recordAudit = useCallback(
    (
      what: string,
      options?: {
        hash?: string;
        agentName?: string;
        agentVersion?: string;
        modelDeployment?: string;
        extractionMethod?: SubmissionActivityEvent["extractionMethod"];
      },
    ) => {
      auditRef.current.push({
        who: user.name,
        what,
        when: new Date().toISOString(),
        fileHash: options?.hash,
        agentName: options?.agentName ?? "Atlas Workbench",
        agentVersion: options?.agentVersion ?? "web-1.0",
        modelDeployment: options?.modelDeployment,
        extractionMethod: options?.extractionMethod,
      });
    },
    [user.name],
  );

  const ensureSubmission = useCallback(async () => {
    if (submissionIdRef.current) return submissionIdRef.current;
    if (!creationRef.current) {
      creationRef.current = service
        .createSubmission()
        .then(({ submissionId, intakeResult: createdIntakeResult }) => {
          submissionIdRef.current = submissionId;
          setSubmissionId(submissionId);
          setIntakeResult(createdIntakeResult);
          setCreationError("");
          return submissionId;
        })
        .catch((error: unknown) => {
          creationRef.current = undefined;
          throw error;
        });
    }
    return creationRef.current;
  }, [service]);

  const initializeSubmission = useCallback(async () => {
    setCreationError("");
    try {
      if (existingSubmissionId) {
        const draft = await service.getDraft(existingSubmissionId);
        skipHydratedDraftPatchRef.current = true;
        submissionIdRef.current = draft.submissionId;
        setSubmissionId(draft.submissionId);
        setDetails({
          ...EMPTY_TREATY_DETAILS(),
          ...draft.treatyDetails,
        });
        const restoredExtractions = draft.fieldExtractions ?? {};
        setFieldExtractions(restoredExtractions);
        setDetailsConfirmation(draft.detailsConfirmed);
        manuallyEditedFieldsRef.current = new Set(
          (Object.keys(draft.treatyDetails) as TreatyField[]).filter(
            (field) =>
              restoredExtractions[field]?.state === "edited" ||
              (!restoredExtractions[field] &&
                field !== "assignedUnderwriter" &&
                Boolean(draft.treatyDetails[field])),
          ),
        );
        dispatch({
          type: "hydrate",
          files: draft.files.map(restoreFile),
        });
        setMissingDocuments(draft.missingDocuments ?? []);
        setIntakeResult(draft.intakeResult);
        setExposureReconstructionRequest(draft.exposureReconstructionRequest);
      } else {
        await ensureSubmission();
      }
      setLoaded(true);
    } catch (error) {
      setCreationError(
        error instanceof Error
          ? error.message
          : existingSubmissionId
            ? "The draft could not be loaded."
            : "The draft could not be created.",
      );
    }
  }, [ensureSubmission, existingSubmissionId, service]);

  useEffect(() => {
    void initializeSubmission();
  }, [initializeSubmission]);

  useEffect(() => {
    if (!submissionId || !service.connectEvents) return;
    const disconnect = service.connectEvents(submissionId, (event) => {
      if (event.type === "submission.connected") {
        setEventsConnected(true);
        return;
      }
      setActivities((current) =>
        current.some((existing) => existing.id === event.id)
          ? current
          : [...current, event].slice(-24),
      );
      if (event.fileId && event.message) {
        const matchingFile = stateRef.current.files.find(
          (file) => file.fileId === event.fileId,
        );
        if (matchingFile) {
          dispatch({
            type: "update",
            localId: matchingFile.localId,
            changes: {
              activity: event.message,
              ...(event.documentType ? { documentType: event.documentType } : {}),
              provenance: {
                ...matchingFile.provenance,
                agentName: event.agentName,
                agentVersion: event.agentVersion,
                modelDeployment: event.modelDeployment,
                fileHash: event.fileHash,
                extractionMethod: event.extractionMethod,
              },
            },
          });
        }
      }
    });
    return () => {
      setEventsConnected(false);
      disconnect();
    };
  }, [service, submissionId]);

  const updateLocalActivity = useCallback(
    (
      id: string,
      message: string,
      status: SubmissionActivityEvent["status"],
      fileName: string,
    ) => {
      const event: SubmissionActivityEvent = {
        id,
        type: "submission.activity",
        submissionId: submissionIdRef.current ?? "",
        timestamp: new Date().toISOString(),
        stage: "uploading",
        status,
        message,
        fileName,
      };
      setActivities((current) => {
        const index = current.findIndex((item) => item.id === id);
        return index < 0
          ? [...current, event].slice(-24)
          : current.map((item, itemIndex) => (itemIndex === index ? event : item));
      });
    },
    [],
  );

  const retryDraftCreation = useCallback(() => {
    void initializeSubmission();
  }, [initializeSubmission]);

  const showToast = useCallback((message: string) => {
    const id = crypto.randomUUID();
    setToasts((current) => [...current, { id, message }]);
    window.setTimeout(
      () => setToasts((current) => current.filter((toast) => toast.id !== id)),
      import.meta.env.MODE === "test" ? 50 : 4500,
    );
  }, []);

  const validateFile = useCallback(
    (file: File, target?: DocumentType): string | null => {
      if (file.size > MAX_FILE_SIZE) return `${file.name} exceeds the 50 MB limit.`;
      const extension = extensionOf(file.name);
      const accepted = DOCUMENT_ACCEPTS[target ?? "unassigned"];
      if (!accepted.includes(extension)) {
        return `${file.name} is not a supported ${target ? DOCUMENT_LABELS[target].toLowerCase() : "file"} type.`;
      }
      if (
        target &&
        REQUIRED_DOCUMENT_TYPES.includes(target) &&
        stateRef.current.files.some(
          (existing) => existing.documentType === target,
        )
      ) {
        return `${DOCUMENT_LABELS[target]} already has a file. Remove it before adding another.`;
      }
      return null;
    },
    [],
  );

  const pollStatus = useCallback(
    async (localId: string, fileId: string, hash: string, target?: DocumentType) => {
      const submissionId = await ensureSubmission();
      while (true) {
        const status = await service.getFileStatus(submissionId, fileId);
        if (status.state === "processing") {
          await new Promise<void>((resolve) =>
            window.setTimeout(resolve, POLL_INTERVAL),
          );
          continue;
        }
        dispatch({
          type: "update",
          localId,
          changes: {
            state: status.state,
            facts: status.facts,
            issues: status.issues,
            error: status.error,
            provenance: status.provenance,
            ...(status.documentType ? {
              documentType: target ?? ((status.confidence ?? 0) >= 0.7 ? status.documentType : "unassigned"),
              confidence: status.confidence,
            } : {}),
          },
        });
        if (status.intakeResult) setIntakeResult(status.intakeResult);
        if (status.missingDocuments) setMissingDocuments(status.missingDocuments);
        if (status.extracted) {
          const sourceFile =
            stateRef.current.files.find((file) => file.localId === localId)
              ?.displayName ?? "Broker slip";
          const fallbackConfidence =
            stateRef.current.files.find((file) => file.localId === localId)
              ?.confidence ?? 0;
          const incomingExtractions =
            status.fieldExtractions ??
            Object.fromEntries(
              Object.entries(status.extracted).map(([field, value]) => [
                field,
                {
                  sourceFile,
                  sourceLocator: "Broker slip",
                  extractedText: String(value),
                  confidence: fallbackConfidence,
                  conflict: false,
                  originalValue: String(value),
                  state: "ai" as const,
                },
              ]),
            );
          const currentExtractions = fieldExtractionsRef.current;
          setDetails((current) =>
            (Object.keys(status.extracted ?? {}) as TreatyField[]).reduce(
              (next, field) =>
                manuallyEditedFieldsRef.current.has(field) ||
                status.extracted?.[field] === undefined
                  ? next
                  : { ...next, [field]: status.extracted[field] },
              current,
            ),
          );
          const nextExtractions = { ...currentExtractions };
          for (const [field, extraction] of Object.entries(incomingExtractions)) {
            if (
              extraction &&
              !manuallyEditedFieldsRef.current.has(field as TreatyField)
            ) {
              nextExtractions[field as TreatyField] = extraction;
            }
          }
          fieldExtractionsRef.current = nextExtractions;
          setFieldExtractions(nextExtractions);
        }
        recordAudit(`Intake processing completed with state ${status.state}`, {
          hash,
          agentName: "Submission Intake Agent",
          agentVersion: status.provenance?.agentVersion ?? "intake-2.0",
          modelDeployment: status.provenance?.modelDeployment,
          extractionMethod: status.provenance?.extractionMethod,
        });
        return;
      }
    },
    [ensureSubmission, recordAudit, service],
  );

  const classifyUploadedFile = useCallback(
    async ({
      localId,
      fileId,
      fileName,
      hash,
      target,
    }: {
      localId: string;
      fileId: string;
      fileName: string;
      hash: string;
      target?: DocumentType;
    }) => {
      try {
        const submissionId = await ensureSubmission();
        dispatch({
          type: "update",
          localId,
          changes: { fileId, state: "processing", progress: 100 },
        });
        const classification = await service.classifyFile(submissionId, fileId);
        const assignedType =
          target ??
          (classification.confidence >= 0.7
            ? classification.documentType
            : "unassigned");
        dispatch({
          type: "update",
          localId,
          changes: {
            documentType: assignedType,
            confidence: classification.confidence,
          },
        });
        recordAudit(
          `Classified ${fileName} as ${DOCUMENT_LABELS[classification.documentType]}`,
          {
            hash,
            agentName: "Document Classification Agent",
            agentVersion: "classifier-1.0",
          },
        );
        showToast(
          classification.confidence >= 0.7
            ? `${fileName} → ${DOCUMENT_LABELS[classification.documentType]} (${Math.round(classification.confidence * 100)}% confidence)`
            : `${fileName} → Unassigned (${Math.round(classification.confidence * 100)}% confidence)`,
        );
        if (assignedType !== "unassigned") {
          await pollStatus(localId, fileId, hash);
        }
      } catch (error) {
        dispatch({
          type: "update",
          localId,
          changes: {
            state: "failed",
            error:
              error instanceof Error ? error.message : "Classification failed.",
          },
        });
      }
    },
    [ensureSubmission, pollStatus, recordAudit, service, showToast],
  );

  useEffect(() => {
    if (!loaded || !existingSubmissionId) return;
    for (const file of state.files) {
      if (
        file.state !== "processing" ||
        !file.fileId ||
        resumedFileIdsRef.current.has(file.fileId)
      ) {
        continue;
      }
      resumedFileIdsRef.current.add(file.fileId);
      void pollStatus(file.localId, file.fileId, file.hash ?? "")
        .catch((error: unknown) => {
          dispatch({
            type: "update",
            localId: file.localId,
            changes: {
              state: "failed",
              error:
                error instanceof Error
                  ? error.message
                  : "Processing could not be resumed.",
            },
          });
        });
    }
  }, [existingSubmissionId, loaded, pollStatus, service, state.files]);

  const uploadOne = useCallback(
    async (file: File, target?: DocumentType) => {
      const validationError = validateFile(file, target);
      if (validationError) {
        setErrors((current) => ({
          ...current,
          [target ?? "bundle"]: validationError,
        }));
        return;
      }
      setErrors((current) => {
        const next = { ...current };
        delete next[target ?? "bundle"];
        return next;
      });

      const localId = crypto.randomUUID();
      const initialType = target ?? "unassigned";
      const pending: SubmissionFile = {
        localId,
        file,
        documentType: initialType,
        state: "uploading",
        progress: 0,
        facts: [],
        issues: [],
        activity: `Uploading ${file.name}`,
      };
      dispatch({ type: "add", file: pending });
      const uploadActivityId = `upload-${localId}`;
      updateLocalActivity(
        uploadActivityId,
        `Uploading ${file.name} · 0%`,
        "active",
        file.name,
      );

      try {
        const [submissionId, hash] = await Promise.all([
          ensureSubmission(),
          hashFile(file),
        ]);
        dispatch({ type: "update", localId, changes: { hash } });
        const { fileId, extractedFiles } = await service.uploadFile(
          submissionId,
          file,
          target,
          (progress) => {
            dispatch({
              type: "update",
              localId,
              changes: {
                progress,
                activity: `Uploading ${file.name} · ${progress}%`,
              },
            });
            updateLocalActivity(
              uploadActivityId,
              `Uploading ${file.name} · ${progress}%`,
              progress === 100 ? "complete" : "active",
              file.name,
            );
          },
        );
        recordAudit(`Uploaded ${file.name}`, {
          hash,
          agentName: "Submission Intake Agent",
          agentVersion: "upload-1.0",
        });
        if (extractedFiles?.length) {
          dispatch({ type: "remove", localId });
          const extractedUploads = extractedFiles.map((extractedFile) => {
            const extractedLocalId = crypto.randomUUID();
            dispatch({
              type: "add",
              file: {
                localId: extractedLocalId,
                fileId: extractedFile.fileId,
                file,
                displayName: extractedFile.fileName,
                displaySize: extractedFile.size,
                retryable: false,
                documentType: target ?? "unassigned",
                state: "processing",
                progress: 100,
                hash: extractedFile.sha256,
                facts: [],
                issues: [],
                activity: `Parsing ${extractedFile.fileName}`,
              },
            });
            recordAudit(
              `Extracted ${extractedFile.fileName} from ${file.name}`,
              {
                hash: extractedFile.sha256,
                agentName: "Submission Upload API",
                agentVersion: "archive-1.0",
              },
            );
            return { extractedFile, localId: extractedLocalId };
          });
          if (service.classifyBundle) {
            try {
              const bundle = await service.classifyBundle(
                submissionId,
                fileId,
                extractedFiles.map((extractedFile) => extractedFile.fileId),
              );
              if (bundle.status === "processing") {
                await Promise.all(extractedUploads.map(({ extractedFile, localId: extractedLocalId }) =>
                  pollStatus(extractedLocalId, extractedFile.fileId, extractedFile.sha256, target)));
                return;
              }
              setMissingDocuments(bundle.missingDocuments);
              if (bundle.intakeResult) {
                setIntakeResult(bundle.intakeResult);
              }
              await Promise.all(
                bundle.files.map(async (classification) => {
                  const extracted = extractedUploads.find(
                    (item) =>
                      item.extractedFile.fileId === classification.fileId,
                  );
                  if (!extracted) return;
                  const documentType =
                    target ??
                    (classification.confidence >= 0.7
                      ? classification.documentType
                      : "unassigned");
                  dispatch({
                    type: "update",
                    localId: extracted.localId,
                    changes: {
                      documentType,
                      confidence: classification.confidence,
                    },
                  });
                  if (documentType !== "unassigned") {
                    await pollStatus(
                      extracted.localId,
                      classification.fileId,
                      extracted.extractedFile.sha256,
                    );
                  }
                }),
              );
            } catch (error) {
              extractedUploads.forEach(({ localId: extractedLocalId }) => {
                dispatch({
                  type: "update",
                  localId: extractedLocalId,
                  changes: {
                    state: "failed",
                    error:
                      error instanceof Error
                        ? error.message
                        : "Bundle classification failed.",
                  },
                });
              });
            }
          } else {
            await Promise.all(
              extractedUploads.map(({ extractedFile, localId: extractedLocalId }) =>
                classifyUploadedFile({
                  localId: extractedLocalId,
                  fileId: extractedFile.fileId,
                  fileName: extractedFile.fileName,
                  hash: extractedFile.sha256,
                  target,
                }),
              ),
            );
          }
        } else {
          await classifyUploadedFile({
            localId,
            fileId,
            fileName: file.name,
            hash,
            target,
          });
        }
      } catch (error) {
        dispatch({
          type: "update",
          localId,
          changes: {
            state: "failed",
            error: error instanceof Error ? error.message : "Upload failed.",
          },
        });
      }
    },
    [
      ensureSubmission,
      classifyUploadedFile,
      pollStatus,
      recordAudit,
      service,
      updateLocalActivity,
      validateFile,
    ],
  );

  const addFiles = useCallback(
    async (files: File[], target?: DocumentType) => {
      await Promise.all(files.map((file) => uploadOne(file, target)));
    },
    [uploadOne],
  );

  const removeFile = useCallback(
    async (file: SubmissionFile) => {
      dispatch({ type: "remove", localId: file.localId });
      if (file.fileId && submissionIdRef.current) {
        await service.deleteFile(submissionIdRef.current, file.fileId);
      }
    },
    [service],
  );

  const retryFile = useCallback(
    async (file: SubmissionFile) => {
      await removeFile(file);
      await uploadOne(
        file.file,
        file.documentType === "unassigned" ? undefined : file.documentType,
      );
    },
    [removeFile, uploadOne],
  );

  const assignFile = useCallback(
    async (file: SubmissionFile, documentType: DocumentType) => {
      if (!file.fileId || !file.hash || documentType === "unassigned") return;
      if (
        REQUIRED_DOCUMENT_TYPES.includes(documentType) &&
        stateRef.current.files.some(
          (existing) =>
            existing.localId !== file.localId &&
            existing.documentType === documentType,
        )
      ) {
        setErrors((current) => ({
          ...current,
          unassigned: `${DOCUMENT_LABELS[documentType]} already has a file.`,
        }));
        return;
      }
      try {
        const submissionId = await ensureSubmission();
        await service.assignFileType(
          submissionId,
          file.fileId,
          documentType,
        );
        dispatch({ type: "reassign", localId: file.localId, documentType });
        setErrors((current) => {
          const next = { ...current };
          delete next.unassigned;
          return next;
        });
        recordAudit(
          `Manually assigned ${file.displayName ?? file.file.name} as ${DOCUMENT_LABELS[documentType]}`,
          {
            hash: file.hash,
            agentName: "Atlas Workbench",
            agentVersion: "web-1.0",
          },
        );
        await pollStatus(file.localId, file.fileId, file.hash);
      } catch (error) {
        setErrors((current) => ({
          ...current,
          unassigned:
            error instanceof Error
              ? error.message
              : "The document type could not be assigned.",
        }));
      }
    },
    [ensureSubmission, pollStatus, recordAudit, service],
  );

  const updateField = useCallback(
    (field: TreatyField, value: string) => {
      setDetails((current) => ({ ...current, [field]: value }));
      setDetailsConfirmation(undefined);
      manuallyEditedFieldsRef.current.add(field);
      const extraction = fieldExtractionsRef.current[field];
      if (extraction?.state === "ai") {
        const nextExtractions = {
          ...fieldExtractionsRef.current,
          [field]: { ...extraction, state: "edited" as const },
        };
        fieldExtractionsRef.current = nextExtractions;
        setFieldExtractions(nextExtractions);
      }
      recordAudit(
        extraction?.state === "ai"
          ? `Edited treaty field ${field}; original AI value: "${extraction.originalValue}"; new value: "${value}"`
          : `Edited treaty field ${field}`,
        {
        agentName: "Atlas Workbench",
        agentVersion: "web-1.0",
        },
      );
    },
    [recordAudit],
  );

  useEffect(() => {
    if (!loaded || !submissionIdRef.current) return;
    if (skipHydratedDraftPatchRef.current) {
      skipHydratedDraftPatchRef.current = false;
      return;
    }
    window.clearTimeout(patchTimerRef.current);
    patchTimerRef.current = window.setTimeout(async () => {
      setSaving(true);
      try {
        const nextIntakeResult = await service.patchSubmission(
          submissionIdRef.current!,
          details,
          false,
          fieldExtractions,
        );
        if (nextIntakeResult) {
          setIntakeResult(nextIntakeResult);
          if (!nextIntakeResult.treatyDetailsConfirmed) {
            setDetailsConfirmation(undefined);
          }
        }
      } finally {
        setSaving(false);
      }
    }, 800);
    return () => window.clearTimeout(patchTimerRef.current);
  }, [details, fieldExtractions, loaded, service]);

  const saveDraft = useCallback(async () => {
    const submissionId = await ensureSubmission();
    setSaving(true);
    setErrors((current) => {
      const next = { ...current };
      delete next.draft;
      return next;
    });
    try {
      await service.patchSubmission(
        submissionId,
        details,
        true,
        fieldExtractions,
      );
    } catch (error) {
      setErrors((current) => ({
        ...current,
        draft:
          error instanceof Error ? error.message : "The draft could not be saved.",
      }));
      throw error;
    } finally {
      setSaving(false);
    }
  }, [details, ensureSubmission, fieldExtractions, service]);

  const submit = useCallback(async () => {
    if (!isSubmitEnabled(stateRef.current, details)) {
      dispatch({ type: "mark-missing" });
      return null;
    }
    const submissionId = await ensureSubmission();
    const currentIntakeResult = intakeResultRef.current;
    setSubmitting(true);
    try {
      const draft = await service.getDraft(submissionId);
      if (
        currentIntakeResult?.status === "READY_FOR_EXPOSURE_RECONSTRUCTION" &&
        currentIntakeResult.treatyDetailsConfirmed
      ) {
        recordAudit("Resumed underwriting from an existing exposure reconstruction handoff");
        return {
          submissionId,
          draft: { ...draft, intakeResult: currentIntakeResult },
          details,
          needsReviewCount: stateRef.current.files.filter(
            (file) =>
              REQUIRED_DOCUMENT_TYPES.includes(file.documentType) &&
              file.state === "needs_review",
          ).length,
          auditRecords: [...auditRef.current],
          orchestrationId:
            exposureReconstructionRequestRef.current?.requestId,
          workflowStatus: "exposure_reconstruction" as const,
        };
      }
      const response =
        service.startUnderwriting && currentIntakeResult
          ? await service.startUnderwriting(
              submissionId,
              currentIntakeResult,
            )
          : await service.submitSubmission(submissionId);
      if ("intakeResult" in response) {
        setIntakeResult(response.intakeResult);
      }
      recordAudit(`Started underwriting with status ${response.status}`, {
        agentName: "Workflow Orchestrator",
        agentVersion: "orchestrator-1.0",
      });
      return {
        submissionId,
        draft: { ...draft, intakeResult: "intakeResult" in response ? response.intakeResult : currentIntakeResult ?? draft.intakeResult },
        details,
        needsReviewCount: stateRef.current.files.filter(
          (file) =>
            REQUIRED_DOCUMENT_TYPES.includes(file.documentType) &&
            file.state === "needs_review",
        ).length,
        auditRecords: [...auditRef.current],
        orchestrationId:
          "orchestrationId" in response
            ? response.orchestrationId
            : undefined,
        workflowStatus:
          response.status === "exposure_reconstruction"
            ? response.status
            : undefined,
      };
    } catch (error) {
      setErrors((current) => ({
        ...current,
        workflow:
          error instanceof Error
            ? error.message
            : "Underwriting could not be started.",
      }));
      return null;
    } finally {
      setSubmitting(false);
    }
  }, [details, ensureSubmission, recordAudit, service]);

  const confirmTreatyDetails = useCallback(async () => {
    if (!service.confirmTreatyDetails) return;
    const submissionId = await ensureSubmission();
    window.clearTimeout(patchTimerRef.current);
    setConfirming(true);
    setErrors((current) => {
      const next = { ...current };
      delete next.workflow;
      return next;
    });
    try {
      await service.patchSubmission(submissionId, details, false, fieldExtractions);
      const response = await service.confirmTreatyDetails(
        submissionId,
        user.name,
      );
      setIntakeResult(response.intakeResult);
      setDetailsConfirmation(response.detailsConfirmed);
      recordAudit("Confirmed treaty details for downstream handoff");
    } catch (error) {
      setErrors((current) => ({
        ...current,
        workflow:
          error instanceof Error
            ? error.message
            : "Treaty details could not be confirmed.",
      }));
    } finally {
      setConfirming(false);
    }
  }, [details, ensureSubmission, fieldExtractions, recordAudit, service, user.name]);

  const filesByType = useMemo(
    () =>
      state.files.reduce<Record<DocumentType, SubmissionFile[]>>(
        (groups, file) => {
          groups[file.documentType].push(file);
          return groups;
        },
        {
          broker_slip: [],
          exposure_schedule: [],
          loss_triangles: [],
          cat_model_outputs: [],
          supporting: [],
          unassigned: [],
        },
      ),
    [state.files],
  );
  const autoFilledFields = useMemo(
    () =>
      new Set(
        (Object.entries(fieldExtractions) as Array<
          [TreatyField, TreatyFieldExtractions[TreatyField]]
        >)
          .filter(([, extraction]) => extraction?.state === "ai")
          .map(([field]) => field),
      ),
    [fieldExtractions],
  );

  return {
    state,
    submissionId,
    loaded,
    creationError,
    retryDraftCreation,
    filesByType,
    details,
    autoFilledFields,
    fieldExtractions,
    detailsConfirmation,
    errors,
    toasts,
    activities,
    missingDocuments,
    eventsConnected,
    saving,
    submitting,
    confirming,
    intakeResult,
    satisfiedCount: satisfiedRequiredCount(state),
    submitEnabled:
      isSubmitEnabled(state, details) &&
      isIntakeReadyToStart(intakeResult, Boolean(service.startUnderwriting)),
    addFiles,
    removeFile,
    retryFile,
    assignFile,
    updateField,
    saveDraft,
    confirmTreatyDetails,
    submit,
  };
}
