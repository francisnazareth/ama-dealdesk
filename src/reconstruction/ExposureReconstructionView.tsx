import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock3,
  Download,
  ExternalLink,
  Gauge,
  History,
  RefreshCcw,
  ShieldAlert,
} from "lucide-react";
import type { DemoUser, TreatySubmission } from "../domain";
import { reconstructionService } from "./reconstructionService";
import type {
  EscalationResolutionAction,
  ExposureReconstructionResult,
  ReconstructionFinding,
} from "./types";

const severityOrder = { critical: 0, warning: 1, info: 2 };

function formatCurrency(value: number, currency?: string | null) {
  if (!currency) return "Pending";
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function formatDelta(value?: number | null) {
  if (value === null || value === undefined) return "—";
  return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(2)}%`;
}

function statusLabel(status: ExposureReconstructionResult["status"]) {
  return {
    AWAITING_UNDERWRITER_REVIEW: "Awaiting underwriter review",
    COMPLETED_NO_ESCALATIONS: "Completed · no escalations",
    BLOCKED_MISSING_PRIOR_DATA: "Blocked · missing prior data",
    BLOCKED: "Blocked",
    READY_FOR_PRICING: "Ready for pricing",
  }[status];
}

function findingValue(value: number | string | null | undefined, currency?: string | null) {
  if (typeof value === "number") {
    return currency ? formatCurrency(value, currency) : value.toLocaleString("en-GB");
  }
  return value ?? "—";
}

function RegionalComparison({
  findings,
  currency,
}: {
  findings: ReconstructionFinding[];
  currency: string | null;
}) {
  const rows = findings
    .filter(
      (finding) =>
        finding.rule === "R2" &&
        finding.level.toLowerCase().includes("region") &&
        typeof finding.baseline === "number" &&
        typeof finding.current === "number",
    )
    .slice(0, 8);
  const maximum = Math.max(
    1,
    ...rows.flatMap((row) => [Number(row.baseline), Number(row.current)]),
  );
  if (rows.length === 0) return <p className="empty-copy">No regional comparisons were emitted.</p>;
  return (
    <div className="regional-chart">
      {rows.map((row) => (
        <div className="regional-chart-row" key={row.findingId}>
          <strong>{row.dimension ?? row.title}</strong>
          <div className="regional-bars">
            <span
              className="regional-bar prior"
              style={{ width: `${(Number(row.baseline) / maximum) * 100}%` }}
            >
              {formatCurrency(Number(row.baseline), currency)}
            </span>
            <span
              className={`regional-bar current ${row.escalate ? "over-threshold" : ""}`}
              style={{ width: `${(Number(row.current) / maximum) * 100}%` }}
            >
              {formatCurrency(Number(row.current), currency)}
            </span>
          </div>
          <em className={row.escalate ? "threshold-marker" : ""}>
            {formatDelta(row.deltaPct)}
            {row.escalate ? " · > threshold" : ""}
          </em>
        </div>
      ))}
      <div className="chart-legend">
        <span><i className="legend-prior" /> Prior bound</span>
        <span><i className="legend-current" /> Current</span>
        <span><b /> Material threshold exceeded</span>
      </div>
    </div>
  );
}

export function ExposureReconstructionView({
  treaty,
  user,
  onOpenTimeline,
  onResultUpdated,
  onReadyForPricing,
}: {
  treaty: TreatySubmission;
  user: DemoUser;
  onOpenTimeline: () => void;
  onResultUpdated?: (result: ExposureReconstructionResult) => void;
  onReadyForPricing?: () => void;
}) {
  const [result, setResult] = useState<ExposureReconstructionResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | "critical" | "warning" | "info">("all");
  const [checkedFindingIds, setCheckedFindingIds] = useState<Set<string>>(new Set());
  const [selectedFindings, setSelectedFindings] = useState<ReconstructionFinding[]>([]);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const requestInFlight = useRef(false);
  const resultUpdatedRef = useRef(onResultUpdated);
  useEffect(() => {
    resultUpdatedRef.current = onResultUpdated;
  }, [onResultUpdated]);

  const load = useCallback(async (silent = false) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    if (!silent) setLoading(true);
    setError("");
    try {
      const loaded = await reconstructionService.getResult(treaty.id);
      setResult(loaded);
      if (loaded) resultUpdatedRef.current?.(loaded);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "The result could not be loaded.");
    } finally {
      requestInFlight.current = false;
      if (!silent) setLoading(false);
    }
  }, [treaty.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (loading || result) return;
    const timer = window.setInterval(() => {
      void load(true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [load, loading, result]);

  const findings = useMemo(
    () =>
      [...(result?.findings ?? [])]
        .filter((finding) => filter === "all" || finding.severity === filter)
        .sort(
          (left, right) =>
            severityOrder[left.severity] - severityOrder[right.severity] ||
            Number(right.escalate) - Number(left.escalate) ||
            left.rule.localeCompare(right.rule),
        ),
    [filter, result],
  );
  const brokerComparisons = result?.findings.filter((finding) => finding.rule === "R1") ?? [];
  const openEscalations =
    result?.findings.filter(
      (finding) =>
        finding.escalate &&
        (finding.status === "OPEN" || finding.status === "QUERY_BROKER"),
    ) ?? [];
  const checkedFindings = openEscalations.filter((finding) =>
    checkedFindingIds.has(finding.findingId),
  );
  const allChecked = openEscalations.length > 0 &&
    checkedFindings.length === openEscalations.length;
  const hiddenCheckedCount = checkedFindings.filter(
    (finding) => filter !== "all" && finding.severity !== filter,
  ).length;
  const currency = result?.summary.currency ?? treaty.currency;
  const readyForPricing = result?.status === "READY_FOR_PRICING" &&
    result.summary.openEscalationCount === 0 && openEscalations.length === 0;

  const toggleFinding = (findingId: string) => {
    setCheckedFindingIds((current) => {
      const next = new Set(current);
      if (next.has(findingId)) next.delete(findingId);
      else next.add(findingId);
      return next;
    });
  };

  const openReview = (selection: ReconstructionFinding[]) => {
    setSelectedFindings(selection);
    setComment("");
    setError("");
  };

  const resolve = async (action: EscalationResolutionAction) => {
    if (!result || selectedFindings.length === 0 || !comment.trim()) return;
    setSubmitting(true);
    setError("");
    let updated = result;
    let resolvedCount = 0;
    try {
      for (const finding of selectedFindings) {
        updated = await reconstructionService.resolveFinding(
          updated.resultId,
          finding.findingId,
          action,
          comment.trim(),
        );
        resolvedCount += 1;
        setCheckedFindingIds((current) => {
          const next = new Set(current);
          next.delete(finding.findingId);
          return next;
        });
        setResult(updated);
        resultUpdatedRef.current?.(updated);
      }
      setSelectedFindings([]);
      setComment("");
      if (updated.status === "READY_FOR_PRICING") {
        onReadyForPricing?.();
      }
    } catch (resolutionError) {
      setSelectedFindings((current) => current.slice(resolvedCount));
      setError(
        [
          resolvedCount > 0
            ? `${resolvedCount} of ${selectedFindings.length} findings were updated.`
            : "",
          resolutionError instanceof Error
            ? resolutionError.message
            : "The escalation could not be updated.",
        ]
          .filter(Boolean)
          .join(" "),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const exportResult = () => {
    if (!result) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(result, null, 2)], {
        type: "application/json",
      }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${result.resultId}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="section-header">
        <div>
          <span className="eyebrow">{treaty.id} / Exposure Reconstruction Agent · L3</span>
          <h1>Exposure & loss reconstruction</h1>
          <p>Deterministic comparisons against bound prior-year records, with controlled actions and material-change escalation.</p>
        </div>
        <div className="section-actions">
          <button className="button secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCcw size={15} /> Refresh
          </button>
          <button className="button secondary" disabled={!result} onClick={exportResult}>
            <Download size={16} /> Export result
          </button>
        </div>
      </div>

      {error && <div className="inline-error"><AlertTriangle size={16} /> {error}</div>}
      {loading && <section className="panel reconstruction-empty"><Clock3 /><h2>Exposure Reconstruction Agent is starting…</h2><p>The page will update automatically when reconstructed values are available.</p></section>}
      {!loading && !result && (
        <section className="panel reconstruction-empty">
          <Clock3 className="spin" />
          <h2>Exposure Reconstruction Agent is running</h2>
          <p>Reconciling current schedules against prior-year exposure, loss history and catastrophe-model results. Values will appear here automatically.</p>
        </section>
      )}
      {result && (
        <>
          <div className="reconstruction-status">
            <div>
              {result.status === "READY_FOR_PRICING" ? <CheckCircle2 /> : <ShieldAlert />}
              <span>Status</span>
              <strong>{statusLabel(result.status)}</strong>
            </div>
            <div><Gauge /><span>Current TIV</span><strong>{formatCurrency(result.summary.currentTiv, currency)}</strong></div>
            <div><ArrowRight /><span>Prior bound TIV</span><strong>{formatCurrency(result.summary.priorBoundTiv, currency)}</strong></div>
            <div className={Math.abs(result.summary.deltaPct) > 0.1 ? "material-stat" : ""}>
              <AlertTriangle />
              <span>Programme delta</span>
              <strong>{formatDelta(result.summary.deltaPct)}</strong>
            </div>
            <div><Bot /><span>Open escalations</span><strong>{result.summary.openEscalationCount} / {result.summary.escalationCount}</strong></div>
          </div>

          {result.status === "AWAITING_UNDERWRITER_REVIEW" && openEscalations.length > 0 && (
            <section className="reconstruction-review-gate" aria-labelledby="review-gate-title">
              <div>
                <ShieldAlert aria-hidden="true" />
                <div>
                  <h2 id="review-gate-title">Review required before Step 3</h2>
                  <p>
                    {result.summary.escalationCount - openEscalations.length} of{" "}
                    {result.summary.escalationCount} escalations reviewed. Resolve the{" "}
                    {openEscalations.length} remaining{" "}
                    {openEscalations.length === 1 ? "finding" : "findings"} marked OPEN
                    to unlock Technical Pricing. Check the findings you want to
                    review, then apply one comment and decision to all selected items.
                    Query broker keeps a finding open.
                  </p>
                </div>
              </div>
            </section>
          )}

          <section className="panel reconstruction-findings">
            <div className="panel-heading">
              <div><span className="eyebrow">{result.summary.findingCount} checks</span><h2>Findings & escalations</h2></div>
              <div className="finding-filters">
                {(["all", "critical", "warning", "info"] as const).map((value) => (
                  <button className={filter === value ? "active" : ""} onClick={() => setFilter(value)} key={value}>
                    {value}
                  </button>
                ))}
              </div>
            </div>
            {openEscalations.length > 0 && (
              <div className="finding-selection-actions" aria-label="Review selected findings">
                <label className="finding-select">
                  <input
                    type="checkbox"
                    aria-label="Select all open findings"
                    checked={allChecked}
                    ref={(input) => {
                      if (input) input.indeterminate = checkedFindings.length > 0 && !allChecked;
                    }}
                    onChange={() => setCheckedFindingIds(
                      allChecked ? new Set() : new Set(openEscalations.map((finding) => finding.findingId)),
                    )}
                    disabled={submitting}
                  />
                  Select all open findings
                </label>
                <span aria-live="polite">
                  {checkedFindings.length} of {openEscalations.length} selected
                  {hiddenCheckedCount > 0 && ` · ${hiddenCheckedCount} hidden by severity filter`}
                </span>
                <button
                  type="button"
                  className="button primary compact"
                  disabled={checkedFindings.length === 0 || submitting}
                  onClick={() => openReview(checkedFindings)}
                >
                  Review selected ({checkedFindings.length}) <ArrowRight size={15} />
                </button>
              </div>
            )}
            <div className="findings-table">
              <div className="finding-row finding-head"><span>Select</span><span>Severity</span><span>Rule / finding</span><span>Comparison</span><span>Delta</span><span>Status</span><span /></div>
              {findings.map((finding) => (
                <div className={`finding-row severity-${finding.severity}`} key={finding.findingId}>
                  <span className="finding-select">
                    {finding.escalate && (finding.status === "OPEN" || finding.status === "QUERY_BROKER") && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${finding.rule} · ${finding.title} · ${finding.dimension ?? finding.level}`}
                        checked={checkedFindingIds.has(finding.findingId)}
                        onChange={() => toggleFinding(finding.findingId)}
                        disabled={submitting}
                      />
                    )}
                  </span>
                  <span><i className={`severity-dot ${finding.severity}`} /> {finding.severity}</span>
                  <span><strong>{finding.rule} · {finding.title}</strong><small>{finding.detail}</small></span>
                  <span>{findingValue(finding.baseline, finding.currency)} → {findingValue(finding.current, finding.currency)}</span>
                  <span>{formatDelta(finding.deltaPct)}</span>
                  <span className={`finding-status status-${finding.status.toLowerCase()}`}>{finding.status.replaceAll("_", " ")}</span>
                  <span>
                    <button className="source-button" onClick={onOpenTimeline}><History size={14} /> Audit</button>
                    {finding.escalate && (finding.status === "OPEN" || finding.status === "QUERY_BROKER") && (
                      <button className="button secondary compact" onClick={() => openReview([finding])}>Review</button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <div className="two-columns reconstruction-columns">
            <section className="panel">
              <div className="panel-heading"><div><span className="eyebrow">R1</span><h2>Broker-stated vs. bound baseline</h2></div></div>
              <div className="comparison-list">
                {brokerComparisons.map((finding) => (
                  <div key={finding.findingId}>
                    <strong>{finding.dimension ?? finding.level}</strong>
                    <span>Broker {findingValue(finding.brokerStated, currency)}</span>
                    <span>Bound {findingValue(finding.bound, currency)}</span>
                    <em className={finding.escalate ? "threshold-marker" : ""}>{formatDelta(finding.deltaPct)}</em>
                  </div>
                ))}
              </div>
            </section>
            <section className="panel">
              <div className="panel-heading"><div><span className="eyebrow">R2 · non-colour threshold labels</span><h2>Regional exposure comparison</h2></div></div>
              <RegionalComparison findings={result.findings} currency={currency} />
            </section>
          </div>

          <section className="panel action-ledger">
            <div className="panel-heading">
              <div><span className="eyebrow">Controlled L3 actions</span><h2>Agent action ledger</h2></div>
              <span>{result.actions.length} actions · source values preserved</span>
            </div>
            <div className="action-list">
              {result.actions.map((action) => (
                <div key={action.actionId}>
                  <span className={`action-tag action-${action.actionType.toLowerCase()}`}>{action.actionType === "IMPUTED" ? "Imputed" : action.actionType === "RESTATED" ? "Restated" : action.actionType}</span>
                  <strong>{action.rule}</strong>
                  <p>{action.description}</p>
                  {action.outputRef && <small><ExternalLink size={12} /> {action.outputRef}</small>}
                </div>
              ))}
            </div>
          </section>
          <div className="reconstruction-footer-spacer" aria-hidden="true" />
          <footer className="submission-footer reconstruction-footer" aria-label="Reconstruction next step">
            <div>
              <strong>{readyForPricing ? "Step 2 complete" : "Step 2 review"}</strong>
              <span>
                {readyForPricing
                  ? "Your reviews are saved. Continue to Step 3 to review technical pricing."
                  : openEscalations.length > 0
                    ? `${openEscalations.length} open ${openEscalations.length === 1 ? "finding needs" : "findings need"} review before Step 3.`
                    : result.blockedReason ?? "Technical pricing is not ready. Check the reconstruction status above."}
              </span>
            </div>
            <div>
              <button
                className="button primary"
                disabled={!readyForPricing || loading || submitting || !onReadyForPricing}
                onClick={onReadyForPricing}
              >
                Continue to Technical Pricing <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </footer>
        </>
      )}

      {selectedFindings.length > 0 && (
        <div className="modal-backdrop finding-review-backdrop" role="presentation">
          <section className="modal resolution-modal" role="dialog" aria-modal="true" aria-labelledby="resolution-title">
            <span className="eyebrow">
              {selectedFindings.length === 1
                ? `${selectedFindings[0].rule} · ${selectedFindings[0].severity}`
                : `${selectedFindings.length} selected open findings`}
            </span>
            <h2 id="resolution-title">
              {selectedFindings.length === 1
                ? selectedFindings[0].title
                : `Review ${selectedFindings.length} selected findings`}
            </h2>
            {selectedFindings.length === 1 ? (
              <p>{selectedFindings[0].detail}</p>
            ) : (
              <div className="resolution-group-list">
                {selectedFindings.map((finding) => (
                  <div key={finding.findingId}>
                    <strong>{finding.title}</strong>
                    <span>{finding.dimension ?? finding.level} · {formatDelta(finding.deltaPct)}</span>
                  </div>
                ))}
              </div>
            )}
            <label>
              Review comment
              <textarea value={comment} onChange={(event) => setComment(event.target.value)} disabled={submitting} placeholder={`Record ${user.name}'s evidence and rationale…`} />
            </label>
            <p className="resolution-note">
              A comment is mandatory. {selectedFindings.length > 1
                ? "The same decision and comment will be recorded separately against every selected finding. "
                : ""}
              The original findings and source evidence remain immutable in the audit trail.
            </p>
            {error && <div className="inline-error"><AlertTriangle size={16} /> {error}</div>}
            <div className="button-row resolution-actions">
              <button className="button secondary" onClick={() => setSelectedFindings([])} disabled={submitting}>Cancel</button>
              <button className="button secondary" onClick={() => void resolve("QUERY_BROKER")} disabled={!comment.trim() || submitting}>Query broker</button>
              <button className="button secondary" onClick={() => void resolve("OVERRIDDEN")} disabled={!comment.trim() || submitting}>
                {selectedFindings.length > 1 ? "Override selected" : "Override"}
              </button>
              <button className="button primary" onClick={() => void resolve("ACCEPTED")} disabled={!comment.trim() || submitting}>
                {selectedFindings.length > 1 ? "Approve selected" : "Approve finding"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
