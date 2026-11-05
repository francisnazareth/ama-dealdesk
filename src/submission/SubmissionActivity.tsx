import {
  AlertTriangle,
  CheckCircle2,
  LoaderCircle,
  Radio,
} from "lucide-react";
import type { SubmissionActivityEvent } from "./types";

interface SubmissionActivityProps {
  activities: SubmissionActivityEvent[];
  connected: boolean;
}

export function SubmissionActivity({
  activities,
  connected,
}: SubmissionActivityProps) {
  if (activities.length === 0) return null;
  return (
    <section className="submission-activity panel" aria-live="polite">
      <header>
        <div>
          <strong>Submission processing</strong>
          <span>Live updates from the upload API and intake agent</span>
        </div>
        <span className={connected ? "connected" : "reconnecting"}>
          <Radio /> {connected ? "Live" : "Reconnecting"}
        </span>
      </header>
      <ol>
        {activities.map((activity) => (
          <li className={`activity-${activity.status ?? "active"}`} key={activity.id}>
            <span>
              {activity.status === "complete" ? (
                <CheckCircle2 />
              ) : activity.status === "error" ? (
                <AlertTriangle />
              ) : (
                <LoaderCircle className="spin" />
              )}
            </span>
            <div>
              <strong>{activity.message}</strong>
              <small>
                {new Date(activity.timestamp).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
                {activity.confidence !== undefined &&
                  ` · ${Math.round(activity.confidence * 100)}% confidence`}
              </small>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
