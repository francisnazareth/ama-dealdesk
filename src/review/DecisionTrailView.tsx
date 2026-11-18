import { useEffect, useState } from "react";
import type { DecisionTrailEvent, TreatyReviewEvidence } from "../../contracts/generated/typescript/v1_14_0/review_evidence";
import { ProvenanceScope, ValueIdSource } from "./Provenance";
import { actorName, decisionSummary, evidenceText, modelName } from "./reviewPresentation";
import { reviewService } from "./reviewService";
import type { TreatySubmission } from "../domain";

const filters = ["All", "Humans only", "Agents only", "Escalations and approvals"] as const;
type Filter = typeof filters[number];

function matches(event: DecisionTrailEvent, filter: Filter) {
  if (filter === "Humans only") return event.actor.type === "Human";
  if (filter === "Agents only") return event.actor.type === "Agent";
  if (filter === "Escalations and approvals") return /escalat|approv|referr|authority/i.test(event.action) ||
    event.governance.some(rule => !/^(pass|passed|allow|allowed|ok|green)$/i.test(rule.result));
  return true;
}

export function DecisionTrailView({ treaty }: { treaty: Pick<TreatySubmission, "id"> }) {
  const [state, setState] = useState<{ referenceId: string; evidence?: TreatyReviewEvidence; error?: string }>({ referenceId: treaty.id });
  const [filter, setFilter] = useState<Filter>("All");
  const [run, setRun] = useState("all");
  const [attempt, setAttempt] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setState({ referenceId: treaty.id });
    setFilter("All"); setRun("all"); setExportError("");
    void reviewService.trail(treaty.id, controller.signal).then(evidence => {
      if (!active) return;
      setState({ referenceId: treaty.id, evidence });
      setRun(evidence.runs.find(item => item.submissionId === treaty.id || item.runId === treaty.id)?.runId ?? "all");
    }).catch((cause: unknown) => {
      if (active) setState({ referenceId: treaty.id, error: cause instanceof Error ? cause.message : "The decision trail could not be loaded." });
    });
    return () => { active = false; controller.abort(); };
  }, [treaty.id, attempt]);
  const evidence = state.referenceId === treaty.id ? state.evidence : undefined;
  const error = state.referenceId === treaty.id ? state.error : undefined;
  const hasCapturedEvents = Boolean(evidence && evidence.verification.eventCount > 0 && evidence.events.length > 0);
  const events = evidence?.events.filter(event => (run === "all" || event.runId === run) && matches(event, filter))
    .sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.sequence - b.sequence) ?? [];
  const download = async (format: "json" | "csv") => {
    if (exporting) return;
    setExporting(true); setExportError("");
    try { await reviewService.exportTrail(treaty.id, format); }
    catch (cause) { setExportError(cause instanceof Error ? cause.message : "The full trail could not be exported."); }
    finally { setExporting(false); }
  };
  return <ProvenanceScope referenceId={treaty.id}>
    <div className="decision-trail">
      <header className="section-header">
        <div><span className="eyebrow">{treaty.id} / Append-only record</span><h1>Decision trail</h1>
          <p>Facts, calculations, recommendations and human decisions, oldest first by event time, with sequence breaking ties. Times are local to your browser.</p></div>
        <div className="section-actions">
          <button type="button" className="button secondary" onClick={() => setAttempt(current => current + 1)}>Refresh</button>
          {(["json", "csv"] as const).map(format => <button key={format} type="button" className="button secondary"
            disabled={!evidence || exporting} onClick={() => void download(format)}>Export full history ({format.toUpperCase()})</button>)}
        </div>
      </header>
      <section className="panel trail-integrity" aria-label="Record integrity">
        <strong role="status" className={evidence?.verification.verified === true && hasCapturedEvents ? "trail-verified" : "trail-unverified"}>
          {evidence ? !evidence.verification.verified ? "Trail broken ✗" : hasCapturedEvents ? "Trail verified ✓" : "No events captured" :
            error ? "Integrity unavailable" : "Checking integrity…"}
        </strong>
        <p>Scope: {evidence?.verification.scope ?? "Integrity since capture; imported history is not retroactively attested."}</p>
        <p>Legacy import note: imported history is not retroactively attested.{evidence ? ` ${evidence.verification.legacyEventCount} imported events.` : ""}</p>
        {evidence && <p>{evidence.verification.eventCount} captured events · Head hash: <code>{evidence.verification.headHash}</code>
          {evidence.verification.brokenAt !== null && ` · Broken at sequence ${evidence.verification.brokenAt}`}</p>}
      </section>
      {error && <p role="alert">Decision trail unavailable: {error}</p>}
      {exportError && <p role="alert">Export failed: {exportError}</p>}
      {!evidence && !error && <p role="status">Loading decision trail…</p>}
      {evidence && <>
        <div className="trail-filters">
          <div role="group" aria-label="Filter decision trail">{filters.map(option => <button type="button" key={option}
            className="button secondary" aria-pressed={filter === option} onClick={() => setFilter(option)}>{option}</button>)}</div>
          <label>Run <select aria-label="Decision trail run" value={run} onChange={event => setRun(event.target.value)}>
            <option value="all">All runs</option>{evidence.runs.map(item =>
              <option value={item.runId} key={item.runId}>{item.submissionId ?? item.runId} · {item.runId}</option>)}
          </select></label>
        </div>
        <p>Showing {events.length} of {evidence.events.length} events. Exports always include full history across all runs in immutable append sequence, regardless of these filters.</p>
        <ol className="trail-events" aria-label="Decision trail events">{events.map(event => <li key={event.eventId}
          className={`panel trail-event${event.actor.type === "Human" ? " trail-human-decision" : ""}`}>
          <header><h2>{event.action}</h2><time dateTime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString()}</time></header>
          {event.actor.type === "Human" && <strong>Human decision</strong>}
          {decisionSummary(event) && <p>{decisionSummary(event)}</p>}
          <p>{actorName(event.actor)}</p>
          <dl className="evidence-fields">
            <div><dt>Object</dt><dd>{evidenceText(event.objectId)}</dd></div>
            <div><dt>Before → after</dt><dd>{evidenceText(event.before)} → {evidenceText(event.after)}</dd></div>
            <div><dt>Reason</dt><dd>{evidenceText(event.reason)}</dd></div>
            <div><dt>Executed model</dt><dd>{modelName(event.model)}</dd></div>
            <div><dt>Model version / prompt</dt><dd>{event.model.kind === "MODEL"
              ? `${evidenceText(event.model.version)} / ${evidenceText(event.model.promptVersion)}` : "Source not captured"}</dd></div>
            <div><dt>Governance</dt><dd>{event.governance.length ? <ul>{event.governance.map((rule, index) =>
              <li key={`${rule.rule}-${index}`}>{rule.rule}: {rule.result} · {rule.message}</li>)}</ul> : "Source not captured"}</dd></div>
            <div><dt>Provenance</dt><dd>{event.valueIds.length ? <ul>{event.valueIds.map(valueId =>
              <li key={valueId}><ValueIdSource valueId={valueId} /></li>)}</ul> : "Source not captured"}</dd></div>
          </dl>
          <footer>Run {event.runId} · {event.eventId}{event.legacy ? " · Legacy import" : ""}</footer>
        </li>)}</ol>
        {!events.length && <p>{evidence.events.length ? "No events match this run and filter." : "No events captured."}</p>}
      </>}
    </div>
  </ProvenanceScope>;
}
