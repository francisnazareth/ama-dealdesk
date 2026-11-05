import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { DemoUser } from "../domain";
import {
  initialSubmissionState,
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
  type SubmissionAuditRecord,
  type SubmissionFile,
  type TreatyDetails,
  type TreatyField,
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

export function useSubmissionUpload({
  user,
  service = submissionService,
}: UseSubmissionUploadOptions) {
  const [state, dispatch] = useReducer(submissionReducer, initialSubmissionState);
  const [details, setDetails] = useState<TreatyDetails>(() => EMPTY_TREATY_DETAILS(user));
  const [autoFilledFields, setAutoFilledFields] = useState<Set<TreatyField>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toasts, setToasts] = useState<SubmissionToast[]>([]);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submissionIdRef = useRef<string>();
  const creationRef = useRef<Promise<string>>();
  const stateRef = useRef(state);
  const auditRef = useRef<SubmissionAuditRecord[]>([]);
  const patchTimerRef = useRef<number>();
  stateRef.current = state;

  const recordAudit = useCallback(
    (
      what: string,
      options?: {
        hash?: string;
        agentName?: string;
        agentVersion?: string;
      },
    ) => {
      auditRef.current.push({
        who: user.name,
        what,
        when: new Date().toISOString(),
        fileHash: options?.hash,
        agentName: options?.agentName ?? "Atlas Workbench",
        agentVersion: options?.agentVersion ?? "web-1.0",
      });
    },
    [user.name],
  );

  const ensureSubmission = useCallback(async () => {
    if (submissionIdRef.current) return submissionIdRef.current;
    if (!creationRef.current) {
      creationRef.current = service.createSubmission().then(({ submissionId }) => {
        submissionIdRef.current = submissionId;
        return submissionId;
      });
    }
    return creationRef.current;
  }, [service]);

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
    async (localId: string, fileId: string, hash: string) => {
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
          },
        });
        if (status.extracted) {
          setDetails((current) => ({ ...current, ...status.extracted }));
          setAutoFilledFields(
            (current) =>
              new Set([
                ...current,
                ...(Object.keys(status.extracted ?? {}) as TreatyField[]),
              ]),
          );
        }
        recordAudit(`Intake processing completed with state ${status.state}`, {
          hash,
          agentName: "Submission Intake Agent",
          agentVersion: "intake-1.0",
        });
        return;
      }
    },
    [ensureSubmission, recordAudit, service],
  );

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
      };
      dispatch({ type: "add", file: pending });

      try {
        const [submissionId, hash] = await Promise.all([
          ensureSubmission(),
          hashFile(file),
        ]);
        dispatch({ type: "update", localId, changes: { hash } });
        const { fileId } = await service.uploadFile(
          submissionId,
          file,
          target,
          (progress) =>
            dispatch({ type: "update", localId, changes: { progress } }),
        );
        recordAudit(`Uploaded ${file.name}`, {
          hash,
          agentName: "Submission Intake Agent",
          agentVersion: "upload-1.0",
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
            fileId,
            documentType: assignedType,
            confidence: classification.confidence,
            state: "processing",
            progress: 100,
          },
        });
        recordAudit(
          `Classified ${file.name} as ${DOCUMENT_LABELS[classification.documentType]}`,
          {
            hash,
            agentName: "Document Classification Agent",
            agentVersion: "classifier-1.0",
          },
        );
        showToast(
          classification.confidence >= 0.7
            ? `${file.name} → ${DOCUMENT_LABELS[classification.documentType]} (${Math.round(classification.confidence * 100)}% confidence)`
            : `${file.name} → Unassigned (${Math.round(classification.confidence * 100)}% confidence)`,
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
            error: error instanceof Error ? error.message : "Upload failed.",
          },
        });
      }
    },
    [
      ensureSubmission,
      pollStatus,
      recordAudit,
      service,
      showToast,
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
      dispatch({ type: "reassign", localId: file.localId, documentType });
      setErrors((current) => {
        const next = { ...current };
        delete next.unassigned;
        return next;
      });
      await pollStatus(file.localId, file.fileId, file.hash);
    },
    [pollStatus],
  );

  const updateField = useCallback(
    (field: TreatyField, value: string) => {
      setDetails((current) => ({ ...current, [field]: value }));
      setAutoFilledFields((current) => {
        const next = new Set(current);
        next.delete(field);
        return next;
      });
      recordAudit(`Edited treaty field ${field}`, {
        agentName: "Atlas Workbench",
        agentVersion: "web-1.0",
      });
    },
    [recordAudit],
  );

  useEffect(() => {
    if (!submissionIdRef.current) return;
    window.clearTimeout(patchTimerRef.current);
    patchTimerRef.current = window.setTimeout(async () => {
      setSaving(true);
      try {
        await service.patchSubmission(submissionIdRef.current!, details);
      } finally {
        setSaving(false);
      }
    }, 800);
    return () => window.clearTimeout(patchTimerRef.current);
  }, [details, service]);

  const saveDraft = useCallback(async () => {
    const submissionId = await ensureSubmission();
    setSaving(true);
    try {
      await service.patchSubmission(submissionId, details);
    } finally {
      setSaving(false);
    }
  }, [details, ensureSubmission, service]);

  const submit = useCallback(async () => {
    if (!isSubmitEnabled(stateRef.current, details)) {
      dispatch({ type: "mark-missing" });
      return null;
    }
    const submissionId = await ensureSubmission();
    setSubmitting(true);
    try {
      const response = await service.submitSubmission(submissionId);
      recordAudit(`Submitted to agents with status ${response.status}`, {
        agentName: "Workflow Orchestrator",
        agentVersion: "orchestrator-1.0",
      });
      return {
        submissionId,
        details,
        needsReviewCount: stateRef.current.files.filter(
          (file) =>
            REQUIRED_DOCUMENT_TYPES.includes(file.documentType) &&
            file.state === "needs_review",
        ).length,
        auditRecords: [...auditRef.current],
      };
    } finally {
      setSubmitting(false);
    }
  }, [details, ensureSubmission, recordAudit, service]);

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

  return {
    state,
    filesByType,
    details,
    autoFilledFields,
    errors,
    toasts,
    saving,
    submitting,
    satisfiedCount: satisfiedRequiredCount(state),
    submitEnabled: isSubmitEnabled(state, details),
    addFiles,
    removeFile,
    retryFile,
    assignFile,
    updateField,
    saveDraft,
    submit,
  };
}
