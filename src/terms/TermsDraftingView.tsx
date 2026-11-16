import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  History,
  RefreshCcw,
  Scale,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import type { DemoUser, TreatySubmission } from "../domain";
import { governanceService } from "../governance/governanceService";
import type { GovernanceState } from "../governance/types";
import { termsService } from "./termsService";
import {
  termsEscalationKey,
  type TermsDraft,
  type TermsEscalation,
} from "./types";

function money(value: number) {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "EUR",
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(value);
}

function rate(value: number) {
  return `${(value * 100).toFixed(2)}%`;
}

function clauseBadge(source: string, escalated: boolean) {
  if (escalated) return "Non-standard · escalated";
  if (source === "mandatory_added") return "Added · mandatory";
  if (source === "replacement") return "Replaced";
  return "From slip";
}

function ratioTone(value: number) {
  if (value >= 1) return "good";
  if (value >= 0.95) return "medium";
  return "bad";
}

export function TermsDraftingView({
  treaty,
  user,
  onReadyForContract,
}: {
  treaty: TreatySubmission;
  user: DemoUser;
  onReadyForContract?: () => void;
}) {
  const [draft, setDraft] = useState<TermsDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<TermsEscalation | null>(null);
  const [action, setAction] = useState<"APPROVE" | "REJECT">("APPROVE");
  const [reason, setReason] = useState("");
  const [alternative, setAlternative] = useState("");
  const [rateOnLine, setRateOnLine] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [governance, setGovernance] = useState<GovernanceState | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [nextDraft, nextGovernance] = await Promise.all([
        termsService.getDraft(treaty.id),
        governanceService.getState(treaty.id),
      ]);
      setDraft(nextDraft);
      setGovernance(nextGovernance);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Terms could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [treaty.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (loading || error || draft) return;
    const timer = window.setTimeout(() => void load(), 3000);
    return () => window.clearTimeout(timer);
  }, [loading, error, draft, load]);

  const approvalKeys = useMemo(
    () =>
      new Set(
        draft?.approvals
          .filter((approval) => approval.kind === "ESCALATION")
          .map((approval) => approval.escalationKey) ?? [],
      ),
    [draft],
  );
  const unresolved =
    draft?.escalations.filter(
      (escalation) => !approvalKeys.has(termsEscalationKey(escalation)),
    ) ?? [];
  const escalatedClauses = new Set(
    draft?.escalations.map((escalation) => escalation.clauseId).filter(Boolean) ?? [],
  );
  const isSenior = user.role === "Underwriting Manager";

  const submitResolution = async () => {
    if (!draft || !selected || !reason.trim()) return;
    setSubmitting(true);
    setError("");
    try {
      const updated = await termsService.resolveEscalation(
        draft.id,
        termsEscalationKey(selected),
        {
          action,
          reason: reason.trim(),
          alternativeClauseId:
            action === "REJECT" && selected.rule === "non_standard_clause"
              ? alternative || selected.standardAlternative
              : undefined,
          rateOnLine:
            action === "REJECT" &&
            selected.rule === "rate_below_technical_authority"
              ? Number(rateOnLine)
              : undefined,
        },
      );
      setDraft(updated);
      setSelected(null);
      setAction("APPROVE");
      setReason("");
      setAlternative("");
      setRateOnLine("");
      if (updated.status === "READY_FOR_RELEASE") {
        onReadyForContract?.();
      }
    } catch (resolutionError) {
      setError(
        resolutionError instanceof Error
          ? resolutionError.message
          : "The escalation decision could not be saved.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const release = async () => {
    if (!draft) return;
    setSubmitting(true);
    setError("");
    try {
      setDraft(await termsService.release(draft.id));
      setGovernance(await governanceService.getState(treaty.id));
    } catch (releaseError) {
      setError(releaseError instanceof Error ? releaseError.message : "Terms could not be released.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="terms-workspace">
      <div className="section-header">
        <div>
          <span className="eyebrow">{treaty.id} / Terms Drafting Agent · L3</span>
          <h1>Terms & wording</h1>
          <p>Deterministic wording assembled only from the approved clause library. Release never sends anything to the broker.</p>
        </div>
        <div className="terms-header-actions">
          {draft && <button className="button secondary" onClick={onReadyForContract}><FileCheck2 size={15} /> Preview contract</button>}
          <button className="button secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCcw size={15} /> Refresh
          </button>
          {draft?.status === "READY_FOR_RELEASE" && (
            <button
              className="button secondary"
              onClick={onReadyForContract}
            >
              <FileCheck2 size={15} /> Finalize contract
            </button>
          )}
          {draft?.status === "READY_FOR_RELEASE" && (
            <button
              className="button primary"
              onClick={() => void release()}
              disabled={submitting || governance?.status !== "GREEN"}
              title={
                governance?.status !== "GREEN"
                  ? "Release requires GREEN Model Governance status."
                  : undefined
              }
            >
              <FileCheck2 size={15} /> Release to broker
            </button>
          )}
        </div>
      </div>
      {error && <div className="inline-error"><AlertTriangle size={16} /> {error}</div>}
      {governance && governance.status !== "GREEN" && (
        <section className={`terms-governance-block terms-governance-${governance.status.toLowerCase()}`}>
          <ShieldAlert />
          <div>
            <strong>
              {governance.status === "RED"
                ? "Release blocked · governance HOLD"
                : "Release needs governance attention"}
            </strong>
            <p>
              {governance.openFindings
                .map((finding) => `${finding.policyId}: ${finding.message}`)
                .join(" · ")}
            </p>
          </div>
        </section>
      )}
      {loading && <section className="panel terms-empty"><Scale /><h2>Loading terms draft…</h2></section>}
      {!loading && !draft && (
        <section className="panel terms-empty">
          <Scale />
          <h2>No terms draft yet</h2>
          <p>Terms Drafting starts only after every pricing layer has an underwriter decision.</p>
        </section>
      )}
      {draft && (
        <>
          <section className={`terms-status-banner terms-status-${draft.status.toLowerCase()}`}>
            {draft.status === "RELEASED" ? <CheckCircle2 /> : <AlertTriangle />}
            <div>
              <strong>{draft.status.replaceAll("_", " ")}</strong>
              <p>Draft v{draft.draftVersion} · clause library {draft.clauseLibraryVersion} · rules {draft.draftingRulesVersion}</p>
            </div>
            <div className="terms-status-counts">
              <span><b>{unresolved.length}</b> escalations</span>
              <span><b>{draft.automaticActions.length}</b> automatic actions</span>
              <span><b>{draft.notifications.length}</b> notifications</span>
            </div>
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div><span className="eyebrow">Pricing decisions</span><h2>Layers and premiums</h2></div>
              <strong>{money(draft.premium.depositPremiumTotal)} deposit · {money(draft.premium.minimumAndDeposit)} M&D</strong>
            </div>
            <div className="terms-layer-table">
              <div className="terms-layer-row terms-layer-head">
                <span>Layer</span><span>Slip ROL</span><span>Agreed ROL</span><span>Technical ROL</span><span>Agreed / technical</span><span>Deposit premium</span>
              </div>
              {draft.layers.map((layer) => (
                <div className="terms-layer-row" key={layer.layer}>
                  <strong>{layer.layer}</strong>
                  <span>{rate(layer.slipRateOnLine)}</span>
                  <span>{rate(layer.agreedRateOnLine)}</span>
                  <span>{rate(layer.technicalRateOnLine)}</span>
                  <span className={`terms-ratio terms-ratio-${ratioTone(layer.agreedToTechnicalRatio)}`}>
                    {(layer.agreedToTechnicalRatio * 100).toFixed(2)}%
                  </span>
                  <strong>{money(layer.depositPremium)}</strong>
                </div>
              ))}
            </div>
          </section>

          <div className="terms-agent-grid">
            <section className="panel">
              <div className="panel-heading"><div><span className="eyebrow">Approved wording</span><h2>Clause selection</h2></div><span>{draft.clauses.length} clauses</span></div>
              <div className="terms-clause-list">
                {draft.clauses.map((clause) => {
                  const escalated = escalatedClauses.has(clause.clauseId);
                  return (
                    <article key={clause.clauseId}>
                      <div><strong>{clause.clauseId} v{clause.version}</strong><span className={`terms-clause-badge ${escalated ? "bad" : clause.source}`}>{clauseBadge(clause.source, escalated)}</span></div>
                      <h3>{clause.title}</h3>
                      <p>{clause.text}</p>
                    </article>
                  );
                })}
              </div>
            </section>

            <aside className="terms-side-stack">
              <section className="panel findings-surface">
                <div className="panel-heading"><div><span className="eyebrow">Human gate</span><h2>Escalations</h2></div><Scale size={18} /></div>
                {unresolved.length === 0 && <div className="terms-resolved"><CheckCircle2 /><p>All escalations are resolved.</p></div>}
                {unresolved.map((escalation) => {
                  const seniorRequired = escalation.rule === "rate_below_technical_authority";
                  return (
                    <article className="terms-escalation-card readable-finding-row severity-warning" key={termsEscalationKey(escalation)}>
                      <strong>{escalation.layer ?? escalation.clauseId ?? escalation.rule}</strong>
                      <p>{escalation.requiredAction}</p>
                      {seniorRequired && !isSenior && <small>Approval requires the Underwriting Manager acting as SeniorUnderwriter.</small>}
                      <button className="button secondary full" onClick={() => {
                        setSelected(escalation);
                        setAlternative(escalation.standardAlternative ?? "");
                        setRateOnLine(escalation.agreed ? String(escalation.agreed) : "");
                      }}>Review escalation</button>
                    </article>
                  );
                })}
              </section>
              <section className="panel">
                <div className="panel-heading"><div><span className="eyebrow">Conditions before release</span><h2>Subjectivities</h2></div></div>
                <ol className="terms-subjectivities">
                  {draft.subjectivities.map((subjectivity) => <li key={subjectivity.source}>{subjectivity.text}<small>{subjectivity.source}</small></li>)}
                </ol>
              </section>
              {draft.coverNote && (
                <section className="panel terms-cover-note">
                  <span className="eyebrow"><Sparkles size={14} /> AI cover note</span>
                  <p>{draft.coverNote}</p>
                  <small>Generated from TermsDraft v{draft.draftVersion}; clause wording is deterministic.</small>
                </section>
              )}
              <section className="panel terms-history">
                <span className="eyebrow"><History size={14} /> Version history</span>
                <strong>Draft v{draft.draftVersion}</strong>
                <p>{draft.changesVsSlip.length} deviations from the broker slip</p>
                {draft.supersedesDraftId && <small>Supersedes {draft.supersedesDraftId}</small>}
                {draft.documentHash && <small>Document {draft.documentHash.slice(0, 20)}…</small>}
              </section>
            </aside>
          </div>
        </>
      )}

      {selected && draft && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal terms-resolution-modal" role="dialog" aria-modal="true">
            <span className="eyebrow">Terms escalation</span>
            <h2>{selected.layer ?? selected.clauseId ?? selected.rule}</h2>
            <p>{selected.requiredAction}</p>
            <label>Action<select value={action} onChange={(event) => setAction(event.target.value as "APPROVE" | "REJECT")}><option value="APPROVE">Approve exception</option><option value="REJECT">Reject and revise</option></select></label>
            {action === "REJECT" && selected.rule === "non_standard_clause" && (
              <label>Approved alternative<input value={alternative} onChange={(event) => setAlternative(event.target.value)} /></label>
            )}
            {action === "REJECT" && selected.rule === "rate_below_technical_authority" && (
              <label>Revised rate on line<input type="number" step="0.0001" value={rateOnLine} onChange={(event) => setRateOnLine(event.target.value)} /></label>
            )}
            <label>Reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} /></label>
            {action === "APPROVE" && selected.rule === "rate_below_technical_authority" && !isSenior && (
              <p className="inline-error">Switch to the Underwriting Manager profile to approve this senior referral.</p>
            )}
            {error && <div className="inline-error"><AlertTriangle size={16} /> {error}</div>}
            <div className="modal-actions">
              <button className="button secondary" onClick={() => setSelected(null)}>Cancel</button>
              <button className="button primary" disabled={submitting || !reason.trim() || (action === "APPROVE" && selected.rule === "rate_below_technical_authority" && !isSenior)} onClick={() => void submitResolution()}>
                {submitting ? "Saving…" : "Record decision"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
