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
}

type ActivityStatus = NonNullable<SubmissionActivityEvent["status"]>;

const fileStageOrder = [
  "parsing_documents",
  "extracting_contents",
  "contents_extracted",
  "analysing",
  "classified",
];

function latestByStage(activities: SubmissionActivityEvent[]) {
  const stages = new Map<string, SubmissionActivityEvent>();
  activities.forEach((activity) => {
    if (activity.stage) stages.set(activity.stage, activity);
  });
  return stages;
}

function statusIcon(status: ActivityStatus, file = false) {
  if (status === "complete") return <CheckCircle2 />;
  if (status === "error") return <AlertTriangle />;
  return file ? <FileText /> : <LoaderCircle className="spin" />;
}

function eventTime(activity: SubmissionActivityEvent) {
  return new Date(activity.timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function fileStepLabel(activity: SubmissionActivityEvent) {
  switch (activity.stage) {
    case "parsing_documents":
      return "Prepared for document extraction";
    case "extracting_contents":
      return activity.message ?? "Extracting document contents";
    case "contents_extracted":
      return activity.message ?? "Content extraction complete";
    case "analysing":
      return "Analysing extracted content with Azure OpenAI";
    case "classified":
      return activity.documentType
        ? `Classified as ${DOCUMENT_LABELS[activity.documentType]}`
        : "Document classification complete";
    default:
      return activity.message ?? "Processing document";
  }
}

function elapsedTime(activities: SubmissionActivityEvent[]): string {
  const times = activities
    .map((activity) => new Date(activity.timestamp).getTime())
    .filter(Number.isFinite);
  if (times.length < 2) return "under 1s";
  const seconds = Math.max(1, Math.round((Math.max(...times) - Math.min(...times)) / 1000));
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes > 0 ? `${minutes}m ${remainder}s` : `${seconds}s`;
}

export function SubmissionActivity({
  activities,
}: SubmissionActivityProps) {
  const [expanded, setExpanded] = useState(true);
  const wasComplete = useRef(false);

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
    const stages = latestByStage(events);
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
    return {
      fileId,
      fileName:
        events.find((event) => event.fileName)?.fileName ?? "Document",
      status,
      steps: steps.map((event) => {
        const status: ActivityStatus =
          event.status === "error"
            ? "error"
            : fileStageOrder.indexOf(event.stage ?? "") < highestStage
              ? "complete"
              : (event.status ?? "active");
        return { event, status };
      }),
    };
  });

  const processingEvent = rootStages.get("parsing_documents");
  const processingStatus: ActivityStatus = files.some(
    (file) => file.status === "error",
  )
    ? "error"
    : files.length > 0 && files.every((file) => file.status === "complete")
      ? "complete"
      : "active";
  const rootItems = [
    rootStages.get("uploading"),
    rootStages.get("extracting_archive"),
  ].filter((event): event is SubmissionActivityEvent => Boolean(event));
  const submittedEvent = rootStages.get("bundle_submitted");
  const reconciliationEvent = rootStages.get("reconciling_bundle");
  const processingComplete =
    files.length > 0 && files.every((file) => file.status === "complete");

  useEffect(() => {
    if (processingComplete && !wasComplete.current) setExpanded(false);
    wasComplete.current = processingComplete;
  }, [processingComplete]);

  return (
    <section
      className={`submission-activity panel ${expanded ? "expanded" : "collapsed"}`}
      aria-live="polite"
      aria-label="Submission processing tree"
    >
      <header>
        <button
          type="button"
          className="activity-toggle"
          aria-expanded={expanded}
          aria-controls="submission-activity-tree"
          aria-label={`${expanded ? "Collapse" : "Expand"} submission processing`}
          onClick={() => setExpanded((current) => !current)}
        >
          <div>
            <strong>Submission processing</strong>
            <span>
              {processingComplete
                ? `${files.length} ${files.length === 1 ? "document" : "documents"} processed in ${elapsedTime(activities)}${expanded ? "" : " · View log"}`
                : "Live updates from the upload API and intake agent"}
            </span>
          </div>
          {expanded ? <ChevronUp /> : <ChevronDown />}
        </button>
      </header>
      {expanded && <ol className="activity-tree" id="submission-activity-tree">
        {rootItems.map((activity) => {
          const status = activity.status ?? "active";
          return (
            <li className={`activity-node activity-${status}`} key={activity.id}>
              <span className="activity-marker">{statusIcon(status)}</span>
              <div className="activity-copy">
                <strong>{activity.message}</strong>
                <small>{eventTime(activity)}</small>
              </div>
            </li>
          );
        })}
        {(processingEvent || files.length > 0) && (
          <li className={`activity-node activity-${processingStatus}`}>
            <span className="activity-marker">{statusIcon(processingStatus)}</span>
            <div className="activity-copy">
              <strong>Validating and extracting documents</strong>
              {processingEvent && <small>{eventTime(processingEvent)}</small>}
              {files.length > 0 && (
                <ol className="activity-file-tree">
                  {files.map((file) => (
                    <li
                      className={`activity-file activity-${file.status}`}
                      key={file.fileId}
                    >
                      <span className="activity-marker">
                        {statusIcon(file.status, file.status === "active")}
                      </span>
                      <div className="activity-copy">
                        <strong>{file.fileName}</strong>
                        <ol className="activity-step-tree">
                          {file.steps.map(({ event, status }) => (
                            <li
                              className={`activity-step activity-${status}`}
                              key={event.id}
                            >
                              <span className="activity-marker">
                                {statusIcon(status)}
                              </span>
                              <div className="activity-copy">
                                <span>{fileStepLabel(event)}</span>
                                <small>
                                  {eventTime(event)}
                                  {event.confidence !== undefined &&
                                    ` · ${Math.round(event.confidence * 100)}% confidence`}
                                </small>
                                {(event.agentName ||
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
                                    ].filter(Boolean).join(" · ")}
                                  </small>
                                )}
                              </div>
                            </li>
                          ))}
                        </ol>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              {reconciliationEvent && (
                <li className="activity-node activity-complete">
                  <span className="activity-marker">{statusIcon("complete")}</span>
                  <div className="activity-copy">
                    <strong>{reconciliationEvent.message}</strong>
                    <small>{eventTime(reconciliationEvent)}</small>
                    <small className="activity-provenance">
                      {[
                        reconciliationEvent.agentName,
                        reconciliationEvent.agentVersion,
                        reconciliationEvent.modelDeployment,
                      ].filter(Boolean).join(" · ")}
                    </small>
                  </div>
                </li>
              )}
            </div>
          </li>
        )}
        {submittedEvent && (
          <li className="activity-node activity-complete">
            <span className="activity-marker">{statusIcon("complete")}</span>
            <div className="activity-copy">
              <strong>{submittedEvent.message}</strong>
              <small>{eventTime(submittedEvent)}</small>
            </div>
          </li>
        )}
      </ol>}
    </section>
  );
}
