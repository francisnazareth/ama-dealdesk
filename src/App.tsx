import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Bot,
  Boxes,
  BriefcaseBusiness,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  ClipboardCheck,
  Clock3,
  Download,
  FileCheck2,
  FileSearch,
  FileText,
  Filter,
  Fingerprint,
  HelpCircle,
  History,
  LayoutDashboard,
  LockKeyhole,
  LogIn,
  LogOut,
  Mail,
  Menu,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Upload,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  authenticateDemoUser,
  canRecordBindDecision,
  DEMO_PASSWORD,
  demoUsers,
  restoreDemoSession,
  serializeDemoSession,
  SESSION_STORAGE_KEY,
} from "./auth";
import {
  auditEvents,
  exceptions,
  treaties,
} from "./data";
import type {
  AuditEvent,
  DemoUser,
  ExceptionCase,
  ExtractedField,
  Severity,
  TreatySubmission,
} from "./domain";
import { LanguageSwitcher, useI18n } from "./i18n";
import { recordBindDecision } from "./orchestration";
import { ExposureReconstructionView } from "./reconstruction/ExposureReconstructionView";
import { reconstructionService } from "./reconstruction/reconstructionService";
import type { ExposureReconstructionResult } from "./reconstruction/types";
import { TechnicalPricingView } from "./pricing/TechnicalPricingView";
import { TermsDraftingView } from "./terms/TermsDraftingView";
import { ContractFinalizationView } from "./terms/ContractFinalizationView";
import { GovernanceBadge } from "./governance/GovernanceBadge";
import { ModelRiskView } from "./governance/ModelRiskView";
import { NewSubmissionPage } from "./submission/NewSubmissionPage";
import { UnsavedChangesDialog } from "./submission/UnsavedChangesDialog";
import { submissionService } from "./submission/submissionService";
import {
  DOCUMENT_LABELS,
  REQUIRED_DOCUMENT_TYPES,
  type SubmissionDraftSummary,
  type SubmissionIssueNotification,
  type SubmissionResult,
} from "./submission/types";
import {
  UnderwritingWizard,
  type UnderwritingWizardStep,
} from "./workflow/UnderwritingWizard";

type View =
  | "queue"
  | "deal"
  | "reconciliation"
  | "pricing"
  | "terms"
  | "contract"
  | "inbox"
  | "audit"
  | "governance";

interface PendingNavigation {
  path: string;
  view: View;
  historyMode: "push" | "replace";
}

const nav: Array<{ id: View; label: string; icon: typeof LayoutDashboard; badge?: number }> = [
  { id: "queue", label: "Home", icon: LayoutDashboard },
  { id: "deal", label: "Treaty workspace", icon: BriefcaseBusiness },
  { id: "reconciliation", label: "Reconciliation", icon: Boxes },
  { id: "pricing", label: "Technical pricing", icon: CircleDollarSign },
  { id: "terms", label: "Terms & wording", icon: FileText },
  { id: "inbox", label: "Exceptions & approvals", icon: ClipboardCheck },
  { id: "audit", label: "Decision timeline", icon: History },
  { id: "governance", label: "Model governance", icon: ShieldCheck },
];

function formatMoney(amount: number, currency: TreatySubmission["currency"]) {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(amount);
}

function confidenceTone(confidence: number) {
  if (confidence >= 90) return "good";
  if (confidence >= 75) return "medium";
  return "bad";
}

function StatusPill({ children, tone = "neutral" }: { children: React.ReactNode; tone?: string }) {
  const { t } = useI18n();
  return <span className={`pill pill-${tone}`}>{typeof children === "string" ? t(children) : children}</span>;
}

function AtlasMark({ className = "" }: { className?: string }) {
  return <span className={`brand-mark ${className}`.trim()}><TrendingUp /></span>;
}

function SectionHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <header className="page-header">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{t(title)}</h1>
        <p>{t(description)}</p>
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

function Confidence({ value }: { value: number }) {
  const tone = confidenceTone(value);
  return (
    <div className="confidence">
      <div className="confidence-track"><span className={tone} style={{ width: `${value}%` }} /></div>
      <strong className={`text-${tone}`}>{value}%</strong>
    </div>
  );
}

