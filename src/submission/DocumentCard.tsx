import { useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  FileUp,
  LoaderCircle,
  RotateCcw,
  X,
  XCircle,
} from "lucide-react";
import {
  DOCUMENT_ACCEPTS,
  DOCUMENT_LABELS,
  type DocumentType,
  type SubmissionFile,
} from "./types";

export interface DocumentCardProps {
  documentType: DocumentType;
  helperText: string;
  files: SubmissionFile[];
  required?: boolean;
  collapsible?: boolean;
  missing?: boolean;
  error?: string;
  notices?: string[];
  onFiles: (files: File[], documentType: DocumentType) => void;
  onRemove: (file: SubmissionFile) => void;
  onRetry: (file: SubmissionFile) => void;
  headerAction?: ReactNode;
  renderFiles?: (summary: ReactNode) => ReactNode;
}

function formatSize(size: number): string {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function FileState({
  file,
  onRemove,
  onRetry,
}: {
  file: SubmissionFile;
  onRemove: () => void;
  onRetry: () => void;
}) {
  const [showAllIssues, setShowAllIssues] = useState(false);
  const fileName = file.displayName ?? file.file.name;
  const fileSize = file.displaySize ?? file.file.size;
  const severityOrder = { critical: 0, warning: 1, info: 2 };
  const issues = [...file.issues].sort(
    (left, right) =>
      severityOrder[left.severity] - severityOrder[right.severity],
  );
  const visibleIssues = showAllIssues ? issues : issues.slice(0, 2);
  const issueSummary = (["critical", "warning", "info"] as const)
    .map((severity) => {
      const count = issues.filter((issue) => issue.severity === severity).length;
      return count
        ? `${count} ${severity}${count === 1 ? "" : "s"}`
        : "";
    })
    .filter(Boolean)
    .join(" · ");
  return (
    <div className={`document-file state-${file.state}`}>
      <div className="document-file-heading">
        <span>
          {file.state === "ready" && <CheckCircle2 />}
          {file.state === "needs_review" && <AlertTriangle />}
          {file.state === "failed" && <XCircle />}
          {file.state === "processing" && <LoaderCircle className="spin" />}
          {file.state === "uploading" && <FileUp />}
        </span>
        <div>
          <strong>{fileName}</strong>
          <small>{formatSize(fileSize)}</small>
        </div>
        <button type="button" onClick={onRemove} aria-label={`Remove ${fileName}`}>
          <X />
        </button>
      </div>
      <div className="document-file-content">
        {file.state === "uploading" && (
          <div className="upload-progress">
            <div><span style={{ width: `${file.progress}%` }} /></div>
            <strong>{file.progress}%</strong>
          </div>
        )}
        {file.state === "processing" && (
          <p className="processing-copy"><LoaderCircle className="spin" /> {file.activity ?? "Intake agent reading..."}</p>
        )}
        {(file.state === "ready" || file.state === "needs_review") && (
          <div className="document-fact-section">
            <strong>Key facts</strong>
            <ul className="document-facts">
              {file.facts.slice(0, 4).map((fact) => <li key={fact}>{fact}</li>)}
            </ul>
          </div>
        )}
        {file.state === "needs_review" && issues.length > 0 && (
          <div className="document-issue-section">
            <strong>{issueSummary}</strong>
            <ul className="document-issues">
              {visibleIssues.map((issue) => (
                <li className={`issue-${issue.severity}`} key={issue.message}>
                  <span>{issue.severity}</span>
                  {issue.message}
                </li>
              ))}
            </ul>
            {issues.length > 2 && (
              <button
                type="button"
                className="issue-toggle"
                onClick={() => setShowAllIssues((current) => !current)}
              >
                {showAllIssues ? "Show fewer issues" : `View all ${issues.length} issues`}
              </button>
            )}
          </div>
        )}
        {file.state === "failed" && (
          <div className="document-failure">
            <span>{file.error ?? "The file could not be processed."}</span>
            {file.retryable !== false ? (
              <button type="button" className="button secondary compact" onClick={onRetry}>
                <RotateCcw /> Retry
              </button>
            ) : (
              <span>Remove this file and upload the bundle again.</span>
            )}
          </div>
        )}
      </div>
      <span className="sr-only" aria-live="polite">
        {fileName} is {file.state.replace("_", " ")}
      </span>
    </div>
  );
}

export function DocumentCard({
  documentType,
  helperText,
  files,
  required = false,
  collapsible = false,
  missing = false,
  error,
  notices = [],
  onFiles,
  onRemove,
  onRetry,
  headerAction,
  renderFiles,
}: DocumentCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(!collapsible);
  const [dragging, setDragging] = useState(false);
  const openPicker = () => inputRef.current?.click();
  const accepts = DOCUMENT_ACCEPTS[documentType];

  return (
    <section
      className={`document-card ${missing ? "is-missing" : ""} ${collapsible ? "supporting-card" : ""}`}
    >
      <header>
        <div>
          <h2>{DOCUMENT_LABELS[documentType]}</h2>
          <p>{helperText}</p>
        </div>
        {required && files.length === 0 && (
          <span className={`required-tag ${missing ? "missing" : ""}`}>Required</span>
        )}
        {collapsible && (
          <button
            type="button"
            className="collapse-button"
            onClick={() => setExpanded((current) => !current)}
            aria-expanded={expanded}
            aria-label={`${expanded ? "Collapse" : "Expand"} supporting documents`}
          >
            <ChevronDown className={expanded ? "expanded" : ""} />
          </button>
        )}
        {headerAction}
      </header>
      {notices.length > 0 && (
        <div className="supporting-missing-notice" role="status">
          <AlertTriangle />
          <div>
            <strong>Missing supporting documents</strong>
            <ul>
              {notices.map((notice) => <li key={notice}>{notice}</li>)}
            </ul>
          </div>
        </div>
      )}
      {expanded && (
        <>
          {(files.length === 0 || documentType === "supporting") && (
            <div
              className={`card-drop-target ${dragging ? "dragging" : ""}`}
              role="button"
              tabIndex={0}
              aria-label={`Upload ${DOCUMENT_LABELS[documentType]}`}
              onClick={openPicker}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  openPicker();
                }
              }}
              onDragOver={(event) => event.preventDefault()}
              onDragEnter={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                onFiles(Array.from(event.dataTransfer.files), documentType);
              }}
            >
              <input
                ref={inputRef}
                type="file"
                multiple={documentType === "supporting"}
                tabIndex={-1}
                aria-hidden="true"
                accept={accepts.join(",")}
                onChange={(event) => {
                  onFiles(Array.from(event.target.files ?? []), documentType);
                  event.target.value = "";
                }}
              />
              <FileUp />
              <span>Drop file or <strong>browse</strong></span>
              <small>{accepts.map((type) => type.slice(1).toUpperCase()).join(", ")}</small>
            </div>
          )}
          {(renderFiles ?? ((summary) => summary))(files.map((file) => (
            <FileState
              key={file.localId}
              file={file}
              onRemove={() => onRemove(file)}
              onRetry={() => onRetry(file)}
            />
          )))}
          {error && <p className="submission-inline-error" role="alert">{error}</p>}
        </>
      )}
    </section>
  );
}
