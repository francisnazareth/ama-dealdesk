import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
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
import { ProvenanceScope, ValueSource } from "../review/Provenance";
import type {
  EscalationResolutionAction,
  ExposureReconstructionResult,
  ExposureBasisInput,
  ReconstructionFinding,
} from "./types";

const severityOrder = { critical: 0, warning: 1, info: 2 };
const findingStatuses: EscalationResolutionAction[] = ["OPEN", "NOTED", "LOAD_IN_PRICING", "ASK_BROKER", "SUBJECTIVITY"];
const findingStatusLabels = { OPEN: "Open", NOTED: "Noted", LOAD_IN_PRICING: "Load in pricing", ASK_BROKER: "Ask broker", SUBJECTIVITY: "Subjectivity" };
const sortableColumns = ["Severity", "Finding", "Segment", "Comparison", "Delta", "Status"] as const;
type FindingSort = { column: typeof sortableColumns[number]; direction: "ascending" | "descending" };
const findingCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function outpacesExposure(finding: ReconstructionFinding) {
  return /loss growth outpaces tiv growth/i.test(`${finding.title} ${finding.detail ?? ""}`);
}

function segment(finding: ReconstructionFinding) {
  return finding.accountName || [finding.region ?? finding.regionCode, finding.lineOfBusiness].filter(Boolean).join(" · ") ||
    (finding.rule === "R4" ? finding.level : "") ||
    finding.dimension?.replaceAll(" / ", " · ") || finding.level;
}

function findingHeading(finding: ReconstructionFinding) {
  return `${finding.rule} · ${finding.title}${finding.rule === "R4" ? ` · ${finding.metric ?? finding.dimension ?? "Metric unavailable"}` : ""}`;
}

function findingSortValue(finding: ReconstructionFinding, column: FindingSort["column"]) {
  switch (column) {
    case "Severity": return -severityOrder[finding.severity];
    case "Finding": return findingHeading(finding);
    case "Segment": return segment(finding);
    case "Comparison": return finding.current ?? (finding.rule === "R1" ? finding.brokerStated : undefined);
    case "Delta": return finding.deltaPct;
    case "Status": return findingStatusLabels[finding.status];
  }
}