function QueueView({
  onOpen,
  onOpenTimeline,
  onNewSubmission,
  onDeleteDraft,
  submissions,
  query,
  draftError,
}: {
  onOpen: (treaty: TreatySubmission) => void;
  onOpenTimeline: (treaty: TreatySubmission) => void;
  onNewSubmission: () => void;
  onDeleteDraft: (treaty: TreatySubmission) => Promise<void>;
  submissions: TreatySubmission[];
  query: string;
  draftError?: string;
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState("All statuses");
  const [queueOpen, setQueueOpen] = useState(true);
  const [actionsOpenId, setActionsOpenId] = useState<string>();
  const [actionsMenuPosition, setActionsMenuPosition] = useState({
    top: 0,
    left: 0,
  });
  const [deleteTarget, setDeleteTarget] = useState<TreatySubmission>();
  const [deletingDraft, setDeletingDraft] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const rows = submissions.filter(
    (treaty) =>
      (status === "All statuses" || treaty.status === status) &&
      `${treaty.id} ${treaty.insured} ${treaty.broker}`.toLowerCase().includes(query.toLowerCase()),
  );

  useEffect(() => {
    if (!actionsOpenId) return;
    const closeActions = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key === "Escape") {
        setActionsOpenId(undefined);
        return;
      }
      if (
        event instanceof MouseEvent &&
        event.target instanceof Element &&
        !event.target.closest(".queue-row-actions")
      ) {
        setActionsOpenId(undefined);
      }
    };
    document.addEventListener("mousedown", closeActions);
    window.addEventListener("keydown", closeActions);
    return () => {
      document.removeEventListener("mousedown", closeActions);
      window.removeEventListener("keydown", closeActions);
    };
  }, [actionsOpenId]);

  useEffect(() => {
    if (!deleteTarget) return;
    const closeDialog = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !deletingDraft) {
        setDeleteTarget(undefined);
        setDeleteError("");
      }
    };
    window.addEventListener("keydown", closeDialog);
    return () => window.removeEventListener("keydown", closeDialog);
  }, [deleteTarget, deletingDraft]);

  const deleteDraft = async () => {
    if (!deleteTarget) return;
    setDeletingDraft(true);
    setDeleteError("");
    try {
      await onDeleteDraft(deleteTarget);
      setDeleteTarget(undefined);
      setActionsOpenId(undefined);
    } catch (error) {
      setDeleteError(
        error instanceof Error ? error.message : "The draft could not be deleted.",
      );
    } finally {
      setDeletingDraft(false);
    }
  };

  return (
    <div className="home-page">
      <section className="home-hero">
        <div className="mountain mountain-back" aria-hidden="true" />
        <div className="mountain mountain-front" aria-hidden="true" />
        <div className="home-hero-copy">
          <h1>Atlas</h1>
          <p>{t("Upload a broker bundle. AI agents prepare a draft for your review.")}</p>
          <button className="home-cta" onClick={onNewSubmission}>
            <Upload size={21} />
            <strong>{t("New submission")}</strong>
            <ArrowRight size={18} />
          </button>
        </div>
        <div className="workflow-assurances">
          <div><span><FileText /></span><p><strong>{t("Ingest & normalise")}</strong><small>{t("Multiple formats, one view")}</small></p></div>
          <div><span><Boxes /></span><p><strong>{t("AI agents analyse")}</strong><small>{t("Exposure, risk, pricing, terms")}</small></p></div>
          <div><span><UserCheck /></span><p><strong>{t("Your expert review")}</strong><small>{t("Exceptions routed to you")}</small></p></div>
          <div><span><ShieldCheck /></span><p><strong>{t("Full audit trail")}</strong><small>{t("Regulator-ready by design")}</small></p></div>
        </div>
      </section>

      <section className="panel home-queue">
        <header className="home-queue-header">
          <div className="queue-heading-icon"><FileCheck2 /></div>
          <div><h2>{t("Submission queue")}</h2><p>{t("Review your submissions, exceptions and work in progress.")}</p></div>
          <button onClick={() => setQueueOpen((open) => !open)} aria-expanded={queueOpen}>
            {t(queueOpen ? "Hide queue" : "Show queue")} <ChevronDown className={queueOpen ? "expanded" : ""} />
          </button>
        </header>
        {queueOpen && (
          <>
            <div className="table-toolbar">
              <div className="toolbar-actions">
                <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label={t("Filter by status")}>
                  <option value="All statuses">{t("All statuses")}</option>
                  <option value="Draft">{t("Draft")}</option>
                  <option value="Pricing review">{t("Pricing review")}</option>
                  <option value="Exposure reconstruction">{t("Exposure reconstruction")}</option>
                  <option value="Awaiting review">{t("Awaiting review")}</option>
                  <option value="Ready for pricing">{t("Ready for pricing")}</option>
                  <option value="Intake exception">{t("Intake exception")}</option>
                  <option value="Authority review">{t("Authority review")}</option>
                  <option value="Ready for bind">{t("Ready for bind")}</option>
                </select>
                <button className="button secondary compact"><Filter size={15} /> {t("More filters")}</button>
              </div>
            </div>
            <div className="table-scroll">
             {draftError && <div className="submission-api-error" role="alert">{draftError}</div>}
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("Treaty")}</th>
                    <th>{t("Risk")}</th>
                    <th>{t("Gross premium")}</th>
                    <th>{t("Confidence")}</th>
                    <th>{t("Owner")}</th>
                    <th>{t("Status")}</th>
                    <th>{t("Updated")}</th>
                    <th><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((treaty) => (
                    <tr key={treaty.id} onClick={() => onOpen(treaty)}>
                      <td>
                        <button className="treaty-link" onClick={() => onOpen(treaty)}>
                          <strong>{treaty.insured}</strong>
                          <span>{treaty.id} · {treaty.broker}</span>
                        </button>
                      </td>
                      <td><strong>{treaty.peril}</strong><span>{treaty.status === "Draft" ? treaty.structure : `${treaty.territory} · ${treaty.structure}`}</span></td>
                      <td><strong>{treaty.status === "Draft" ? "—" : treaty.premiumDisplay ?? formatMoney(treaty.premium, treaty.currency)}</strong><span>{treaty.status === "Draft" ? "Not submitted" : "100% order"}</span></td>
                      <td>{treaty.status === "Draft" ? "—" : <Confidence value={treaty.confidence} />}</td>
                      <td><div className="owner"><span>{treaty.owner.split(" ").map((name) => name[0]).join("")}</span>{treaty.owner}</div></td>
                      <td>
                        <div className="queue-status-cell">
                          <StatusPill tone={
                           treaty.status === "Draft" ? "info" :
                           treaty.status === "Intake exception" ? "warning" :
                            treaty.status === "Authority review" ? "warning" :
                            treaty.status === "Ready for bind" ? "success" : "info"
                          }>
                            {treaty.exceptions > 0 && <AlertTriangle size={12} />}
                            {t(treaty.status)}
                          </StatusPill>
                          {treaty.orchestrationId && (
                            <button
                              type="button"
                              className="inline-link queue-timeline-link"
                              onClick={(event) => {
                                event.stopPropagation();
                                onOpenTimeline(treaty);
                              }}
                            >
                              View timeline
                            </button>
                          )}
                        </div>
                      </td>
                      <td>{treaty.updatedAt}</td>
                      <td onClick={(event) => event.stopPropagation()}>
                        <div className="queue-row-actions">
                          <button
                            type="button"
                            className="icon-button quiet"
                            aria-label={`More actions for ${treaty.insured}`}
                            aria-haspopup="menu"
                            aria-expanded={actionsOpenId === treaty.id}
                            onClick={(event) => {
                              const rect = event.currentTarget.getBoundingClientRect();
                              setActionsMenuPosition({
                                top: rect.bottom + 6,
                                left: Math.max(8, rect.right - 180),
                              });
                              setActionsOpenId((current) =>
                                current === treaty.id ? undefined : treaty.id,
                              );
                            }}
                          >
                            <MoreHorizontal size={18} />
                          </button>
                          {actionsOpenId === treaty.id && (
                            <div
                              className="queue-actions-menu"
                              role="menu"
                              style={actionsMenuPosition}
                            >
                              <button type="button" role="menuitem" onClick={() => onOpen(treaty)}>
                                Open submission
                              </button>
                              {treaty.status === "Draft" && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="danger"
                                  onClick={() => {
                                    setDeleteError("");
                                    setActionsOpenId(undefined);
                                    setDeleteTarget(treaty);
                                  }}
                                >
                                  <Trash2 />
                                  Delete draft
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length === 0 && <div className="empty-state"><FileSearch /><h3>{t("No submissions found")}</h3><p>{t("Try changing your search or status filter.")}</p></div>}
            </div>
            <footer className="table-footer"><span>{rows.length} / 24 {t("Submission queue").toLowerCase()}</span><div><button disabled>{t("Previous")}</button><span>{t("Page 1 of 6")}</span><button>{t("Next")}</button></div></footer>
          </>
        )}
      </section>
      {deleteTarget && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={() => {
            if (!deletingDraft) {
              setDeleteTarget(undefined);
              setDeleteError("");
            }
          }}
        >
          <section
            className="modal delete-draft-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-draft-title"
            aria-describedby="delete-draft-description"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              aria-label="Cancel deleting draft"
              disabled={deletingDraft}
              onClick={() => {
                setDeleteTarget(undefined);
                setDeleteError("");
              }}
            >
              <X />
            </button>
            <span className="modal-icon danger"><Trash2 aria-hidden="true" /></span>
            <h2 id="delete-draft-title">Delete this submission?</h2>
            <p id="delete-draft-description">
              <strong>{deleteTarget.insured}</strong>
              <span>{deleteTarget.id}</span>
            </p>
            <div className="delete-draft-warning">
              This removes the submission and its uploaded files from your queue.
              Historical audit records are retained for traceability. This action cannot be undone.
            </div>
            {deleteError && <div className="inline-error" role="alert">{deleteError}</div>}
            <div className="modal-actions">
              <button
                type="button"
                className="button secondary"
                disabled={deletingDraft}
                onClick={() => {
                  setDeleteTarget(undefined);
                  setDeleteError("");
                }}
                autoFocus
              >
                Cancel
              </button>
              <button
                type="button"
                className="button danger"
                disabled={deletingDraft}
                onClick={() => void deleteDraft()}
              >
                <Trash2 />
                {deletingDraft ? "Deleting..." : "Delete submission"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function DealHeader({ treaty }: { treaty: TreatySubmission }) {
  const { t } = useI18n();
  return (
    <div className="deal-header panel">
      <div className="deal-title">
        <span className="company-mark">{treaty.insured.split(" ").map((part) => part[0]).join("")}</span>
        <div>
          <div className="eyebrow">{treaty.id} · {treaty.renewalDate} renewal</div>
          <h1>{treaty.insured} <StatusPill tone="info">{treaty.status}</StatusPill></h1>
          <p>{treaty.peril} · {treaty.territory} · {t("Owner")}: {treaty.broker}</p>
        </div>
      </div>
      <div className="deal-stats">
        <div><span>{t("Layer")}</span><strong>{treaty.structure}</strong></div>
        <div><span>{t("Technical premium")}</span><strong>{formatMoney(treaty.premium, treaty.currency)}</strong></div>
        <div><span>{t("Aggregate confidence")}</span><strong className={`text-${confidenceTone(treaty.confidence)}`}>{treaty.confidence}%</strong></div>
      </div>
    </div>
  );
}

function ProvenanceField({ field, onInspect }: { field: ExtractedField; onInspect: (field: ExtractedField) => void }) {
  const { t } = useI18n();
  return (
    <button className={`field-row ${field.value === null ? "field-missing" : ""}`} onClick={() => onInspect(field)}>
      <span className="field-label">{t(field.label)}</span>
      <span className="field-value">{field.value ?? t("Missing — action required")}</span>
      <span className={`field-confidence text-${confidenceTone(field.confidence)}`}>
        {field.value === null ? <AlertTriangle size={14} /> : <Fingerprint size={14} />}
        {field.value === null ? t("No source") : `${field.confidence}%`}
      </span>
      <ChevronRight size={16} />
    </button>
  );
}

function WorkspaceView({ treaty }: { treaty: TreatySubmission }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState(treaty.fields[0]);
  return (
    <>
      <DealHeader treaty={treaty} />
      <div className="workspace-grid">
        <section className="panel document-panel">
          <div className="panel-heading">
            <div><span className="eyebrow">{t("Source document")}</span><h2>{selected.source.artifact}</h2></div>
            <div className="document-tools"><button className="icon-button"><Search size={16} /></button><button className="icon-button"><Download size={16} /></button></div>
          </div>
          <div className="document-tabs"><button className="active">Broker Slip v4.pdf</button><button>Exposure Schedule.xlsx</button><button>Cat Model.pdf</button></div>
          <div className="document-page">
            <div className="paper">
              <div className="paper-brand">HELVETIA RISK PARTNERS</div>
              <h3>PROPERTY CATASTROPHE EXCESS OF LOSS</h3>
              <div className="paper-rule" />
              <p><strong>Reinsured:</strong> Alpine Mutual Insurance AG, Zurich</p>
              <p><strong>Period:</strong> 1 January 2027 to 31 December 2027</p>
              <p><strong>Territorial scope:</strong> Switzerland, Germany and Austria</p>
              <h4>LIMIT AND RETENTION</h4>
              <p className={selected.label === "Limit" || selected.label === "Attachment" ? "source-highlight" : ""}>
                EUR 100,000,000 each and every loss occurrence in excess of EUR 50,000,000 each and every loss occurrence.
              </p>
              <h4>PREMIUM AND BROKERAGE</h4>
              <p className={selected.label === "Brokerage" ? "source-highlight" : ""}>
                The provisional premium is subject to adjustment. Brokerage: 10.0%.
              </p>
              <p className="paper-note">Synthetic document generated for demonstration purposes only.</p>
            </div>
            <div className="page-number">Page 3 of 12 · {selected.source.locator}</div>
          </div>
        </section>
        <section className="panel extraction-panel">
          <div className="panel-heading">
            <div><span className="eyebrow">{t("Submission intake agent")}</span><h2>{t("Extracted facts")}</h2></div>
            <StatusPill tone={confidenceTone(treaty.confidence)}>{treaty.confidence}% {t("Confidence").toLowerCase()}</StatusPill>
          </div>
          <div className="agent-summary">
            <Bot size={19} />
            <p>{t("Facts are extracted and normalized from submitted sources. Select a field to inspect its provenance.")}</p>
          </div>
          <div className="field-list">
            {treaty.fields.map((field) => <ProvenanceField key={field.label} field={field} onInspect={setSelected} />)}
          </div>
          <div className="provenance-card">
            <div className="provenance-title"><Fingerprint size={17} /><strong>{t("Evidence")} · {selected.label}</strong></div>
            <dl>
              <div><dt>{t("Artifact")}</dt><dd>{selected.source.artifact}</dd></div>
              <div><dt>{t("Location")}</dt><dd>{selected.source.locator}</dd></div>
              <div><dt>{t("Captured")}</dt><dd>28 Sep 2026, 08:42 UTC</dd></div>
              <div><dt>{t("Extractor")}</dt><dd>doc-extract-2.4.1</dd></div>
            </dl>
          </div>
          <button className="button primary full">{t("Confirm extracted facts")} <ArrowRight size={16} /></button>
        </section>
      </div>
    </>
  );
}

function SeverityIcon({ severity }: { severity: Severity }) {
  return severity === "critical" ? <XCircle /> : severity === "warning" ? <AlertTriangle /> : <HelpCircle />;
}

type InboxItem = ExceptionCase & {
  findingId?: string;
  resultId?: string;
  generated?: boolean;
};

function InboxView({
  onOpen,
  onOpenReconstruction,
  badgeCount,
  submissions,
}: {
  onOpen: (treaty: TreatySubmission) => void;
  onOpenReconstruction: (treaty: TreatySubmission) => void;
  badgeCount: number;
  submissions: TreatySubmission[];
}) {
  const { t } = useI18n();
  const [items, setItems] = useState<InboxItem[]>(exceptions);
  const [selected, setSelected] = useState<InboxItem>(exceptions[0]);
  useEffect(() => {
    let active = true;
    void Promise.all(
      submissions
        .filter((submission) =>
          ["Exposure reconstruction", "Awaiting review", "Ready for pricing"].includes(
            submission.status,
          ),
        )
        .map(async (submission) => ({
          submission,
          result: await reconstructionService.getResult(submission.id),
        })),
    ).then((values) => {
      if (!active) return;
      const generated = values.flatMap(({ submission, result }) =>
        (result?.findings ?? [])
          .filter(
            (finding) =>
              finding.escalate &&
              (finding.status === "OPEN" || finding.status === "QUERY_BROKER"),
          )
          .map<InboxItem>((finding) => ({
            id: finding.findingId,
            treatyId: submission.id,
            title: finding.title,
            detail: finding.detail ?? `${finding.rule} requires underwriter review.`,
            severity: finding.severity,
            owner: submission.owner,
            due: "Before pricing",
            status: finding.status === "QUERY_BROKER" ? "In review" : "Open",
            findingId: finding.findingId,
            resultId: result?.resultId,
            generated: true,
          })),
      );
      const next = [...generated, ...exceptions].sort(
        (left, right) =>
          ({ critical: 0, warning: 1, info: 2, success: 3 }[left.severity] -
            { critical: 0, warning: 1, info: 2, success: 3 }[right.severity]) ||
          left.treatyId.localeCompare(right.treatyId),
      );
      setItems(next);
      setSelected((current) =>
        next.find((item) => item.id === current.id) ?? next[0],
      );
    }).catch(() => {
      if (active) setItems(exceptions);
    });
    return () => {
      active = false;
    };
  }, [submissions]);
  const treaty =
    submissions.find((item) => item.id === selected.treatyId) ??
    treaties.find((item) => item.id === selected.treatyId) ??
    submissions[0];
  return (
    <>
      <SectionHeader
        eyebrow="Human supervision"
        title="Exceptions & approvals"
        description="Items paused by policy and awaiting an authenticated human decision."
        actions={<button className="button secondary"><Filter size={15} /> {t("Filter queue")}</button>}
      />
      <div className="inbox-layout">
        <section className="panel inbox-list">
          <div className="inbox-tabs"><button className="active">{t("Assigned to me")} <span>{badgeCount}</span></button><button>{t("Team")} <span>9</span></button><button>{t("Resolved")}</button></div>
          {items.map((item, index) => (
            <div className="exception-group" key={item.id}>
            {(index === 0 || items[index - 1].treatyId !== item.treatyId) && (
              <span className="exception-group-label">
                {item.treatyId} · {submissions.find((row) => row.id === item.treatyId)?.insured}
              </span>
            )}
            <button className={`exception-item ${selected.id === item.id ? "active" : ""}`} onClick={() => setSelected(item)} key={item.id}>
              <span className={`severity-icon severity-${item.severity}`}><SeverityIcon severity={item.severity} /></span>
              <span className="exception-copy">
                <span><strong>{item.title}</strong><StatusPill tone={item.severity === "critical" ? "danger" : "warning"}>{t(item.severity)}</StatusPill></span>
                <small>{item.treatyId} · {treaties.find((row) => row.id === item.treatyId)?.insured}</small>
                <p>{item.detail}</p>
                <em><Clock3 size={12} /> Due {item.due}</em>
              </span>
              <ChevronRight size={17} />
            </button>
            </div>
          ))}
        </section>
        <section className="panel exception-detail">
          <div className="detail-top">
            <span className={`severity-icon large severity-${selected.severity}`}><SeverityIcon severity={selected.severity} /></span>
            <div>
              <div className="eyebrow">{selected.id} · {selected.status}</div>
              <h2>{selected.title}</h2>
              <button className="inline-link" onClick={() => onOpen(treaty)}>{treaty.id} · {treaty.insured} <ArrowRight size={13} /></button>
            </div>
            <button className="icon-button"><MoreHorizontal size={18} /></button>
          </div>
          <div className="exception-message">
            <h3>{t("Why automation stopped")}</h3>
            <p>{selected.detail}</p>
            <div className="policy-ref"><ShieldCheck size={16} /><div><strong>{t("Policy trigger")}</strong><span>{selected.severity === "critical" ? "AUTHORITY-LIMIT-04" : "RECON-MATERIALITY-02"} · governance-config-2026.9</span></div></div>
          </div>
          <div className="detail-grid">
            <div><span>{t("Assigned to")}</span><strong>{selected.owner}</strong></div>
            <div><span>{t("Due")}</span><strong>{selected.due}</strong></div>
            <div><span>{t("Created by")}</span><strong>Model Governance Agent</strong></div>
            <div><span>{t("Created")}</span><strong>28 Sep, 09:12</strong></div>
          </div>
          <h3>{t("Required action")}</h3>
          <p>Review the source evidence and record a reasoned decision. This item cannot be resolved by an agent.</p>
          <textarea placeholder={t("Decision rationale (required)…")} aria-label={t("Decision rationale")} />
          <div className="button-row end">
            {selected.generated ? (
              <button className="button primary" onClick={() => onOpenReconstruction(treaty)}>
                Review escalation <ArrowRight size={14} />
              </button>
            ) : (
              <><button className="button secondary">{t("Request information")}</button><button className="button primary">{t("Approve & resolve")}</button></>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

function AuditView({ treaty, events }: { treaty: TreatySubmission; events: AuditEvent[] }) {
  const { t } = useI18n();
  const [reconstructionEvents, setReconstructionEvents] = useState<AuditEvent[]>([]);
  useEffect(() => {
    let active = true;
    void reconstructionService.getResult(treaty.id).then((result) => {
      if (!active) return;
      setReconstructionEvents(
        (result?.auditEvents ?? []).map((event) => ({
          id: event.eventId,
          treatyId: event.treatyId,
          actor: event.agent.name,
          actorType:
            event.agent.name === "Atlas Workbench" ? "Human" : "Agent",
          action: event.eventType.replaceAll("_", " "),
          detail: Object.entries(event.details)
            .map(([key, value]) => `${key}: ${String(value)}`)
            .join(" · ") || "Deterministic reconstruction audit event.",
          timestamp: new Date(event.occurredAt).toLocaleString("en-GB", {
            day: "2-digit",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          }),
          agentName: event.agent.name,
          agentVersion: event.agent.version,
          modelVersion: event.agent.version,
        })),
      );
    }).catch(() => {
      if (active) setReconstructionEvents([]);
    });
    return () => {
      active = false;
    };
  }, [treaty.id]);
  const timelineEvents = [
    ...reconstructionEvents,
    ...events.filter((event) => event.treatyId === treaty.id),
  ];
  const exportAudit = () => {
    const payload = JSON.stringify({ contractVersion: "1.1", treaty, events: timelineEvents }, null, 2);
    const url = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${treaty.id}-audit-record.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <SectionHeader
        eyebrow={`${treaty.id} / Append-only record`}
        title="Decision timeline"
        description="A reviewable trail of facts, calculations, recommendations and human decisions."
        actions={<button className="button primary" onClick={exportAudit}><Download size={16} /> {t("Export audit record")}</button>}
      />
      <div className="audit-layout">
        <section className="panel timeline-panel">
          <div className="panel-heading"><div><span className="eyebrow">28 September 2026</span><h2>{t("Workflow activity")}</h2></div><StatusPill tone="success"><ShieldCheck size={12} /> {t("Chain verified")}</StatusPill></div>
          <div className="timeline">
            {timelineEvents.map((event: AuditEvent) => (
              <div className="timeline-event" key={event.id}>
                <span className={`timeline-icon actor-${event.actorType.toLowerCase()}`}>{event.actorType === "Human" ? <UserCheck /> : event.actorType === "Agent" ? <Bot /> : <Boxes />}</span>
                <div className="timeline-content">
                  <div><strong>{event.action}</strong><time>{event.timestamp}</time></div>
                  <p>{event.detail}</p>
                  <div className="event-meta"><span>{event.actor}</span>{event.modelVersion && <span>{event.modelVersion}</span>}{event.fileHash && <span>SHA-256 {event.fileHash.slice(0, 12)}…</span>}{event.confidence && <span>{event.confidence}% confidence</span>}<span>{event.id}</span></div>
                </div>
              </div>
            ))}
          </div>
        </section>
        <aside className="audit-sidebar">
          <section className="panel">
            <span className="eyebrow">{t("Record integrity")}</span><h2>{t("Evidence coverage")}</h2>
            <div className="coverage-ring"><strong>99.2%</strong><span>provenance linked</span></div>
            <ul className="check-list"><li><Check /> 38 extracted facts</li><li><Check /> 132 pricing inputs</li><li><Check /> 6 clause citations</li><li><Check /> 1 human decision</li></ul>
          </section>
          <section className="panel">
            <span className="eyebrow">{t("Workflow trace")}</span><h2>{t("Agent handoffs")}</h2>
            <div className="handoff"><span>{t("Intake")}</span><ArrowRight /><span>{t("Reconstruction")}</span><ArrowRight /><span>{t("Pricing")}</span><ArrowRight /><span>{t("Terms")}</span></div>
            <button className="button secondary full">{t("Inspect typed contracts")}</button>
          </section>
        </aside>
      </div>
    </>
  );
}

function LoginScreen({ onLogin }: { onLogin: (user: DemoUser) => void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState(demoUsers[0].email);
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [error, setError] = useState("");

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      onLogin(authenticateDemoUser(email, password));
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Sign-in failed.");
    }
  };

  return (
    <main className="login-page">
      <div className="login-language"><LanguageSwitcher /></div>
      <section className="login-brand-panel">
        <div className="login-brand">
          <AtlasMark />
          <div><strong>ATLAS</strong></div>
        </div>
        <div className="login-message">
          <h1>{t("Supervised treaty decisions, with every step in view.")}</h1>
          <p>{t("Review submission facts, pricing recommendations, approved wording, exceptions, and the complete decision trail in one workbench.")}</p>
        </div>
        <div className="login-control-list">
          <span><ShieldCheck /> {t("Human-owned final bind")}</span>
          <span><Fingerprint /> {t("Source-linked evidence")}</span>
          <span><UserCheck /> {t("Role-aware supervision")}</span>
        </div>
      </section>
      <section className="login-form-panel">
        <form className="login-card" onSubmit={submit}>
          <div className="login-form-heading">
            <span className="login-lock"><LockKeyhole /></span>
            <h2>{t("Sign in to Atlas")}</h2>
          </div>
          <label className="login-field">
            <span>{t("Email address")}</span>
            <div><Mail size={16} /><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" required /></div>
          </label>
          <label className="login-field">
            <span>{t("Password")}</span>
            <div><LockKeyhole size={16} /><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required /></div>
          </label>
          {error && <div className="login-error" role="alert"><AlertTriangle size={15} /> {error}</div>}
          <button className="button primary login-submit" type="submit"><LogIn size={16} /> {t("Sign in")}</button>
          <div className="account-divider"><span>{t("Accounts")}</span></div>
          <div className="demo-account-list">
            {demoUsers.map((user) => (
              <button
                className={email === user.email ? "selected" : ""}
                type="button"
                onClick={() => { setEmail(user.email); setPassword(DEMO_PASSWORD); setError(""); }}
                key={user.id}
              >
                <span className="demo-avatar">{user.initials}</span>
                <span><strong>{user.name}</strong><small>{t(user.role)}</small></span>
                {email === user.email && <CheckCircle2 size={16} />}
              </button>
            ))}
          </div>
        </form>
      </section>
    </main>
  );
}

function BindModal({
  treaty,
  user,
  onClose,
}: {
  treaty: TreatySubmission;
  user: DemoUser;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [confirmed, setConfirmed] = useState(false);
  const [rationale, setRationale] = useState("");
  const [coApprover, setCoApprover] = useState("");
  const [result, setResult] = useState("");
  const approvingManagers = demoUsers.filter((candidate) => candidate.role === "Underwriting Manager" && candidate.id !== user.id);
  const submit = () => {
    try {
      const decision = recordBindDecision(treaty, user, rationale, coApprover);
      setResult(`${decision.decision} at ${new Date(decision.timestamp).toLocaleTimeString()}.`);
    } catch (error) {
      setResult(error instanceof Error ? error.message : "Decision could not be recorded.");
    }
  };
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="bind-title" onMouseDown={(event) => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label={t("Close")}><X size={19} /></button>
        <span className="modal-icon"><UserCheck /></span>
        <div className="eyebrow">{t("Human decision required")}</div>
        <h2 id="bind-title">{t("Confirm final bind decision")}</h2>
        <p>No agent can bind this treaty. You are recording a decision as <strong>{user.name}</strong>, signed in as {user.role.toLowerCase()}.</p>
        <div className="modal-summary"><span>{treaty.insured}</span><strong>{treaty.structure}</strong><span>{formatMoney(treaty.premium, treaty.currency)} · {t("Technical premium").toLowerCase()}</span></div>
        <label className="form-label">{t("Co-approver")} <span>{t("Required above delegated authority")}</span><select value={coApprover} onChange={(event) => setCoApprover(event.target.value)}><option value="">{t("Select approving manager…")}</option>{approvingManagers.map((manager) => <option key={manager.id}>{manager.name}</option>)}</select></label>
        <label className="form-label">{t("Decision rationale")} <span>{t("Required")}</span><textarea value={rationale} onChange={(event) => setRationale(event.target.value)} placeholder={t("Decision rationale")} /></label>
        <label className="confirm-check"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>I confirm that I have reviewed the submission facts, pricing, terms, exceptions and required approvals. I—not an agent—am making this decision.</span></label>
        {result && <div className={result.includes("Bound") ? "result-success" : "result-error"}>{result}</div>}
        <div className="modal-actions"><button className="button secondary" onClick={onClose}>{t("Cancel")}</button><button className="button primary" disabled={!confirmed || !rationale.trim()} onClick={submit}><UserCheck size={16} /> {t("Record bind decision")}</button></div>
      </div>
    </div>
  );
}

function draftToSubmission(draft: SubmissionDraftSummary): TreatySubmission {
  const details = draft.treatyDetails;
  return {
    id: draft.submissionId,
    insured: details.cedent || "Untitled draft",
    broker: details.broker || "Broker not set",
    territory: "Draft",
    peril: details.lineOfBusiness || "Line of business not set",
    structure: `${draft.fileCount} document${draft.fileCount === 1 ? "" : "s"}`,
    owner: details.assignedUnderwriter || "Unassigned",
    status: "Draft",
    premium: 0,
    premiumDisplay: "—",
    currency: "EUR",
    confidence: 0,
    exceptions: 0,
    renewalDate: details.inceptionDate || "Date not set",
    updatedAt: new Date(draft.updatedAt).toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }),
    fields: [],
  };
}

export default function App() {
  const { t } = useI18n();
  const [currentUser, setCurrentUser] = useState<DemoUser | null>(() =>
    restoreDemoSession(localStorage.getItem(SESSION_STORAGE_KEY)),
  );
  const [path, setPath] = useState(() => window.location.pathname);
  const [view, setView] = useState<View>("queue");
  const [selectedTreaty, setSelectedTreaty] = useState<TreatySubmission>(treaties[0]);
  const [submissionRows, setSubmissionRows] = useState<TreatySubmission[]>(treaties);
  const [drafts, setDrafts] = useState<SubmissionDraftSummary[]>([]);
  const [draftError, setDraftError] = useState("");
  const [auditLog, setAuditLog] = useState<AuditEvent[]>(auditEvents);
  const [exceptionBadgeCount, setExceptionBadgeCount] = useState(4);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem("atlas.sidebarCollapsed") === "true",
  );
  const [bindOpen, setBindOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [pendingNavigation, setPendingNavigation] =
    useState<PendingNavigation>();
  const [intakeIssues, setIntakeIssues] = useState<
    SubmissionIssueNotification[]
  >([]);
  const [globalQuery, setGlobalQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const submissionDirtyRef = useRef(false);
  const isNewSubmission = path === "/submissions/new";
  const draftRoute = /^\/submissions\/(SUB-[A-Za-z0-9._-]+)\/edit$/.exec(path);
  const editingDraftId = draftRoute?.[1];
  const isSubmissionEditor = isNewSubmission || Boolean(editingDraftId);
  const searchableTreaties = useMemo(
    () => [...drafts.map(draftToSubmission), ...submissionRows],
    [drafts, submissionRows],
  );
  const searchResults = useMemo(() => {
    const query = globalQuery.trim().toLowerCase();
    if (!query) return [];
    return searchableTreaties
      .filter((treaty) =>
        `${treaty.id} ${treaty.insured} ${treaty.broker}`
          .toLowerCase()
          .includes(query),
      )
      .slice(0, 7);
  }, [globalQuery, searchableTreaties]);

  const commitNavigation = useCallback((
    nextPath: string,
    nextView: View,
    historyMode: PendingNavigation["historyMode"] = "push",
  ) => {
    if (historyMode === "replace") {
      window.history.replaceState({}, "", nextPath);
    } else {
      window.history.pushState({}, "", nextPath);
    }
    setPath(nextPath);
    setView(nextView);
    setSidebarOpen(false);
  }, []);

  const navigate = useCallback((nextPath: string, nextView: View = "queue", force = false) => {
    if (
      !force &&
      isSubmissionEditor &&
      submissionDirtyRef.current
    ) {
      setPendingNavigation({
        path: nextPath,
        view: nextView,
        historyMode: "push",
      });
      return;
    }
    commitNavigation(nextPath, nextView);
  }, [commitNavigation, isSubmissionEditor]);

  useEffect(() => {
    const handlePopState = () => {
      const nextPath = window.location.pathname;
      if (
        isSubmissionEditor &&
        submissionDirtyRef.current &&
        nextPath !== path
      ) {
        window.history.pushState({}, "", path);
        setPendingNavigation({
          path: nextPath,
          view: nextPath === "/" ? "queue" : view,
          historyMode: "replace",
        });
        return;
      }
      setPath(nextPath);
      if (nextPath === "/") setView("queue");
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [isSubmissionEditor, path, view]);

  const loadDrafts = useCallback(async () => {
    if (!currentUser) return;
    setDraftError("");
    try {
      setDrafts(await submissionService.listDrafts());
    } catch (error) {
      setDraftError(
        error instanceof Error ? error.message : "Drafts could not be loaded.",
      );
    }
  }, [currentUser]);

  const deleteDraft = useCallback(async (submissionId: string) => {
    await submissionService.deleteDraft(submissionId);
    setDrafts((current) =>
      current.filter((draft) => draft.submissionId !== submissionId),
    );
  }, []);

  useEffect(() => {
    void loadDrafts();
  }, [loadDrafts]);

  useEffect(() => {
    const closeSearch = (event: MouseEvent) => {
      if (!searchRef.current?.contains(event.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", closeSearch);
    return () => document.removeEventListener("mousedown", closeSearch);
  }, []);

  useEffect(() => {
    if (!profileOpen && !notificationsOpen) return;
    const closeOverlays = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setProfileOpen(false);
        setNotificationsOpen(false);
      }
    };
    window.addEventListener("keydown", closeOverlays);
    return () => window.removeEventListener("keydown", closeOverlays);
  }, [notificationsOpen, profileOpen]);

  useEffect(() => {
    if (!notificationsOpen) return;
    const closeNotifications = (event: MouseEvent) => {
      if (!notificationsRef.current?.contains(event.target as Node)) {
        setNotificationsOpen(false);
      }
    };
    document.addEventListener("mousedown", closeNotifications);
    return () => document.removeEventListener("mousedown", closeNotifications);
  }, [notificationsOpen]);

  useEffect(() => {
    const match =
      /^\/treaties\/([^/]+)\/(reconstruction|pricing|terms|contract)$/.exec(path);
    if (!match) return;
    const treatyId = decodeURIComponent(match[1]);
    const routeView: View =
      match[2] === "reconstruction" ? "reconciliation" : match[2] as View;
    setView(routeView);
    const routeTreaty =
      submissionRows.find((treaty) => treaty.id === treatyId) ??
      drafts.map(draftToSubmission).find((treaty) => treaty.id === treatyId);
    setSelectedTreaty((current) => {
      if (routeTreaty) return routeTreaty;
      return current.id === treatyId ? current : { ...current, id: treatyId };
    });
  }, [drafts, path, submissionRows]);

  const login = (user: DemoUser) => {
    localStorage.setItem(SESSION_STORAGE_KEY, serializeDemoSession(user));
    setCurrentUser(user);
  };
  const logout = () => {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    setBindOpen(false);
    setProfileOpen(false);
    setCurrentUser(null);
  };

  const toggleSidebar = () => {
    setSidebarCollapsed((collapsed) => {
      localStorage.setItem("atlas.sidebarCollapsed", String(!collapsed));
      return !collapsed;
    });
  };

  if (!currentUser) {
    return <LoginScreen onLogin={login} />;
  }

  const openTreaty = (treaty: TreatySubmission) => {
    setGlobalQuery("");
    setSearchOpen(false);
    if (treaty.status === "Draft") {
      navigate(`/submissions/${treaty.id}/edit`, "queue");
      return;
    }
    setSelectedTreaty(treaty);
    navigate("/", "deal");
  };

  const navigateFromSidebar = (nextView: View) => {
    const stage =
      nextView === "reconciliation"
        ? "reconstruction"
        : nextView === "pricing" || nextView === "terms"
          ? nextView
          : null;
    if (stage) {
      navigate(
        `/treaties/${encodeURIComponent(selectedTreaty.id)}/${stage}`,
        nextView,
      );
      return;
    }
    navigate("/", nextView);
  };

  const completeSubmission = (result: SubmissionResult) => {
    const newTreaty: TreatySubmission = {
      id: result.submissionId,
      insured: result.details.cedent || "New treaty",
      broker: result.details.broker || "Broker pending",
      territory: "Germany",
      peril: "Property Cat",
      structure: "EUR 550m xs 50m",
      owner: result.details.assignedUnderwriter || currentUser.name,
      status:
        result.workflowStatus === "exposure_reconstruction"
          ? "Exposure reconstruction"
          : result.needsReviewCount > 0
            ? "Intake exception"
            : "Pricing review",
      premium: 32_500_000,
      premiumDisplay: "€32.50m",
      currency: "EUR",
      confidence: 98,
      exceptions: result.needsReviewCount,
      renewalDate: "01 Jan 2027",
      updatedAt: "just now",
      fields: [
        {
          label: "Cedant",
          value: result.details.cedent,
          confidence: 99,
          source: {
            artifact: "Sample Broker Slip - Property Catastrophe XoL Treaty 2027.docx",
            locator: "Extracted by intake agent",
            capturedAt: new Date().toISOString(),
          },
        },
      ],
      orchestrationId: result.orchestrationId,
    };
    const newAuditEvents: AuditEvent[] = result.auditRecords.map((record, index) => ({
      id: `AE-2027-${String(index + 1).padStart(3, "0")}`,
      treatyId: newTreaty.id,
      actor: record.agentName,
      actorType: record.agentName === "Atlas Workbench" ? "Human" : "Agent",
      action: record.what,
      detail: [
        `Performed by ${record.who}.`,
        record.modelDeployment
          ? `Model deployment: ${record.modelDeployment}.`
          : "",
        record.fileHash ? `File SHA-256: ${record.fileHash}.` : "",
        record.extractionMethod
          ? `Extraction: ${record.extractionMethod}.`
          : "",
      ].filter(Boolean).join(" "),
      timestamp: new Date(record.when).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }),
      modelVersion: record.modelDeployment
        ? `${record.agentVersion} · ${record.modelDeployment}`
        : record.agentVersion,
      fileHash: record.fileHash,
      agentName: record.agentName,
      agentVersion: record.agentVersion,
    }));
    setSubmissionRows((current) => [newTreaty, ...current.filter((row) => row.id !== newTreaty.id)]);
    setDrafts((current) => current.filter((draft) => draft.submissionId !== result.submissionId));
    setSelectedTreaty(newTreaty);
    setExceptionBadgeCount((current) => current + result.needsReviewCount);
    setAuditLog((current) => [...newAuditEvents, ...current]);
    submissionDirtyRef.current = false;
    navigate(
      `/treaties/${encodeURIComponent(result.submissionId)}/reconstruction`,
      "reconciliation",
      true,
    );
  };

  const handleReconstructionUpdated = (
    result: ExposureReconstructionResult,
  ) => {
      const status: TreatySubmission["status"] =
        result.status === "READY_FOR_PRICING"
          ? "Ready for pricing"
          : result.status === "AWAITING_UNDERWRITER_REVIEW"
            ? "Awaiting review"
            : "Exposure reconstruction";
      const references = new Set(
        [result.treatyId, result.submissionId].filter(Boolean),
      );
      const update = (treaty: TreatySubmission) =>
        references.has(treaty.id)
          ? {
              ...treaty,
              status,
              exceptions: result.summary.openEscalationCount,
            }
          : treaty;
      setSelectedTreaty(update);
      setSubmissionRows((current) => current.map(update));
  };

  return (
    <div className={`app-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      <header className="topbar">
        <div className="topbar-identity">
          <button className="mobile-menu" onClick={() => setSidebarOpen(true)} aria-label={t("Primary navigation")}><Menu /></button>
          <button className="atlas-wordmark" onClick={() => navigate("/", "queue")} aria-label={t("Home")}>
            <AtlasMark className="header-brand-mark" />
            <strong>Atlas</strong>
            <span>Workbench</span>
          </button>
        </div>
        <div className="global-search" ref={searchRef}>
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            value={globalQuery}
            onChange={(event) => {
              setGlobalQuery(event.target.value);
              setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setSearchOpen(false);
              if (event.key === "Enter" && searchResults[0]) openTreaty(searchResults[0]);
            }}
            placeholder={t("Search treaties, cedants, brokers…")}
            aria-label={t("Search submissions")}
            aria-expanded={searchOpen && globalQuery.trim().length > 0}
            aria-controls="global-search-results"
          />
          {searchOpen && globalQuery.trim() && (
            <div className="global-search-results" id="global-search-results" role="listbox">
              {searchResults.length > 0 ? searchResults.map((treaty) => (
                <button key={treaty.id} type="button" role="option" onClick={() => openTreaty(treaty)}>
                  <span className="global-search-result-icon"><FileText /></span>
                  <span>
                    <strong>{treaty.insured}</strong>
                    <small>{treaty.id} · {treaty.broker}</small>
                  </span>
                  <StatusPill tone={treaty.status === "Draft" ? "info" : "neutral"}>{treaty.status}</StatusPill>
                </button>
              )) : (
                <div className="global-search-empty">
                  <FileSearch />
                  <span><strong>{t("No submissions found")}</strong><small>{t("Try changing your search or status filter.")}</small></span>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="topbar-actions">
          <GovernanceBadge treatyId={selectedTreaty.id} />
          <LanguageSwitcher />
          <div className="notifications-menu" ref={notificationsRef}>
            <button
              className="icon-button notification"
              onClick={() => {
                setNotificationsOpen((open) => !open);
                setProfileOpen(false);
              }}
              aria-label={`Document processing issues: ${intakeIssues.length}`}
              aria-expanded={notificationsOpen}
              aria-haspopup="dialog"
            >
              <Bell />
              {intakeIssues.length > 0 && <i aria-hidden="true">{intakeIssues.length}</i>}
            </button>
            {notificationsOpen && (
              <div className="notifications-popover" role="dialog" aria-label="Document processing issues">
                <header>
                  <div>
                    <strong>Document processing issues</strong>
                    <small>{intakeIssues.length} critical/warning {intakeIssues.length === 1 ? "issue" : "issues"}</small>
                  </div>
                  <button type="button" onClick={() => setNotificationsOpen(false)} aria-label="Close document processing issues"><X /></button>
                </header>
                <div className="notifications-sections">
                  {REQUIRED_DOCUMENT_TYPES.map((documentType) => {
                    const issues = intakeIssues.filter(
                      (issue) => issue.documentType === documentType,
                    );
                    return (
                      <section key={documentType}>
                        <div className="notification-section-heading">
                          <h3>{DOCUMENT_LABELS[documentType]}</h3>
                          <span>{issues.length}</span>
                        </div>
                        {issues.length > 0 ? (
                          <ul>
                            {issues.map((issue) => (
                              <li className={`notification-issue notification-issue-${issue.severity}`} key={issue.id}>
                                {issue.severity === "critical" ? <XCircle /> : <AlertTriangle />}
                                <span>
                                  <strong>{issue.message}</strong>
                                  <small>{issue.fileName} · {issue.severity}</small>
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p>No critical issues or warnings</p>
                        )}
                      </section>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          {selectedTreaty.status === "Ready for bind" && canRecordBindDecision(currentUser) && <button className="button bind-button" onClick={() => setBindOpen(true)}><UserCheck size={16} /> {t("Final bind decision")}</button>}
          <div className="profile-menu">
            <button className="profile" onClick={() => setProfileOpen((open) => !open)} aria-expanded={profileOpen} aria-haspopup="menu"><span>{currentUser.initials}</span><ChevronDown /></button>
            {profileOpen && (
              <div className="profile-popover" role="menu">
                <div><span>{currentUser.initials}</span><strong>{currentUser.name}</strong><small>{currentUser.email}</small><em>{t(currentUser.role)}</em></div>
                <button role="menuitem" onClick={logout}><LogOut size={15} /> {t("Sign out")}</button>
              </div>
            )}
          </div>
        </div>
      </header>
      <aside className={`sidebar ${sidebarOpen ? "open" : ""} ${sidebarCollapsed ? "collapsed" : ""}`}>
        <button className="sidebar-close sidebar-close-standalone" onClick={() => setSidebarOpen(false)} aria-label={t("Close navigation")}><PanelLeftClose /></button>
        <button
          className="sidebar-collapse"
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
          aria-expanded={!sidebarCollapsed}
          title={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
        >
          {sidebarCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </button>
        <nav aria-label={t("Primary navigation")}>
          <span className="nav-label">{t("WORKBENCH")}</span>
          {nav.slice(0, 6).map(({ id, label, icon: Icon }) => (
            <button className={(view === id && !isSubmissionEditor) || (id === "queue" && isSubmissionEditor) ? "active" : ""} onClick={() => navigateFromSidebar(id)} key={id} title={sidebarCollapsed ? t(label) : undefined}>
              <Icon /><span>{t(label)}</span>{id === "inbox" && <em>{exceptionBadgeCount}</em>}
            </button>
          ))}
          <span className="nav-label">{t("OVERSIGHT")}</span>
          {nav.slice(6).map(({ id, label, icon: Icon }) => (
            <button className={view === id && !isSubmissionEditor ? "active" : ""} onClick={() => navigateFromSidebar(id)} key={id} title={sidebarCollapsed ? t(label) : undefined}>
              <Icon /><span>{t(label)}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <button><HelpCircle /><span>{t("Help & documentation")}</span></button>
          <div className="user-card"><span>{currentUser.initials}</span><div><strong>{currentUser.name}</strong><small>{t(currentUser.role)}</small></div><MoreHorizontal /></div>
        </div>
      </aside>
      <main>
        <div className={`content ${view === "queue" && !isSubmissionEditor ? "home-content" : ""} ${isSubmissionEditor ? "submission-content" : ""}`}>
          {isSubmissionEditor ? (
            <NewSubmissionPage
              key={editingDraftId ?? "new"}
              currentUser={currentUser}
              submissionId={editingDraftId}
              onCancel={() => navigate("/", "queue")}
              onSaved={() => {
                submissionDirtyRef.current = false;
                void loadDrafts();
                navigate("/", "queue", true);
              }}
              onDirtyChange={(dirty) => { submissionDirtyRef.current = dirty; }}
              onIssuesChange={setIntakeIssues}
              onSubmitted={completeSubmission}
            />
          ) : (
            <>
              {(view === "reconciliation" ||
                view === "pricing" ||
                view === "terms" ||
                view === "contract") && (
                <UnderwritingWizard
                  currentStep={
                    view === "reconciliation"
                      ? "reconstruction"
                      : view
                  }
                  onStepSelect={(step: UnderwritingWizardStep) => {
                    if (step === "intake") return;
                    const nextView =
                      step === "reconstruction" ? "reconciliation" : step;
                    navigate(
                      `/treaties/${encodeURIComponent(selectedTreaty.id)}/${step}`,
                      nextView,
                      true,
                    );
                  }}
                />
              )}
              {view === "queue" && (
                <QueueView
                  onOpen={openTreaty}
                  onOpenTimeline={(treaty) => {
                    setSelectedTreaty(treaty);
                    navigate("/", "audit");
                  }}
                  onNewSubmission={() => navigate("/submissions/new")}
                  onDeleteDraft={(treaty) => deleteDraft(treaty.id)}
                  submissions={[
                    ...drafts.map(draftToSubmission),
                    ...submissionRows,
                  ]}
                  query={globalQuery}
                  draftError={draftError}
                />
              )}
              {view === "deal" && <WorkspaceView treaty={selectedTreaty} />}
              {view === "reconciliation" && (
                <ExposureReconstructionView
                  treaty={selectedTreaty}
                  user={currentUser}
                  onOpenTimeline={() => navigate("/", "audit")}
                  onResultUpdated={handleReconstructionUpdated}
                  onReadyForPricing={() =>
                    navigate(
                      `/treaties/${encodeURIComponent(selectedTreaty.id)}/pricing`,
                      "pricing",
                      true,
                    )
                  }
                />
              )}
              {view === "pricing" && (
                <TechnicalPricingView
                  treaty={selectedTreaty}
                  user={currentUser}
                  onReadyForTerms={() =>
                    navigate(
                      `/treaties/${encodeURIComponent(selectedTreaty.id)}/terms`,
                      "terms",
                      true,
                    )
                  }
                />
              )}
              {view === "terms" && (
                <TermsDraftingView
                  treaty={selectedTreaty}
                  user={currentUser}
                  onReadyForContract={() =>
                    navigate(
                      `/treaties/${encodeURIComponent(selectedTreaty.id)}/contract`,
                      "contract",
                      true,
                    )
                  }
                />
              )}
              {view === "contract" && (
                <ContractFinalizationView
                  treaty={selectedTreaty}
                  user={currentUser}
                  onBackToTerms={() =>
                    navigate(
                      `/treaties/${encodeURIComponent(selectedTreaty.id)}/terms`,
                      "terms",
                      true,
                    )
                  }
                />
              )}
              {view === "inbox" && (
                <InboxView
                  onOpen={openTreaty}
                  onOpenReconstruction={(treaty) => {
                    setSelectedTreaty(treaty);
                    navigate("/", "reconciliation");
                  }}
                  badgeCount={exceptionBadgeCount}
                  submissions={submissionRows}
                />
              )}
              {view === "audit" && <AuditView treaty={selectedTreaty} events={auditLog} />}
              {view === "governance" && (
                <ModelRiskView treaty={selectedTreaty} user={currentUser} />
              )}
            </>
          )}
        </div>
        <footer className="app-footer">
          <strong>Atlas Workbench</strong>
          <span>© 2026 Microsoft Corp.</span>
        </footer>
      </main>
      {sidebarOpen && <button className="sidebar-scrim" onClick={() => setSidebarOpen(false)} aria-label={t("Close navigation")} />}
      {bindOpen && <BindModal treaty={selectedTreaty} user={currentUser} onClose={() => setBindOpen(false)} />}
      {pendingNavigation && (
        <UnsavedChangesDialog
          onStay={() => setPendingNavigation(undefined)}
          onDiscard={() => {
            const target = pendingNavigation;
            submissionDirtyRef.current = false;
            setPendingNavigation(undefined);
            commitNavigation(target.path, target.view, target.historyMode);
          }}
        />
      )}
    </div>
  );
}
