import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  LoaderCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  DOCUMENT_LABELS,
  type SubmissionActivityEvent,
} from "./types";

interface SubmissionActivityProps {
  activities: SubmissionActivityEvent[];
  issueCount: number;
}

type ActivityStatus = NonNullable<SubmissionActivityEvent["status"]>;

const fileStageOrder = [
  "parsing_documents",
  "extracting_contents",
  "contents_extracted",
  "analysing",
  "classified",
];

const technicalStages = new Set(["parsing_documents"]);

function latestByStage(activities: SubmissionActivityEvent[]) {
  const stages = new Map<string, SubmissionActivityEvent>();
  activities.forEach((activity) => {
    if (activity.stage) stages.set(activity.stage, activity);
  });
  return stages;
}

function statusIcon(status: ActivityStatus, file = false) {
  if (status === "complete") return <CheckCircle2 aria-hidden="true" />;
  if (status === "error") return <AlertTriangle aria-hidden="true" />;
  return file ? <FileText aria-hidden="true" /> : <LoaderCircle className="spin" aria-hidden="true" />;
}

function formatDateTime(value: string | Date, includeDate = true) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const hour = date.getHours();
  const displayHour = hour % 12 || 12;
  const period = hour >= 12 ? "PM" : "AM";
  const time = `${displayHour}.${String(date.getMinutes()).padStart(2, "0")}`;
  if (!includeDate) return `${time} ${period}`;
  const month = date.toLocaleString("en-GB", { month: "short" });
  return `${date.getDate()}-${month}-${date.getFullYear()} ${time}${period}`;
}

function fileStepLabel(activity: SubmissionActivityEvent) {
  switch (activity.stage) {
    case "parsing_documents":
      return "Prepared for document extraction";
    case "extracting_contents":
      return activity.extractionMethod === "spreadsheet_cached_values"
        ? "Reading spreadsheet"
        : "Understanding document";
    case "contents_extracted":
      return activity.message ?? "Content extraction complete";
    case "analysing":
      return "Performing cross-document checks";
    case "classified":
      return activity.documentType
        ? `Classified as ${DOCUMENT_LABELS[activity.documentType]}`
        : "Document classification complete";
    default:
      return activity.message ?? "Processing document";
  }
}

