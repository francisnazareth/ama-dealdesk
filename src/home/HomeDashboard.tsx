import { useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, Boxes, FileCheck2, FileText, RefreshCw, ShieldCheck, Upload, UserCheck } from "lucide-react";
import type { DemoUser } from "../domain";
import { OwnerPicker } from "./OwnerPicker";
import { MarketNewsPanel } from "./MarketNewsPanel";
import { useNow } from "../useNow";
import type { Clock } from "../../server/clock.mjs";
import "./home.css";
import {
  actionPath, dashboardStats, filterDashboard, localDate, nextAction, sortDashboard, statusLabels,
  type DashboardExceptions, type DashboardFilter, type DashboardSort, type DashboardStatus, type DashboardSubmission,
} from "./dashboard";

const queueColumns: Array<{ label: string; sort?: DashboardSort["column"] }> = [
  { label: "Treaty" }, { label: "Risk" }, { label: "Gross premium", sort: "grossPremium" },
  { label: "Confidence", sort: "confidence" }, { label: "Next action" },
  { label: "Owner", sort: "ownerName" }, { label: "Status" },
  { label: "Updated", sort: "updatedAt" }, { label: "Actions" },
];

export function WorkflowAssurances() {
  return (
    <div className="workflow-assurances">
      <div><span><FileText /></span><p><strong>Ingest & normalise</strong><small>Multiple formats, one view</small></p></div>
      <div><span><Boxes /></span><p><strong>AI agents analyse</strong><small>Exposure, risk, pricing, terms</small></p></div>
      <div><span><UserCheck /></span><p><strong>Your expert review</strong><small>Exceptions routed to you</small></p></div>
      <div><span><ShieldCheck /></span><p><strong>Full audit trail</strong><small>Regulator-ready by design</small></p></div>
    </div>
  );
}

