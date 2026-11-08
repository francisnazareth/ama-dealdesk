import {
  REQUIRED_DOCUMENT_TYPES,
  type DocumentType,
  type IntakeResult,
  type SubmissionFile,
  type SubmissionState,
  type TreatyDetails,
} from "./types";

export type SubmissionAction =
  | { type: "add"; file: SubmissionFile }
  | { type: "hydrate"; files: SubmissionFile[] }
  | { type: "update"; localId: string; changes: Partial<SubmissionFile> }
  | { type: "remove"; localId: string }
  | { type: "reassign"; localId: string; documentType: DocumentType }
  | { type: "mark-missing" }
  | { type: "clear-missing"; documentType: DocumentType };

export const initialSubmissionState: SubmissionState = {
  files: [],
  missingTypes: [],
};

export function submissionReducer(
  state: SubmissionState,
  action: SubmissionAction,
): SubmissionState {
  switch (action.type) {
    case "hydrate":
      return {
        files: action.files,
        missingTypes: [],
      };
    case "add":
      return {
        ...state,
        files: [...state.files, action.file],
        missingTypes: state.missingTypes.filter(
          (documentType) => documentType !== action.file.documentType,
        ),
      };
    case "update":
      return {
        ...state,
        files: state.files.map((file) =>
          file.localId === action.localId ? { ...file, ...action.changes } : file,
        ),
      };
    case "remove":
      return {
        ...state,
        files: state.files.filter((file) => file.localId !== action.localId),
      };
    case "reassign":
      return {
        ...state,
        files: state.files.map((file) =>
          file.localId === action.localId
            ? { ...file, documentType: action.documentType }
            : file,
        ),
        missingTypes: state.missingTypes.filter(
          (documentType) => documentType !== action.documentType,
        ),
      };
    case "mark-missing":
      return {
        ...state,
        missingTypes: REQUIRED_DOCUMENT_TYPES.filter(
          (documentType) =>
            !state.files.some(
              (file) =>
                file.documentType === documentType &&
                (file.state === "ready" || file.state === "needs_review"),
            ),
        ),
      };
    case "clear-missing":
      return {
        ...state,
        missingTypes: state.missingTypes.filter(
          (documentType) => documentType !== action.documentType,
        ),
      };
  }
}

export function isDocumentSatisfied(
  state: SubmissionState,
  documentType: DocumentType,
): boolean {
  return state.files.some(
    (file) =>
      file.documentType === documentType &&
      (file.state === "ready" || file.state === "needs_review"),
  );
}

export function satisfiedRequiredCount(state: SubmissionState): number {
  return REQUIRED_DOCUMENT_TYPES.filter((documentType) =>
    isDocumentSatisfied(state, documentType),
  ).length;
}

export function isSubmitEnabled(
  state: SubmissionState,
  details: TreatyDetails,
): boolean {
  return (
    REQUIRED_DOCUMENT_TYPES.every((documentType) =>
      isDocumentSatisfied(state, documentType),
    ) &&
    details.cedent.trim().length > 0 &&
    details.inceptionDate.length > 0
  );
}

export function isIntakeReadyToStart(
  intakeResult: IntakeResult | undefined,
  requiresValidatedIntake: boolean,
): boolean {
  if (!requiresValidatedIntake) return true;
  return Boolean(
    intakeResult?.treatyDetailsConfirmed &&
      (intakeResult.status === "INTAKE_COMPLETE" ||
        intakeResult.status === "READY_FOR_EXPOSURE_RECONSTRUCTION"),
  );
}