function formatDuration(start: string, end?: string): string {
  if (!end) return "In progress";
  const milliseconds = Math.max(
    0,
    new Date(end).getTime() - new Date(start).getTime(),
  );
  const seconds = Math.max(1, Math.round(milliseconds / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

export function SubmissionActivity({
  activities,
  issueCount,
}: SubmissionActivityProps) {
  const [expanded, setExpanded] = useState(true);
  const [expandedFiles, setExpandedFiles] = useState<Set<string>>(new Set());
  const [technicalDetails, setTechnicalDetails] = useState(false);
  const wasComplete = useRef(false);
  const seenFiles = useRef<Set<string>>(new Set());

  const rootStages = latestByStage(
    activities.filter((activity) => !activity.fileId),
  );
  const fileGroups = new Map<string, SubmissionActivityEvent[]>();
  activities.forEach((activity) => {
    if (!activity.fileId) return;
    const group = fileGroups.get(activity.fileId) ?? [];
    group.push(activity);
    fileGroups.set(activity.fileId, group);
  });

  const files = Array.from(fileGroups.entries()).map(([fileId, events]) => {
    const sortedEvents = [...events].sort(
      (left, right) =>
        new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime(),
    );
    const stages = latestByStage(sortedEvents);
    const steps = fileStageOrder
      .map((stage) => stages.get(stage))
      .filter((event): event is SubmissionActivityEvent => Boolean(event));
    const highestStage = Math.max(
      ...steps.map((event) => fileStageOrder.indexOf(event.stage ?? "")),
    );
    const status: ActivityStatus = steps.some((event) => event.status === "error")
      ? "error"
      : stages.has("classified")
        ? "complete"
        : "active";
    const visibleSteps = steps.filter(
      (event) => technicalDetails || !technicalStages.has(event.stage ?? ""),
    );
    const completedChecks = visibleSteps.filter(
      (event) =>
        event.status === "complete" ||
        fileStageOrder.indexOf(event.stage ?? "") < highestStage,
    ).length;
    const latestEvent = steps.at(-1) ?? sortedEvents.at(-1);
    return {
      fileId,
      fileName:
        sortedEvents.find((event) => event.fileName)?.fileName ?? "Document",
      status,
      currentStage: latestEvent ? fileStepLabel(latestEvent) : "Queued",
      timestamp: latestEvent ? formatDateTime(latestEvent.timestamp, false) : "",
      completedChecks,
      steps: visibleSteps.map((event, index) => {
        const status: ActivityStatus =
          event.status === "error"
            ? "error"
            : fileStageOrder.indexOf(event.stage ?? "") < highestStage
              ? "complete"
              : (event.status ?? "active");
        return {
          event,
          status,
          duration: formatDuration(
            event.timestamp,
            steps[steps.indexOf(event) + 1]?.timestamp,
          ),
          key: `${event.id}-${index}`,
        };
      }),
    };
  });

  const processingComplete =
    files.length > 0 && files.every((file) => file.status !== "active");
  const latestTimestamp = activities
    .map((activity) => new Date(activity.timestamp))
    .filter((timestamp) => Number.isFinite(timestamp.getTime()))
    .sort((left, right) => right.getTime() - left.getTime())[0];

  useEffect(() => {
    if (processingComplete && !wasComplete.current) setExpanded(false);
    wasComplete.current = processingComplete;
  }, [processingComplete]);

  useEffect(() => {
    const newFileIds = files
      .map((file) => file.fileId)
      .filter((fileId) => !seenFiles.current.has(fileId));
    if (newFileIds.length === 0) return;
    newFileIds.forEach((fileId) => seenFiles.current.add(fileId));
    setExpandedFiles((current) => new Set([...current, ...newFileIds]));
  }, [files]);

  const toggleFile = (fileId: string) => {
    setExpandedFiles((current) => {
      const next = new Set(current);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  };

  return (
    <section
      className={`submission-activity panel ${expanded ? "expanded" : "collapsed"}`}
      aria-live="polite"
      aria-label="Submission processing"
    >
      <header>
        <button
          type="button"
          className="activity-toggle"
          aria-expanded={expanded}
          aria-controls="submission-activity-content"
          aria-label={`${expanded ? "Collapse" : "Expand"} submission processing`}
          onClick={() => setExpanded((current) => !current)}
        >
          <div>
            <strong>Submission processing</strong>
            <span>
              {processingComplete
                ? `${files.length} ${files.length === 1 ? "document" : "documents"} processed · ${issueCount} ${issueCount === 1 ? "issue" : "issues"} found · ${latestTimestamp ? formatDateTime(latestTimestamp) : ""}`
                : `${files.length} ${files.length === 1 ? "document" : "documents"} in progress`}
            </span>
          </div>
          {expanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
        </button>
      </header>

      {expanded && (
        <div className="activity-content" id="submission-activity-content">
          <div className="activity-file-list">
            {files.map((file) => {
              const fileExpanded = expandedFiles.has(file.fileId);
              return (
                <article
                  className={`activity-document activity-${file.status}`}
                  key={file.fileId}
                >
                  <button
                    type="button"
                    className="activity-document-toggle"
                    aria-expanded={fileExpanded}
                    aria-controls={`activity-document-${file.fileId}`}
                    onClick={() => toggleFile(file.fileId)}
                  >
                    <span className="activity-marker">
                      {statusIcon(file.status, file.status === "active")}
                    </span>
                    <span className="activity-document-copy">
                      <strong>{file.fileName}</strong>
                      <span>{file.currentStage}</span>
                    </span>
                    <span className="activity-check-count">
                      {file.completedChecks} of 4
                    </span>
                    <time>{file.timestamp}</time>
                    {fileExpanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
                  </button>

                  {fileExpanded && (
                    <ol className="activity-step-list" id={`activity-document-${file.fileId}`}>
                      {file.steps.map(({ event, status, duration, key }) => (
                        <li className={`activity-step activity-${status}`} key={key}>
                          <span className="activity-marker">{statusIcon(status)}</span>
                          <span className="activity-step-copy">
                            <span>{fileStepLabel(event)}</span>
                            <small>{duration}</small>
                            {technicalDetails &&
                              (event.agentName ||
                                event.agentVersion ||
                                event.modelDeployment ||
                                event.fileHash) && (
                                <small className="activity-provenance">
                                  {[
                                    event.agentName,
                                    event.agentVersion,
                                    event.modelDeployment,
                                    event.fileHash
                                      ? `SHA-256 ${event.fileHash.slice(0, 12)}…`
                                      : undefined,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </small>
                              )}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </article>
              );
            })}
          </div>

          <button
            type="button"
            className="technical-details-toggle"
            aria-expanded={technicalDetails}
            onClick={() => setTechnicalDetails((current) => !current)}
          >
            Technical details
            {technicalDetails ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
          </button>
          {technicalDetails && (
            <div className="activity-technical-details">
              {[
                rootStages.get("uploading"),
                rootStages.get("extracting_archive"),
                rootStages.get("parsing_documents"),
                rootStages.get("reconciling_bundle"),
                rootStages.get("bundle_submitted"),
              ]
                .filter((event): event is SubmissionActivityEvent => Boolean(event))
                .map((event) => (
                  <div key={event.id}>
                    <span>{event.message}</span>
                    <time>{formatDateTime(event.timestamp, false)}</time>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
