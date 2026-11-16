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
import { BrokerQueryDialog } from "./submission/BrokerQueryDialog";
import { savedSubmissionCard, submissionCard } from "./submission/submissionCard";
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
import { HomeDashboard } from "./home/HomeDashboard";
import { assignOwner, loadHomeData } from "./home/homeService";
import { nextAction, type DashboardSubmission } from "./home/dashboard";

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

function formatMoney(amount: number | null, currency: TreatySubmission["currency"]) {
  if (amount === null || !currency) return "Pending";
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(amount);
}

function confidenceTone(confidence: number | null) {
  if (confidence === null) return "medium";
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

function QueueView({
  onOpen,
  onNewSubmission,
  onDeleteDraft,
  submissions,
  query,
  draftError,
  user,
  loading,
  onRetry,
  onAssign,
}: {
  onOpen: (treaty: DashboardSubmission) => void;
  onNewSubmission: () => void;
  onDeleteDraft: (treaty: DashboardSubmission) => Promise<void>;
  submissions: DashboardSubmission[];
  query: string;
  draftError?: string;
  user: DemoUser;
  loading: boolean;
  onRetry: () => void;
  onAssign: (row: DashboardSubmission, userId: string | null) => Promise<void>;
}) {
  const [actionsOpenId, setActionsOpenId] = useState<string>();
  const [actionsMenuPosition, setActionsMenuPosition] = useState({
    top: 0,
    left: 0,
  });
  const [deleteTarget, setDeleteTarget] = useState<DashboardSubmission>();
  const [deletingDraft, setDeletingDraft] = useState(false);
  const [deleteError, setDeleteError] = useState("");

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
    <>
      <HomeDashboard
        user={user} submissions={submissions} query={query} loading={loading}
        error={draftError} onRetry={onRetry} onOpen={onOpen} onNewSubmission={onNewSubmission}
        onAssign={onAssign}
        renderActions={(treaty) => <div className="queue-row-actions">
                          <button
                            type="button"
                            className="icon-button quiet"
                            aria-label={`More actions for ${treaty.treatyName}`}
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
                              {treaty.canDelete && (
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
                        </div>}
      />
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
              <strong>{deleteTarget.treatyName}</strong>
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
    </>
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
        <div><span>{t("Layer")}</span><strong title={treaty.layers?.map(layer => `${layer.name}: ${layer.limit ?? "Pending"} xs ${layer.attachment ?? "Pending"} ${treaty.currency ?? ""}`).join("; ")}>{treaty.structure}</strong></div>
        <div><span>{t(treaty.isSample === false ? "Proposed premium" : "Technical premium")}</span><strong>{treaty.isSample === false ? treaty.premiumDisplay ?? formatMoney(treaty.premium, treaty.currency) : formatMoney(treaty.premium, treaty.currency)}</strong></div>
        <div><span>{t("Aggregate confidence")}</span><strong className={`text-${confidenceTone(treaty.confidence)}`}>{treaty.confidence === null ? t("Pending") : `${treaty.confidence}%`}</strong></div>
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
        {field.value === null ? t("No source") : field.confidence === null ? t("Pending") : `${field.confidence}%`}
      </span>
      <ChevronRight size={16} />
    </button>
  );
}

function WorkspaceView({ treaty, onOpenIntake }: { treaty: TreatySubmission; onOpenIntake: () => void }) {
  const { t } = useI18n();
  const [selectedLabel, setSelectedLabel] = useState(treaty.fields[0]?.label);
  const selected = treaty.fields.find(field => field.label === selectedLabel) ?? treaty.fields[0];
  const isSample = treaty.isSample === true;
  const capturedAt = selected?.source.capturedAt ? new Date(selected.source.capturedAt) : undefined;
  return (
    <>
      <DealHeader treaty={treaty} />
      <div className="workspace-grid">
        <section className="panel document-panel">
          <div className="panel-heading">
            <div><span className="eyebrow">{t("Source document")}</span><h2>{selected?.source.artifact ?? t("Pending")}</h2></div>
            {isSample && <div className="document-tools"><button className="icon-button"><Search size={16} /></button><button className="icon-button"><Download size={16} /></button></div>}
          </div>
          <div className="document-tabs">{(treaty.attachments ?? (isSample ? ["Broker Slip v4.pdf", "Exposure Schedule.xlsx", "Cat Model.pdf"] : [])).map((file, index) => <button key={file} className={index === 0 ? "active" : undefined} onClick={isSample ? undefined : onOpenIntake}>{file}</button>)}</div>
          <div className="document-page">
            {isSample ? <>
              <div className="paper">
              <div className="paper-brand">HELVETIA RISK PARTNERS</div>
              <h3>PROPERTY CATASTROPHE EXCESS OF LOSS</h3>
              <div className="paper-rule" />
              <p><strong>Reinsured:</strong> Alpine Mutual Insurance AG, Zurich</p>
              <p><strong>Period:</strong> 1 January 2027 to 31 December 2027</p>
              <p><strong>Territorial scope:</strong> Switzerland, Germany and Austria</p>
              <h4>LIMIT AND RETENTION</h4>
              <p className={selected?.label === "Limit" || selected?.label === "Attachment" ? "source-highlight" : ""}>
                EUR 100,000,000 each and every loss occurrence in excess of EUR 50,000,000 each and every loss occurrence.
              </p>
              <h4>PREMIUM AND BROKERAGE</h4>
              <p className={selected?.label === "Brokerage" ? "source-highlight" : ""}>
                The provisional premium is subject to adjustment. Brokerage: 10.0%.
              </p>
              <p className="paper-note">Synthetic document generated for demonstration purposes only.</p>
            </div>
              <div className="page-number">Page 3 of 12 · {selected?.source.locator ?? t("Pending")}</div>
            </> : <div className="empty-copy">
              <h3>{t("Source preview pending")}</h3>
              <p>{t("Open Document Intake to view the uploaded documents. No sample document is shown for this submission.")}</p>
              <button className="button secondary" onClick={onOpenIntake}>{t("View uploaded documents")}</button>
            </div>}
          </div>
        </section>
        <section className="panel extraction-panel">
          <div className="panel-heading">
            <div><span className="eyebrow">{t("Submission intake agent")}</span><h2>{t("Extracted facts")}</h2></div>
            <StatusPill tone={confidenceTone(treaty.confidence)}>{treaty.confidence === null ? t("Pending") : `${treaty.confidence}%`} {t("Confidence").toLowerCase()}</StatusPill>
          </div>
          <div className="agent-summary">
            <Bot size={19} />
            <p>{t("Facts are extracted and normalized from submitted sources. Select a field to inspect its provenance.")}</p>
          </div>
          <div className="field-list">
            {treaty.fields.map((field) => <ProvenanceField key={field.label} field={field} onInspect={field => setSelectedLabel(field.label)} />)}
            {treaty.fields.length === 0 && <p className="empty-copy">{t("Extracted facts pending.")}</p>}
          </div>
          <div className="provenance-card">
            <div className="provenance-title"><Fingerprint size={17} /><strong>{t("Evidence")} · {selected?.label ?? t("Pending")}</strong></div>
            <dl>
              <div><dt>{t("Artifact")}</dt><dd>{selected?.source.artifact ?? t("Pending")}</dd></div>
              <div><dt>{t("Location")}</dt><dd>{selected?.source.locator ?? t("Pending")}</dd></div>
              <div><dt>{t("Captured")}</dt><dd>{isSample ? "28 Sep 2026, 08:42 UTC" : capturedAt && !Number.isNaN(capturedAt.getTime()) ? capturedAt.toLocaleString("en-GB", { timeZoneName: "short" }) : t("Pending")}</dd></div>
              <div><dt>{t("Extractor")}</dt><dd>{isSample ? "doc-extract-2.4.1" : selected?.source.extractor ?? t("Pending")}</dd></div>
            </dl>
          </div>
          <button className="button primary full" onClick={isSample ? undefined : onOpenIntake}>{t(isSample ? "Confirm extracted facts" : "Review in Document Intake")} <ArrowRight size={16} /></button>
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
              finding.severity !== "info" &&
              (finding.status === "OPEN" || finding.status === "ASK_BROKER"),
          )
          .map<InboxItem>((finding) => ({
            id: finding.findingId,
            treatyId: submission.id,
            title: finding.title,
            detail: finding.detail ?? `${finding.rule} requires underwriter review.`,
            severity: finding.severity,
            owner: submission.owner,
            due: "Before pricing",
            status: finding.status === "ASK_BROKER" ? "In review" : "Open",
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

function AuditView({ treaty, events, intakeTimeline = [] }: {
  treaty: TreatySubmission; events: AuditEvent[]; intakeTimeline?: DashboardSubmission["intakeTimeline"];
}) {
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
          actor: typeof event.details.resolvedBy === "string" ? event.details.resolvedBy : event.agent.name,
          actorType:
            event.agent.name === "Atlas Workbench" ? "Human" : "Agent",
          action: event.eventType.replaceAll("_", " "),
          detail: Object.entries(event.details)
            .map(([key, value]) => `${key}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`)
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
    ...intakeTimeline.map((event): AuditEvent => ({
      id: event.id, treatyId: treaty.id, actor: event.source === "email" ? "Atlas email intake" : "Atlas intake pipeline", actorType: "System",
      action: event.message, detail: `Source: ${event.source}${event.evidenceRef ? ` · Evidence: ${event.evidenceRef}` : ""}${event.durationSeconds !== undefined ? ` · ${event.durationSeconds.toFixed(1)} s` : ""}`,
      timestamp: new Date(event.occurredAt).toLocaleString("en-GB"), source: event.source, evidenceRef: event.evidenceRef,
    })),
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
    premium: null,
    premiumDisplay: "—",
    currency: null,
    confidence: null,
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
  const [currentUser, setCurrentUser] = useState<DemoUser | null>(() => {
    const user = restoreDemoSession(localStorage.getItem(SESSION_STORAGE_KEY));
    if (user) localStorage.setItem(SESSION_STORAGE_KEY, serializeDemoSession(user));
    return user;
  });
  const [path, setPath] = useState(() => window.location.pathname);
  const [view, setView] = useState<View>("queue");
  const [selectedTreaty, setSelectedTreaty] = useState<TreatySubmission>(treaties[0]);
  const [submissionRows, setSubmissionRows] = useState<TreatySubmission[]>(treaties);
  const [drafts, setDrafts] = useState<SubmissionDraftSummary[]>([]);
  const [draftError, setDraftError] = useState("");
  const [treatyLoad, setTreatyLoad] = useState<{ submissionId: string; error?: string }>();
  const [treatyLoadAttempt, setTreatyLoadAttempt] = useState(0);
  const [homeRows, setHomeRows] = useState<DashboardSubmission[]>([]);
  const [homeLoading, setHomeLoading] = useState(true);
  const [auditLog, setAuditLog] = useState<AuditEvent[]>(auditEvents);
  const [exceptionBadgeCount, setExceptionBadgeCount] = useState(4);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem("atlas.sidebarCollapsed") === "true",
  );
  const [bindOpen, setBindOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [intakeSubmissionId, setIntakeSubmissionId] = useState<string>();
  const [brokerQuerySubmissionId, setBrokerQuerySubmissionId] = useState<string>();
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
  const homeRequestId = useRef(0);
  const isNewSubmission = path === "/submissions/new";
  const draftRoute = /^\/submissions\/(SUB-[A-Za-z0-9._-]+)\/edit$/.exec(path);
  const editingDraftId = draftRoute?.[1];
  const isSubmissionEditor = isNewSubmission || Boolean(editingDraftId);
  const workflowRoute = /^\/treaties\/([^/]+)\/(reconstruction|pricing|terms|contract)$/.exec(path);
  const workflowId = workflowRoute ? decodeURIComponent(workflowRoute[1]) : undefined;
  const workflowView: View | undefined = workflowRoute
    ? workflowRoute[2] === "reconstruction" ? "reconciliation" : workflowRoute[2] as View : undefined;
  const cachedWorkflowTreaty = submissionRows.find(treaty => treaty.id === workflowId);
  const workflowReady = !workflowId || (Boolean(cachedWorkflowTreaty) && selectedTreaty.id === workflowId);
  const treatyLoadError = treatyLoad && treatyLoad.submissionId === workflowId ? treatyLoad.error : undefined;
  const homeVisibleRef = useRef(view === "queue" && !isSubmissionEditor);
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

  const loadDrafts = useCallback(async (background = false) => {
    if (!currentUser) return;
    const requestId = ++homeRequestId.current;
    setDraftError("");
    if (!background) setHomeLoading(true);
    try {
      const data = await loadHomeData();
      if (requestId !== homeRequestId.current) return;
      setDrafts(data.drafts);
      setHomeRows(data.submissions);
    } catch (error) {
      if (requestId !== homeRequestId.current) return;
      setDraftError(
        error instanceof Error ? error.message : "Drafts could not be loaded.",
      );
    } finally {
      if (requestId === homeRequestId.current) setHomeLoading(false);
    }
  }, [currentUser]);

  const deleteDraft = useCallback(async (submissionId: string) => {
    await submissionService.deleteDraft(submissionId);
    setDrafts((current) =>
      current.filter((draft) => draft.submissionId !== submissionId),
    );
    setHomeRows(current => current.filter(row => row.id !== submissionId));
  }, []);

  const assignTreatyOwner = useCallback(async (row: DashboardSubmission, userId: string | null) => {
    const owner = await assignOwner(row.id, userId);
    ++homeRequestId.current;
    setHomeRows(current => current.map(item => item.id === row.id ? { ...item, ...owner } : item));
    setDrafts(current => current.map(draft => draft.submissionId === row.id
      ? { ...draft, updatedAt: owner.updatedAt, treatyDetails: { ...draft.treatyDetails,
        assignedUnderwriter: owner.ownerName === "Unassigned" ? "" : owner.ownerName } } : draft));
    setHomeLoading(false);
  }, []);

  useEffect(() => {
    void loadDrafts();
  }, [loadDrafts]);

  useEffect(() => {
    if (!currentUser) return;
    return submissionService.connectInbox?.(() => { void loadDrafts(true); });
  }, [currentUser, loadDrafts]);

  useEffect(() => {
    const visible = view === "queue" && !isSubmissionEditor;
    if (visible && !homeVisibleRef.current) void loadDrafts();
    homeVisibleRef.current = visible;
  }, [isSubmissionEditor, loadDrafts, view]);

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
    if (!workflowId || !workflowView || !currentUser) return;
    setView(workflowView);
    if (cachedWorkflowTreaty) {
      setSelectedTreaty(cachedWorkflowTreaty);
      setTreatyLoad(undefined);
      return;
    }
    let cancelled = false;
    setTreatyLoad({ submissionId: workflowId });
    void submissionService.getDraft(workflowId).then(draft => {
      if (cancelled) return;
      if (draft.submissionId !== workflowId) {
        throw new Error("The saved submission does not match the requested ID.");
      }
      const treaty = savedSubmissionCard(draft);
      setSubmissionRows(current => [treaty, ...current.filter(row => row.id !== treaty.id)]);
      setSelectedTreaty(treaty);
      setTreatyLoad(undefined);
    }).catch((error: unknown) => {
      if (cancelled) return;
      setTreatyLoad({ submissionId: workflowId,
        error: error instanceof Error ? error.message : "The submission could not be loaded." });
    });
    return () => { cancelled = true; };
  }, [cachedWorkflowTreaty, currentUser, treatyLoadAttempt, workflowId, workflowView]);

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

  const openHomeSubmission = (row: DashboardSubmission) => {
    setGlobalQuery("");
    setSearchOpen(false);
    const action = nextAction(row);
    const treaty: TreatySubmission = submissionRows.find(treaty => treaty.id === row.id) ?? {
      id: row.id, insured: row.treatyName, broker: row.broker, territory: "",
      peril: row.classOfBusiness, structure: "", owner: row.ownerName,
      status: row.status === "Ready" ? "Ready for bind" : row.status === "Draft" ? "Draft"
        : row.status === "Exceptions" ? "Awaiting review" : "Pricing review",
      premium: row.grossPremium,
      currency: row.currency,
      confidence: row.confidence === null ? null : row.confidence * 100,
      exceptions: row.exposureEscalations + row.pricingEscalations + row.termsEscalations,
      renewalDate: row.inceptionDate ?? "", updatedAt: row.updatedAt, fields: [],
    };
    setSelectedTreaty(treaty);
    if (action.step === "intake") navigate(`/submissions/${row.id}/edit`, "queue");
    else if (action.step === "bind") {
      navigate("/", "deal");
      if (canRecordBindDecision(currentUser)) setBindOpen(true);
    } else {
      navigate(`/treaties/${encodeURIComponent(row.id)}/${action.step}`,
        action.step === "reconstruction" ? "reconciliation" : action.step);
    }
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
        `/treaties/${encodeURIComponent(workflowId ?? selectedTreaty.id)}/${stage}`,
        nextView,
      );
      return;
    }
    navigate("/", nextView);
  };

  const navigateWorkflowStep = (step: UnderwritingWizardStep) => {
    const submissionId = editingDraftId ?? workflowId ?? selectedTreaty.id;
    if (step === "intake") {
      if (!isSubmissionEditor) {
        navigate(`/submissions/${encodeURIComponent(submissionId)}/edit`, "queue");
      }
      return;
    }
    navigate(
      `/treaties/${encodeURIComponent(submissionId)}/${step}`,
      step === "reconstruction" ? "reconciliation" : step,
    );
  };

  const completeSubmission = (result: SubmissionResult) => {
    const newTreaty = submissionCard(result);
    const newAuditEvents: AuditEvent[] = result.auditRecords.map((record, index) => ({
      id: `AE-${result.submissionId}-${String(index + 1).padStart(3, "0")}`,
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
          {workflowReady && <GovernanceBadge treatyId={selectedTreaty.id} />}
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
                    {isSubmissionEditor && intakeSubmissionId && (
                      <button type="button" className="button secondary" onClick={() => {
                        setBrokerQuerySubmissionId(intakeSubmissionId);
                        setNotificationsOpen(false);
                      }}>Draft broker query</button>
                    )}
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
          {workflowReady && selectedTreaty.status === "Ready for bind" && canRecordBindDecision(currentUser) && <button className="button bind-button" onClick={() => setBindOpen(true)}><UserCheck size={16} /> {t("Final bind decision")}</button>}
          <div className="profile-menu">
            <button className="profile" onClick={() => setProfileOpen((open) => !open)} aria-expanded={profileOpen} aria-haspopup="menu"><span>{currentUser.initials}</span><ChevronDown /></button>
            {profileOpen && (
              <div className="profile-popover" role="menu">
                <div><span>{currentUser.id === "usr-underwriter" ? <img src="/maya-chen.png" alt={currentUser.name} width={34} height={34} /> : currentUser.initials}</span><strong>{currentUser.name}</strong><small>{currentUser.email}</small><em>{t(currentUser.role)}</em></div>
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
            <button className={(view === id && !isSubmissionEditor) || (id === "queue" && isSubmissionEditor) ? "active" : ""} onClick={() => navigateFromSidebar(id)} disabled={!workflowReady && id !== "queue"} key={id} title={sidebarCollapsed ? t(label) : undefined}>
              <Icon /><span>{t(label)}</span>{id === "inbox" && <em>{exceptionBadgeCount}</em>}
            </button>
          ))}
          <span className="nav-label">{t("OVERSIGHT")}</span>
          {nav.slice(6).map(({ id, label, icon: Icon }) => (
            <button className={view === id && !isSubmissionEditor ? "active" : ""} onClick={() => navigateFromSidebar(id)} disabled={!workflowReady && id !== "queue"} key={id} title={sidebarCollapsed ? t(label) : undefined}>
              <Icon /><span>{t(label)}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <button><HelpCircle /><span>{t("Help & documentation")}</span></button>
          <div className="user-card"><span>{currentUser.id === "usr-underwriter" ? <img src="/maya-chen.png" alt={currentUser.name} width={29} height={29} /> : currentUser.initials}</span><div><strong>{currentUser.name}</strong><small>{t(currentUser.role)}</small></div><MoreHorizontal /></div>
        </div>
      </aside>
      <main className={view === "queue" && !isSubmissionEditor ? "home-main" : undefined}>
        <div className={`content ${view === "queue" && !isSubmissionEditor ? "home-content" : ""} ${isSubmissionEditor ? "submission-content" : ""}`}>
          {isSubmissionEditor ? (
            <NewSubmissionPage
              key={editingDraftId ?? "new"}
              currentUser={currentUser}
              submissionId={editingDraftId}
              onCancel={() => navigate("/", "queue")}
              onSaved={() => {
                submissionDirtyRef.current = false;
                navigate("/", "queue", true);
              }}
              onDirtyChange={(dirty) => { submissionDirtyRef.current = dirty; }}
              onIssuesChange={setIntakeIssues}
              onSubmissionIdChange={setIntakeSubmissionId}
              onDraftBrokerQuery={setBrokerQuerySubmissionId}
              onSubmitted={completeSubmission}
              onStepSelect={navigateWorkflowStep}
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
                  onStepSelect={navigateWorkflowStep}
                />
              )}
              {!workflowReady ? <section className="panel" aria-label="Submission loading">
                <h1>{t(treatyLoadError ? "Could not load submission" : "Loading submission")}</h1>
                <p>{workflowId}</p>
                {treatyLoadError ? <div role="alert">
                  <p>{treatyLoadError}</p>
                  <button className="button secondary" onClick={() => setTreatyLoadAttempt(attempt => attempt + 1)}>{t("Retry")}</button>
                </div> : <p role="status">{t("Loading saved submission facts…")}</p>}
              </section> : <>
              {view === "queue" && (
                <QueueView
                  onOpen={openHomeSubmission}
                  user={currentUser}
                  loading={homeLoading}
                  onRetry={() => void loadDrafts()}
                  onNewSubmission={() => navigate("/submissions/new")}
                  onDeleteDraft={(treaty) => deleteDraft(treaty.id)}
                  onAssign={assignTreatyOwner}
                  submissions={homeRows}
                  query={globalQuery}
                  draftError={draftError}
                />
              )}
              {view === "deal" && <WorkspaceView key={selectedTreaty.id} treaty={selectedTreaty} onOpenIntake={() => navigateWorkflowStep("intake")} />}
              {view === "reconciliation" && (
                <ExposureReconstructionView
                  key={selectedTreaty.id}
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
                  key={selectedTreaty.id}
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
              {view === "audit" && <AuditView treaty={selectedTreaty} events={auditLog} intakeTimeline={homeRows.find(row => row.id === selectedTreaty.id)?.intakeTimeline} />}
              {view === "governance" && (
                <ModelRiskView treaty={selectedTreaty} user={currentUser} />
              )}
              </>}
            </>
          )}
        </div>
        <footer className="app-footer">
          <strong>Atlas Workbench</strong>
          <span>© 2026 Microsoft Corp.</span>
        </footer>
      </main>
      {sidebarOpen && <button className="sidebar-scrim" onClick={() => setSidebarOpen(false)} aria-label={t("Close navigation")} />}
      {workflowReady && bindOpen && <BindModal treaty={selectedTreaty} user={currentUser} onClose={() => setBindOpen(false)} />}
      {brokerQuerySubmissionId && <BrokerQueryDialog
        key={brokerQuerySubmissionId}
        submissionId={brokerQuerySubmissionId}
        onClose={() => setBrokerQuerySubmissionId(undefined)}
      />}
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