function compareFindings(left: ReconstructionFinding, right: ReconstructionFinding, sort: FindingSort) {
  const leftValue = findingSortValue(left, sort.column);
  const rightValue = findingSortValue(right, sort.column);
  if (leftValue == null) return rightValue == null ? 0 : 1;
  if (rightValue == null) return -1;
  const comparison = typeof leftValue === "number" && typeof rightValue === "number"
    ? leftValue - rightValue : findingCollator.compare(String(leftValue), String(rightValue));
  return sort.direction === "ascending" ? comparison : -comparison;
}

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
              <ValueSource path={`/findings/${findings.indexOf(row)}/baseline`} label={`${row.title} baseline`}>{formatCurrency(Number(row.baseline), currency)}</ValueSource>
            </span>
            <span
              className={`regional-bar current ${row.escalate ? "over-threshold" : ""}`}
              style={{ width: `${(Number(row.current) / maximum) * 100}%` }}
            >
              <ValueSource path={`/findings/${findings.indexOf(row)}/current`} label={`${row.title} current`}>{formatCurrency(Number(row.current), currency)}</ValueSource>
            </span>
          </div>
          <em className={row.escalate ? "threshold-marker" : ""}>
            <ValueSource path={`/findings/${findings.indexOf(row)}/deltaPct`} label={`${row.title} change`}>{formatDelta(row.deltaPct)}</ValueSource>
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
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "decided">("all");
  const [sort, setSort] = useState<FindingSort>();
  const [bulkStatus, setBulkStatus] = useState<EscalationResolutionAction>("NOTED");
  const [comment, setComment] = useState("");
  const [inline, setInline] = useState<{ findingId: string; status: EscalationResolutionAction; reason: string }>();
  const [heldBack, setHeldBack] = useState<Record<string, string>>({});
  const [toast, setToast] = useState("");
  const [baseline, setBaseline] = useState<ExposureBasisInput["baseline"]>("BOUND_RECORDS");
  const [modelA, setModelA] = useState("");
  const [modelB, setModelB] = useState("");
  const [loadings, setLoadings] = useState<Record<string, string>>({});
  const [basisReason, setBasisReason] = useState("");
  const basisInitialized = useRef("");
  const decisionInFlight = useRef(false);
  const footerRef = useRef<HTMLElement>(null);
  const [footerHeight, setFooterHeight] = useState(72);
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
    const basisKey = `${treaty.id}:${result?.exposureBasis?.confirmedAt ?? "draft"}`;
    if (!result || basisInitialized.current === basisKey) return;
    const weights = result.exposureBasis?.modelWeights ?? result.reviewConfig?.modelWeights;
    if (!weights) return;
    basisInitialized.current = basisKey;
    setModelA(String(weights.modelA));
    setModelB(String(weights.modelB));
    setBaseline(result.exposureBasis?.baseline ?? "BOUND_RECORDS");
    setBasisReason(result.exposureBasis?.reason ?? "");
    setLoadings(Object.fromEntries((result.exposureBasis?.loadings ?? []).map(item => [item.findingId, item.percentage === null ? "" : String(item.percentage)])));
  }, [result, treaty.id]);

  useEffect(() => {
    const footer = footerRef.current;
    if (!footer) return;
    const measure = () => {
      const height = Math.ceil(footer.getBoundingClientRect().height);
      if (height) setFooterHeight(height);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(footer);
    return () => observer.disconnect();
  }, [result?.resultId]);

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
        .filter(finding => statusFilter === "all" || (statusFilter === "open" ? finding.status === "OPEN" : finding.status !== "OPEN"))
        .sort(
          (left, right) =>
            (sort ? compareFindings(left, right, sort) : 0) ||
            Number(outpacesExposure(right)) - Number(outpacesExposure(left)) ||
            Number(Boolean(heldBack[right.findingId])) - Number(Boolean(heldBack[left.findingId])) ||
            Number(right.status === "OPEN") - Number(left.status === "OPEN") ||
            severityOrder[left.severity] - severityOrder[right.severity] ||
            Math.abs(right.deltaPct ?? 0) - Math.abs(left.deltaPct ?? 0),
        ),
    [filter, statusFilter, result, heldBack, sort],
  );
  const brokerComparisons = result?.findings.filter((finding) => finding.rule === "R1") ?? [];
  const openEscalations =
    result?.findings.filter(
      (finding) =>
        finding.severity !== "info" && finding.status === "OPEN",
    ) ?? [];
  const checkedFindings = (result?.findings ?? []).filter((finding) =>
    checkedFindingIds.has(finding.findingId),
  );
  const checkedVisibleCount = findings.filter(finding => checkedFindingIds.has(finding.findingId)).length;
  const allVisibleChecked = findings.length > 0 && checkedVisibleCount === findings.length;
  const hiddenCheckedCount = checkedFindings.filter(
    finding => !findings.some(visible => visible.findingId === finding.findingId),
  ).length;
  const currency = result?.summary.currency ?? treaty.currency;
  const readyForPricing = Boolean(result?.exposureBasis) && result?.status === "READY_FOR_PRICING";
  const loadingFindings = result?.findings.filter(finding => finding.status === "LOAD_IN_PRICING") ?? [];
  const weightsValid = modelA.trim() !== "" && modelB.trim() !== "" &&
    [Number(modelA), Number(modelB)].every(value => Number.isFinite(value) && value >= 0 && value <= 100) &&
    Math.abs(Number(modelA) + Number(modelB) - 100) < 0.000001;
  const loadingValuesValid = loadingFindings.every(finding => !loadings[finding.findingId]?.trim() ||
    (Number.isFinite(Number(loadings[finding.findingId])) && Number(loadings[finding.findingId]) >= 0 && Number(loadings[finding.findingId]) <= 100));
  const canConfirm = result && !result.status.startsWith("BLOCKED") && !readyForPricing && !openEscalations.length &&
    weightsValid && loadingValuesValid && basisReason.trim().length >= 10;
  const validReason = (selection: ReconstructionFinding[], action: EscalationResolutionAction, reason: string) =>
    reason.trim().length >= 10 || (action === "NOTED" && selection.every(finding => finding.severity === "info"));

  const toggleFinding = (findingId: string) => {
    setCheckedFindingIds((current) => {
      const next = new Set(current);
      if (next.has(findingId)) next.delete(findingId);
      else next.add(findingId);
      return next;
    });
  };

  const acceptResult = (updated: ExposureReconstructionResult) => {
    setResult(updated);
    resultUpdatedRef.current?.(updated);
  };

  const resolve = async (individual = false) => {
    const selection = individual ? result?.findings.filter(finding => finding.findingId === inline?.findingId) ?? [] : checkedFindings;
    const action = individual ? inline?.status : bulkStatus;
    const reason = individual ? inline?.reason ?? "" : comment;
    if (!result || !action || !selection.length || !validReason(selection, action, reason) || decisionInFlight.current) return;
    decisionInFlight.current = true;
    setSubmitting(true);
    setError("");
    setToast("");
    try {
      if (individual) {
        acceptResult(await reconstructionService.resolveFinding(result.resultId, selection[0].findingId, action, reason.trim()));
        setHeldBack(current => Object.fromEntries(Object.entries(current).filter(([id]) => id !== selection[0].findingId)));
        setInline(undefined);
      } else {
        const review = await reconstructionService.reviewFindings(result.resultId, selection.map(finding => finding.findingId), action, reason.trim());
        acceptResult(review.result);
        setHeldBack(Object.fromEntries(review.heldBack.map(item => [item.findingId, item.reason])));
        setToast(review.heldBack.length ? `${review.heldBack.length} findings need an individual decision` : "Finding decisions saved.");
        setCheckedFindingIds(new Set());
        setComment("");
      }
    } catch (resolutionError) {
      setError(resolutionError instanceof Error ? resolutionError.message : "The findings could not be updated.");
    } finally {
      decisionInFlight.current = false;
      setSubmitting(false);
    }
  };

  const confirmBasis = async () => {
    if (!result || !canConfirm || decisionInFlight.current) return;
    decisionInFlight.current = true;
    setSubmitting(true); setError("");
    try {
      const updated = await reconstructionService.confirmBasis(result.resultId, {
        baseline, modelWeights: { modelA: Number(modelA), modelB: Number(modelB) },
        loadings: loadingFindings.map(finding => ({
          findingId: finding.findingId,
          percentage: loadings[finding.findingId]?.trim() ? Number(loadings[finding.findingId]) : null,
        })),
        reason: basisReason.trim(),
      });
      acceptResult(updated);
      onReadyForPricing?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The exposure basis could not be confirmed.");
    } finally { decisionInFlight.current = false; setSubmitting(false); }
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
    <ProvenanceScope referenceId={treaty.id} artifactId={result?.resultId}>
    <div className="reconstruction-page" style={{ paddingBottom: footerHeight + 16 }}>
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
            <div><Gauge /><span>Current TIV</span><strong><ValueSource path="/summary/currentTiv" label="Current TIV">{formatCurrency(result.summary.currentTiv, currency)}</ValueSource></strong></div>
            <div><ArrowRight /><span>Prior bound TIV</span><strong><ValueSource path="/summary/priorBoundTiv" label="Prior bound TIV">{formatCurrency(result.summary.priorBoundTiv, currency)}</ValueSource></strong></div>
            <div className={Math.abs(result.summary.deltaPct) > 0.1 ? "material-stat" : ""}>
              <AlertTriangle />
              <span>Programme delta</span>
              <strong><ValueSource path="/summary/deltaPct" label="Programme delta">{formatDelta(result.summary.deltaPct)}</ValueSource></strong>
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
                    Decide the {openEscalations.length} open warning or critical findings,
                    then confirm the exposure basis before continuing to Technical Pricing.
                    Finding statuses are human decisions, not agent approvals.
                  </p>
                </div>
              </div>
            </section>
          )}

          <section className="panel reconstruction-findings findings-surface">
            <div className="panel-heading">
              <div><span className="eyebrow">{result.summary.findingCount} checks</span><h2>Findings & escalations</h2></div>
              <div className="finding-filters">
                {(["all", "critical", "warning", "info"] as const).map((value) => (
                  <button className={filter === value ? "active" : ""} onClick={() => setFilter(value)} key={value}>
                    {value}
                  </button>
                ))}
                <select aria-label="Filter findings by status" value={statusFilter} onChange={event => setStatusFilter(event.target.value as typeof statusFilter)}>
                  <option value="all">All statuses</option><option value="open">Open</option><option value="decided">Decided</option>
                </select>
              </div>
            </div>
            {!readyForPricing && (
              <div className="finding-selection-actions" aria-label="Review selected findings">
                <label className="finding-select">
                  <input
                    type="checkbox"
                    aria-label="Select all findings"
                    title="Select all findings matching the current filters"
                    checked={allVisibleChecked}
                    ref={(input) => {
                      if (input) input.indeterminate = checkedVisibleCount > 0 && !allVisibleChecked;
                    }}
                    onChange={() => setCheckedFindingIds(current => {
                      const next = new Set(current);
                      for (const finding of findings) {
                        if (allVisibleChecked) next.delete(finding.findingId);
                        else next.add(finding.findingId);
                      }
                      return next;
                    })}
                    disabled={submitting || findings.length === 0}
                  />
                  Select all
                </label>
                <span aria-live="polite">
                  {checkedFindings.length} selected
                  {hiddenCheckedCount > 0 && ` · ${hiddenCheckedCount} hidden by filters`}
                </span>
                <select aria-label="Bulk finding status" value={bulkStatus} disabled={submitting}
                  onChange={event => setBulkStatus(event.target.value as EscalationResolutionAction)}>
                  {findingStatuses.map(status => <option value={status} key={status}>{findingStatusLabels[status]}</option>)}
                </select>
                <input aria-label="Bulk decision reason" placeholder="Reason (at least 10 characters)" value={comment}
                  onChange={event => setComment(event.target.value)} disabled={submitting} />
                <button
                  type="button"
                  className="button primary compact"
                  disabled={checkedFindings.length === 0 || submitting || !validReason(checkedFindings, bulkStatus, comment)}
                  onClick={() => void resolve()}
                >
                  Apply to selected
                </button>
              </div>
            )}
            {toast && <p className="finding-toast" role="status">{toast}</p>}
            <div className="findings-table" role="table" aria-label="Findings and escalations">
              <div className="finding-row finding-head" role="row">
                {(["Select", ...sortableColumns, "Audit"] as const).map(label =>
                  label === "Select" || label === "Audit" ? <span role="columnheader" key={label}>{label}</span> :
                    <span role="columnheader" aria-sort={sort?.column === label ? sort.direction : undefined} key={label}>
                      <button type="button" className="finding-sort-button"
                        title={label === "Comparison" ? "Sort by current comparison value" : `Sort by ${label.toLowerCase()}`}
                        onClick={() => setSort(current => ({
                          column: label,
                          direction: current?.column === label && current.direction === "ascending" ? "descending" : "ascending",
                        }))}>
                        {label}
                        {sort?.column !== label ? <ArrowUpDown aria-hidden="true" /> :
                          sort.direction === "ascending" ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
                      </button>
                    </span>,
                )}
              </div>
              {findings.map((finding) => {
                const path = `/findings/${result.findings.indexOf(finding)}`;
                const before = finding.baseline ?? (finding.rule === "R1" ? finding.bound : undefined);
                const after = finding.current ?? (finding.rule === "R1" ? finding.brokerStated : undefined);
                const inlineActive = inline?.findingId === finding.findingId;
                return (
                <div className={`finding-row readable-finding-row severity-${finding.severity}${heldBack[finding.findingId] && finding.status === "OPEN" ? " finding-held" : ""}`}
                  role="row" data-finding-id={finding.findingId} key={finding.findingId}>
                  <span className="finding-select">
                      <input
                        type="checkbox"
                        aria-label={`Select ${finding.rule} · ${finding.title} · ${finding.dimension ?? finding.level}`}
                        checked={checkedFindingIds.has(finding.findingId)}
                        onChange={() => toggleFinding(finding.findingId)}
                        disabled={submitting || readyForPricing}
                      />
                  </span>
                  <span><span className={`finding-severity severity-badge-${finding.severity}`}>{finding.severity}</span></span>
                  <span className="finding-description"><strong>{findingHeading(finding)}</strong>
                    <small>{finding.detail}</small>
                    {heldBack[finding.findingId] && finding.status === "OPEN" && <small className="finding-held-hint" title={heldBack[finding.findingId]}>{heldBack[finding.findingId]}</small>}
                  </span>
                  <span className="finding-segment">{segment(finding)}</span>
                  <span className="finding-comparison">
                    {before === null || before === undefined ? <span title="The source finding and reference records do not supply a before value.">n/a</span> :
                      <ValueSource path={`${path}/${finding.baseline != null ? "baseline" : "bound"}`} label={`${finding.title} baseline`}>{findingValue(before, finding.currency)}</ValueSource>}
                    <span aria-label="to"> → </span>
                    {after === null || after === undefined ? <span title="The source finding and reference records do not supply an after value.">n/a</span> :
                      <ValueSource path={`${path}/${finding.current != null ? "current" : "brokerStated"}`} label={`${finding.title} current`}>{findingValue(after, finding.currency)}</ValueSource>}
                  </span>
                  <span className="finding-delta">{finding.deltaPct === null || finding.deltaPct === undefined
                    ? <span title="A numerical percentage change is not supplied for this finding.">n/a</span> :
                      <ValueSource path={`${path}/deltaPct`} label={`${finding.title} change`}>{formatDelta(finding.deltaPct)}</ValueSource>}</span>
                  <span>
                    <select className={`finding-status status-${finding.status.toLowerCase()}`}
                      aria-label={`Status for ${finding.findingId}`} value={inlineActive ? inline.status : finding.status}
                      disabled={submitting || readyForPricing}
                      onChange={event => setInline({ findingId: finding.findingId, status: event.target.value as EscalationResolutionAction, reason: "" })}>
                      {findingStatuses.map(status => <option key={status} value={status}>{findingStatusLabels[status]}</option>)}
                    </select>
                  </span>
                  <span>
                    <button className="source-button" aria-label={`Audit for ${finding.findingId}`} title="Open audit trail" onClick={onOpenTimeline}><History size={16} /></button>
                  </span>
                  {inlineActive && <div className="finding-inline-reason">
                    <label>Decision reason<input value={inline.reason} aria-label={`Reason for ${finding.findingId}`} placeholder="At least 10 characters; optional for Noted on Info"
                      disabled={submitting} onChange={event => setInline({ ...inline, reason: event.target.value })}
                      onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void resolve(true); } }} /></label>
                    <button className="button secondary" disabled={submitting} onClick={() => setInline(undefined)}>Cancel</button>
                    <button className="button primary" disabled={submitting || !validReason([finding], inline.status, inline.reason)} onClick={() => void resolve(true)}>Save</button>
                  </div>}
                </div>
              );})}
              {!findings.length && <p className="empty-copy">No findings match these filters.</p>}
            </div>
          </section>

          <section className="panel exposure-basis-panel" aria-labelledby="exposure-basis-title">
            <div className="panel-heading"><div><span className="eyebrow">Human pricing decision</span><h2 id="exposure-basis-title">Confirm exposure basis for pricing</h2></div></div>
            <div className="exposure-basis-fields">
              <label>Baseline<select aria-label="Exposure baseline" value={baseline} disabled={submitting || readyForPricing}
                onChange={event => setBaseline(event.target.value as ExposureBasisInput["baseline"])}>
                <option value="BOUND_RECORDS">Alpenkreuz bound records</option>
                <option value="BROKER_STATED_EXPIRING" disabled={result.summary.brokerStatedPriorTiv == null}>Broker-stated expiring</option>
              </select></label>
              <fieldset disabled={submitting || readyForPricing}>
                <legend>Model view (weights sum to 100%)</legend>
                <label>Model A (%)<input type="number" min={0} max={100} step="any" value={modelA} onChange={event => setModelA(event.target.value)} /></label>
                <label>Model B (%)<input type="number" min={0} max={100} step="any" value={modelB} onChange={event => setModelB(event.target.value)} /></label>
                {!weightsValid && <small>Enter weights between 0 and 100 summing to 100.</small>}
              </fieldset>
              {loadingFindings.length > 0 && <fieldset className="exposure-finding-loadings" disabled={submitting || readyForPricing}>
                <legend>Finding loadings (%) · optional; added to the exposure loss-cost uplift</legend>
                {loadingFindings.map(finding => <label key={finding.findingId}>{finding.rule} · {segment(finding)} · {finding.title}
                  <input aria-label={`Loading for ${finding.findingId}`} type="number" min={0} max={100} step="any"
                    value={loadings[finding.findingId] ?? ""} placeholder="Optional"
                    onChange={event => setLoadings(current => ({ ...current, [finding.findingId]: event.target.value }))} />
                </label>)}
              </fieldset>}
              <label className="exposure-basis-reason">Reason (required)<textarea value={basisReason} disabled={submitting || readyForPricing}
                placeholder={`Record ${user.name}'s rationale (at least 10 characters)`} onChange={event => setBasisReason(event.target.value)} /></label>
              <div className="exposure-basis-actions">
                <span title={openEscalations.length ? `${openEscalations.length} warning or critical findings are still open.` : undefined}>
                  <button className="button primary" disabled={!canConfirm || loading || submitting || !onReadyForPricing}
                    onClick={() => void confirmBasis()}>Confirm and continue to Technical Pricing <ArrowRight size={15} /></button>
                </span>
                <small>{readyForPricing ? "The confirmed basis and finding decisions are saved in the audit trail."
                  : openEscalations.length ? `${openEscalations.length} open warning or critical findings must be decided first.`
                    : result.reviewConfig?.pricingUsesConfirmedBasis === false
                      ? "Fixture preview: pricing results are fixed; weights and loadings are recorded for audit."
                      : "Model weights and any entered finding loadings will be used by Technical Pricing."}</small>
                {readyForPricing && onReadyForPricing && <button className="button secondary" onClick={onReadyForPricing}>Open Technical Pricing <ArrowRight size={15} /></button>}
              </div>
            </div>
          </section>

          <div className="two-columns reconstruction-columns">
            <section className="panel">
              <div className="panel-heading"><div><span className="eyebrow">R1</span><h2>Broker-stated vs. bound baseline</h2></div></div>
              <div className="comparison-list">
                {brokerComparisons.map((finding) => (
                  <div key={finding.findingId}>
                    <strong>{finding.dimension ?? finding.level}</strong>
                    <span>Broker <ValueSource path={`/findings/${result.findings.indexOf(finding)}/brokerStated`}>{findingValue(finding.brokerStated, currency)}</ValueSource></span>
                    <span>Bound <ValueSource path={`/findings/${result.findings.indexOf(finding)}/bound`}>{findingValue(finding.bound, currency)}</ValueSource></span>
                    <em className={finding.escalate ? "threshold-marker" : ""}><ValueSource path={`/findings/${result.findings.indexOf(finding)}/deltaPct`}>{formatDelta(finding.deltaPct)}</ValueSource></em>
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
          <footer ref={footerRef} className="submission-footer reconstruction-footer" aria-label="Reconstruction next step">
            <div>
              <strong>{readyForPricing ? "Step 2 complete" : "Step 2 review"}</strong>
              <span>
                {readyForPricing
                  ? "Exposure basis confirmed for Technical Pricing."
                  : openEscalations.length > 0
                    ? `${openEscalations.length} open ${openEscalations.length === 1 ? "finding needs" : "findings need"} review before Step 3.`
                    : result.blockedReason ?? "Confirm the exposure basis to continue."}
              </span>
            </div>
          </footer>
        </>
      )}

    </div>
    </ProvenanceScope>
  );
}