function updatedLabel(value: string) {
  const date = localDate(value);
  return date ? new Intl.DateTimeFormat("en-GB", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(date) : "—";
}

export function HomeDashboard({
  user, submissions, exceptions, query, loading, error, onRetry, onOpen, onNewSubmission, renderActions, onAssign, getNow,
}: {
  user: DemoUser;
  submissions: DashboardSubmission[];
  exceptions: DashboardExceptions;
  query: string;
  loading: boolean;
  error?: string;
  onRetry: () => void;
  onOpen: (row: DashboardSubmission) => void;
  onNewSubmission: () => void;
  renderActions: (row: DashboardSubmission) => ReactNode;
  onAssign: (row: DashboardSubmission, userId: string | null) => Promise<void>;
  getNow?: Clock;
}) {
  const now = useNow(getNow);
  const [filter, setFilter] = useState<DashboardFilter>("all");
  const [status, setStatus] = useState<DashboardStatus | "all">("all");
  const [viewAll, setViewAll] = useState(false);
  const [sort, setSort] = useState<DashboardSort>({ column: "updatedAt", direction: "descending" });
  const heading = useRef<HTMLHeadingElement>(null);
  const stats = dashboardStats(submissions, user, now);
  const rows = sortDashboard(filterDashboard(submissions, filter, user, now).filter(row =>
    (status === "all" || row.status === status) &&
    `${row.id} ${row.treatyName} ${row.cedentShortName} ${row.broker}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  ), sort);
  const shown = viewAll ? rows : rows.slice(0, 10);
  const available = !loading && !error;
  const open = (event: MouseEvent<HTMLAnchorElement>, row: DashboardSubmission) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen(row);
  };
  const selectCard = (nextFilter: DashboardFilter) => {
    setFilter(nextFilter);
    setStatus("all");
    setViewAll(true);
    heading.current?.focus();
  };
  const cards: Array<{ filter: DashboardFilter; label: string; value: ReactNode; detail: string; aria: string }> = [
    { filter: "review", label: "Awaiting your review", value: stats.review,
      detail: `${stats.dueThisWeek} due this week`, aria: `Awaiting your review: ${stats.review}, ${stats.dueThisWeek} due this week` },
    { filter: "exceptions", label: "Exceptions open", value: exceptions.total,
      detail: `${exceptions.pricing} pricing · ${exceptions.exposure} exposure${exceptions.terms ? ` · ${exceptions.terms} terms` : ""}`,
      aria: `Exceptions open: ${exceptions.total}, ${exceptions.pricing} pricing, ${exceptions.exposure} exposure${exceptions.terms ? `, ${exceptions.terms} terms` : ""}` },
    { filter: "renewals", label: "1/1 renewals due", value: stats.renewals,
      detail: `${stats.daysToInception} days to inception`, aria: `1/1 renewals due: ${stats.renewals}, ${stats.daysToInception} days to inception` },
    { filter: "governance", label: "Model governance",
      value: <span className={`pill home-governance home-governance-${stats.governanceStatus.toLowerCase()}`}>{stats.governanceStatus}</span>,
      detail: stats.releasesOnHold ? `${stats.releasesOnHold} releases on hold` : "All releases cleared",
      aria: `Model governance: ${stats.governanceStatus}, ${stats.releasesOnHold} releases on hold` },
  ];
  return (
    <div className="home-page work-dashboard">
      <header className="home-heading">
        <div className="home-greeting">
          {user.photoUrl && <img className="home-profile-photo" src={user.photoUrl} alt={user.name} width={56} height={56} />}
          <div className="home-greeting-copy">
            <h1>Welcome {user.name.split(" ")[0]}</h1>
            <p>{new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now)}</p>
          </div>
        </div>
      </header>
      <section className="home-stats" aria-label="Portfolio overview" aria-busy={loading}>
        {cards.map(card => (
          <button key={card.filter} className={`panel home-stat home-stat-${card.filter}`}
            onClick={() => selectCard(card.filter)} disabled={!available}
            aria-label={available ? card.aria : `${card.label}: ${loading ? "loading" : "unavailable"}`}
            aria-pressed={filter === card.filter}>
            <span className="home-stat-label">{card.filter === "exceptions" && <i aria-hidden="true" />} {card.label}</span>
            {loading ? <><span className="home-skeleton stat-value-skeleton" /><span className="home-skeleton stat-detail-skeleton" /></> : <>
              <span className="home-stat-value">{available ? card.value : "—"}</span>
              <span className="home-stat-detail">{available ? card.detail : "Dashboard unavailable"}</span>
              {card.filter === "renewals" && available && <span className="home-season-progress" role="progressbar"
                aria-label="Renewal season elapsed" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(stats.seasonProgress * 100)}>
                <span style={{ width: `${stats.seasonProgress * 100}%` }} />
              </span>}
            </>}
          </button>
        ))}
      </section>
      <section className="panel home-queue" aria-labelledby="home-queue-title" aria-busy={loading}>
        <header className="home-queue-header">
          <span className="queue-heading-icon"><FileCheck2 aria-hidden="true" /></span>
          <h2 id="home-queue-title" ref={heading} tabIndex={-1}>Submission queue</h2>
          <div className="home-queue-controls">
            {filter !== "all" && <button className="inline-link" onClick={() => setFilter("all")}>Clear card filter</button>}
            <button type="button" className="button secondary" onClick={onNewSubmission}>
              <Upload size={14} aria-hidden="true" /> Upload submission
            </button>
            <button type="button" className="button secondary" onClick={onRetry} disabled={loading}
              aria-label="Refresh submission queue">
              <RefreshCw size={14} aria-hidden="true" /> {loading ? "Refreshing..." : "Refresh"}
            </button>
            <select aria-label="Filter by status" value={status} onChange={event => {
              setStatus(event.target.value as DashboardStatus | "all"); setViewAll(false);
            }}>
              <option value="all">All statuses</option>
              {(Object.entries(statusLabels) as Array<[DashboardStatus, string]>).map(([value, label]) =>
                <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </header>
        {error && <div className="submission-api-error" role="alert"><span>{error}</span>
          <button className="button secondary compact" onClick={onRetry}>Retry</button></div>}
        {loading ? <div className="home-loading-rows" aria-label="Loading submissions">
          {Array.from({ length: 6 }, (_, index) => <div className="home-skeleton" key={index} />)}
        </div> : !error && submissions.length === 0 ? <div className="home-empty">
          <h3>No submissions yet</h3>
          <button className="button primary" onClick={onNewSubmission}><Upload size={16} /> New submission</button>
          <WorkflowAssurances />
        </div> : !error && <>
          <div className="table-scroll">
            <table className="data-table home-table">
              <thead><tr>{queueColumns.map(({ label, sort: column }) =>
                <th scope="col" key={label} aria-sort={column === sort.column ? sort.direction : undefined}>
                  {column ? <button type="button" className="home-sort-button" onClick={() => setSort(current => ({
                    column, direction: current.column === column && current.direction === "ascending" ? "descending" : "ascending",
                  }))}>
                    {label}{column !== sort.column ? <ArrowUpDown aria-hidden="true" />
                      : sort.direction === "ascending" ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
                  </button> : label === "Actions" ? <span className="sr-only">Actions</span> : label}
                </th>)}</tr></thead>
              <tbody>{shown.map(row => (
                <tr key={row.id} data-submission-id={row.id}>
                  <td data-label="Treaty"><a className="treaty-link" href={actionPath(row)} onClick={event => open(event, row)} title={row.treatyName}>
                    <strong>{row.treatyName}</strong></a><span className="home-cedent">{row.cedentShortName}</span>
                    <span className="home-source-badge">{row.source === "email" ? `Email · ${row.sender?.displayName ?? "Unknown sender"}, ${row.sender?.company ?? "Unknown broker"}` : "Upload"}</span>
                    {row.receivedAt && <time className="home-received" dateTime={row.receivedAt}>Received {updatedLabel(row.receivedAt)}</time>}</td>
                  <td data-label="Risk"><strong>{row.classOfBusiness}</strong></td>
                  <td data-label="Gross premium">{row.grossPremium === null || !row.currency ? "—" : `${row.currency} ${(row.grossPremium / 1e6).toFixed(1)}m`}</td>
                  <td data-label="Confidence">{row.confidence === null ? "—" : <span className={`pill home-confidence ${row.confidence >= 0.9 ? "high" : "low"}`}>{row.confidence.toFixed(2)}</span>}</td>
                  <td data-label="Next action"><a className="home-next-action" href={actionPath(row)} onClick={event => open(event, row)}>{nextAction(row).label}</a></td>
                  <td data-label="Owner"><OwnerPicker row={row} user={user} onAssign={onAssign} /></td>
                  <td data-label="Status"><span className={`pill home-status home-status-${row.status.toLowerCase()}`}>{statusLabels[row.status]}</span></td>
                  <td data-label="Updated"><time dateTime={row.updatedAt}>{updatedLabel(row.updatedAt)}</time></td>
                  <td className="home-actions-cell">{renderActions(row)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {rows.length === 0 && <div className="home-filter-empty">No submissions match these filters.</div>}
          <footer className="table-footer"><span>{shown.length} of {rows.length} submissions</span>
            {!viewAll && rows.length > 10 && <button className="inline-link" onClick={() => setViewAll(true)}>View all {rows.length} submissions <ArrowRight size={14} /></button>}
          </footer>
        </>}
      </section>
      <MarketNewsPanel />
    </div>
  );
}
