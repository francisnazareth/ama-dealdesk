import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Printer,
  RefreshCw,
  Save,
  X,
} from "lucide-react";
import type { DemoUser, TreatySubmission } from "../domain";
import { bindService } from "../bind/bindService";
import type { BindContext, QuotePreview } from "../bind/types";
import { QuoteReleaseDialog } from "../bind/QuoteReleaseDialog";
import { FirmOrderDialog } from "../bind/FirmOrderDialog";
import { exportContractWord } from "./contractExport";
import { ContractDocument } from "./ContractDocument";
import { contractFieldDefinitions, contractFieldValues, contractSections } from "./contractFields";
import { termsService } from "./termsService";
import {
  type ContractPreviewData,
  type ContractFields,
  type ContractFieldName,
  type ContractSection,
} from "./types";

type SectionEditor = { kind: "clause"; id: string } |
  { kind: "subjectivity"; index: number } | { kind: "details"; section: ContractSection };

export function ContractFinalizationView({
  treaty,
  user,
  onBackToTerms,
  readOnly = false,
}: {
  treaty: TreatySubmission;
  user: DemoUser;
  onBackToTerms: () => void;
  readOnly?: boolean;
}) {
  const [preview, setPreview] = useState<ContractPreviewData | null>(null);
  const draft = preview?.draft ?? null;
  const [mode, setMode] = useState<"document" | "edit">("document");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<SectionEditor | null>(null);
  const [fieldValues, setFieldValues] = useState<ContractFields>({});
  const [shareLetterhead, setShareLetterhead] = useState(true);
  const [pendingDefaults, setPendingDefaults] = useState<{ draftId: string; reason: string } | null>(null);
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [defaultsSaved, setDefaultsSaved] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [reason, setReason] = useState("Updated final contract wording.");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportedVersion, setExportedVersion] = useState("");
  const [binding, setBinding] = useState<BindContext | null>(null);
  const [bindError, setBindError] = useState("");
  const [bindingBusy, setBindingBusy] = useState(false);
  const [quotePreview, setQuotePreview] = useState<QuotePreview | null>(null);
  const [firmOrderOpen, setFirmOrderOpen] = useState(false);
  const bindInFlight = useRef(false);
  const showBindSteps = import.meta.env.SHOW_BIND_STEPS === "true";
  const loadBinding = useCallback(async (reference: string, document: ContractPreviewData) => {
    try {
      const context = await bindService.context(reference);
      setBinding(context);
      setPreview({ ...document, ...(context.participation ? { participation: context.participation } : {}) });
      setBindError("");
    } catch (failure) {
      setBinding(null);
      setBindError(failure instanceof Error ? failure.message : "The bind controls could not be loaded.");
    }
  }, []);

  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError("");
    try {
      const next = await termsService.getPreview(treaty.id);
      setPreview(next);
      if (next) await loadBinding(treaty.id, next);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "The final contract could not be loaded.",
      );
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [treaty.id, loadBinding]);

  useEffect(() => {
    void load();
  }, [load]);

  const unresolved = useMemo(() => {
    if (!draft) return [];
    return preview?.reviews.filter(item => item.open) ?? [];
  }, [draft, preview]);

  const beginClauseEdit = (clauseId: string) => {
    const clause = draft?.clauses.find((item) => item.clauseId === clauseId);
    if (!clause) return;
    setEditing({ kind: "clause", id: clauseId });
    setReason("");
    setTitle(clause.title);
    setText(clause.text);
  };

  const beginSubjectivityEdit = (index: number) => {
    const subjectivity = draft?.subjectivities[index];
    if (!subjectivity) return;
    setEditing({ kind: "subjectivity", index });
    setReason("");
    setTitle("");
    setText(subjectivity.text);
  };

  const beginSectionEdit = (section: ContractSection) => {
    if (!preview) return;
    if (section === "law") {
      const law = preview.clauses.find(clause => clause.group === "law");
      if (law) { beginClauseEdit(law.clauseId); return; }
    }
    setEditing({ kind: "details", section });
    setFieldValues(contractFieldValues(preview));
    setReason("");
    setShareLetterhead(true);
  };
  const sectionFields = editing?.kind === "details"
    ? contractFieldDefinitions.filter(field => field.section === editing.section &&
      !(field.id === "leadFollow" && binding?.participation) &&
      !(field.id === "ultimateNetLoss" && preview?.clauses.some(clause => /ultimate net loss/i.test(clause.title))) &&
      !(field.id === "lossOccurrence" && preview?.clauses.some(clause => /loss occurrence|hours clause/i.test(clause.title)))) : [];
  const originalValues = preview ? contractFieldValues(preview) : null;
  const changedDetails = sectionFields.some(field =>
    (fieldValues[field.id] ?? "").trim() !== originalValues?.[field.id].trim());
  const canSave = reason.trim() && (editing?.kind === "details"
    ? changedDetails : text.trim() && (editing?.kind !== "clause" || title.trim()));
  const changeField = (field: ContractFieldName, value: string) => {
    setFieldValues(previous => ({ ...previous, [field]: value }));
  };

  const saveDefaults = async (input: { draftId: string; reason: string }) => {
    setSavingDefaults(true);
    setError("");
    try {
      await termsService.saveLetterheadDefaults(input.draftId, input.reason);
      setPendingDefaults(null);
      setDefaultsSaved(true);
    } catch (saveError) {
      setError(`The contract was saved, but organisation defaults were not updated. ${
        saveError instanceof Error ? saveError.message : "The defaults request failed."
      } Use Retry letterhead defaults.`);
    } finally {
      setSavingDefaults(false);
    }
  };

  const saveSection = async () => {
    if (!draft || !editing || !canSave) return;
    setSaving(true);
    setError("");
    try {
      const fields: ContractFields = {};
      if (editing.kind === "details") {
        for (const field of sectionFields) {
          const value = (fieldValues[field.id] ?? "").trim();
          if (editing.section === "letterhead" || value !== originalValues?.[field.id].trim()) {
            fields[field.id] = value;
          }
        }
      }
      const updated = await termsService.saveContent(draft.id, {
        clauses: draft.clauses.map((clause) => ({
          clauseId: clause.clauseId,
          title: editing.kind === "clause" && clause.clauseId === editing.id
            ? title.trim()
            : clause.title,
          text: editing.kind === "clause" && clause.clauseId === editing.id
            ? text.trim()
            : clause.text,
        })),
        subjectivities: draft.subjectivities.map((subjectivity, index) => ({
          source: subjectivity.source,
          text:
            editing.kind === "subjectivity" && index === editing.index
              ? text.trim()
              : subjectivity.text,
        })),
        ...(editing.kind === "details" ? { contractFields: fields } : {}),
        reason: reason.trim(),
      });
      const next = await termsService.getPreview(updated.id);
      if (!next) throw new Error("The edit was saved, but the updated preview is unavailable. Refresh before editing again.");
      setPreview(next);
      setEditing(null);
      await loadBinding(updated.id, next);
      if (editing.kind === "details" && editing.section === "letterhead" && shareLetterhead) {
        const defaults = { draftId: updated.id, reason: reason.trim() };
        setPendingDefaults(defaults);
        setDefaultsSaved(false);
        await saveDefaults(defaults);
      }
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "The contract section could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  const performBindAction = async (action: "approval" | "quote" | "firm-order" | "bind" | "replace" | "reset", clauseId?: string) => {
    if (!draft || bindInFlight.current || !binding) return;
    if (action === "reset" && !window.confirm("Reset pricing decisions to undecided, restore the original Legal referral and void pending quote approvals? Audit history and existing Outlook drafts are not deleted.")) return;
    if (!showBindSteps && (action === "firm-order" || action === "bind")) return;
    if (action === "firm-order") { setFirmOrderOpen(true); return; }
    bindInFlight.current = true;
    setBindingBusy(true);
    setBindError("");
    try {
      if (action === "replace" && clauseId) await bindService.replace(draft.id, clauseId);
      else if (action === "reset") await bindService.reset(draft.id);
      else {
        if (binding.readinessError) throw new Error(binding.readinessError);
        if (!binding.termsHash) throw new Error("Refresh and confirm programme participation before proceeding.");
        if (action === "quote") {
          setQuotePreview(await bindService.quotePreview(draft.id, binding.termsHash));
          await load(false);
          return;
        }
        if (action === "approval") await bindService.request(draft.id, binding.termsHash);
        else await bindService.bind(draft.id, binding.termsHash);
      }
      setMode("document");
      setEditing(null);
      await load();
    } catch (failure) {
      await load(false);
      setBindError(failure instanceof Error ? failure.message : "The quote action could not be saved.");
    } finally { bindInFlight.current = false; setBindingBusy(false); }
  };
  const bound = preview?.binding?.status === "BOUND";
  const quoted = ["QUOTE_RELEASED", "FIRM_ORDER_RECEIVED"].includes(binding?.state?.status ?? "");
  const canEdit = !readOnly && !bound && draft?.status !== "RELEASED" && Boolean(binding?.canRequest) && !bindingBusy;
  const bindMoney = (value: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(value);

  const exportWord = async () => {
    if (!draft || !preview) return;
    setExporting(true);
    setError("");
    try {
      await exportContractWord(preview);
      setExportedVersion(draft.draftVersion);
    } catch (exportError) {
      setError(
        exportError instanceof Error
          ? exportError.message
          : "The Word document could not be generated.",
      );
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return <section className="panel contract-empty"><FileText /><h2>Loading final contract…</h2></section>;
  }
  if (!draft) {
    return <section className="panel contract-empty"><AlertTriangle /><h2>No contract is available</h2>
      {error ? <p role="alert">{error}</p> : <p>Complete Terms Drafting first.</p>}
      <button className="button secondary" onClick={() => void load()}>Retry</button>
    </section>;
  }
  return (
    <div className={`contract-workspace contract-${mode}-mode`}>
      <div className="section-header">
        <div>
          <span className="eyebrow">{treaty.id} / Contract Finalization</span>
          <div className="contract-heading">
            <h1>{bound ? "Bound contract" : quoted ? "Quoted contract" : "Contract draft"}</h1>
            <span className="contract-saved"><CheckCircle2 size={16} /> Draft v{draft.draftVersion} saved</span>
          </div>
          <p>Prepared for {user.name} · Senior review approves the quote only. The underwriter releases the quote, records the firm order and binds. Agents never quote or bind.</p>
        </div>
        <div className="terms-header-actions">
          <div className="contract-view-toggle" role="group" aria-label="Contract view">
            <button type="button" className="button secondary" aria-pressed={mode === "document"} onClick={() => { setEditing(null); setMode("document"); }}>Document</button>
            <button type="button" className="button secondary" aria-pressed={mode === "edit"} disabled={!canEdit} onClick={() => setMode("edit")}>Edit</button>
          </div>
          <div className="contract-export-actions" role="group" aria-label="Contract exports">
            <button type="button" className="button secondary" title="Print or save as PDF" onClick={() => window.print()}><Printer size={15} /> PDF</button>
            <button
              type="button"
              className="button primary"
              onClick={() => void exportWord()}
              disabled={exporting || unresolved.length > 0}
              title={unresolved.length ? "Resolve outstanding approvals before exporting the final Word document." : undefined}
            >
              <Download size={15} /> {exporting ? "Generating Word…" : "Word"}
            </button>
          </div>
          <button type="button" className="button secondary" onClick={onBackToTerms}>Back to Terms Drafting</button>
          <button type="button" className="button secondary" aria-label="Refresh contract" title="Refresh contract"
            disabled={saving || exporting || bindingBusy || savingDefaults} onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" />
          </button>
          {exportedVersion && (
            <span className="contract-exported" role="status">
              Word export created from draft v{exportedVersion}
            </span>
          )}
        </div>
      </div>
      {error && <div className="inline-error"><AlertTriangle size={16} /> {error}</div>}
      {bindError && <div className="inline-error" role="alert">
        <span>{bindError}</span>
        <button className="button secondary" disabled={bindingBusy || saving} onClick={() => void load()}>Retry bind controls</button>
      </div>}
      {binding?.readinessError && <p className="inline-error" role="alert">Binding blocked: {binding.readinessError}</p>}
      {binding?.state?.status === "PENDING_FOUR_EYES" && <section className="bind-banner bind-pending" role="status">
        <strong>Pending four-eyes approval – {binding.assignedApprover.displayName} (Senior Underwriter)</strong>
        <ul>{binding.approval?.breaches.map((item, index) => <li key={index}>{item.message}</li>)}</ul>
        <p>Editing these terms voids this approval request. A new quote approval request will be required.</p>
      </section>}
      {preview?.fourEyesApproved && binding?.state?.decision?.action === "APPROVE" && <section className="bind-banner bind-approved" role="status">
        <strong>Four-eyes approved by {binding.state.decision.decidedBy.displayName}
          {" · "}{new Date(binding.state.decision.decidedAt).toLocaleString()}</strong>
      </section>}
      {bound && binding?.state?.boundBy && <section className="bind-banner bind-approved" role="status">
        <strong>Bound by {binding.state.boundBy.displayName} · {new Date(binding.state.boundAt!).toLocaleString()}</strong>
      </section>}
      {binding?.state?.decision?.action === "REJECT" && <section className="bind-banner bind-rejected" role="status">
        <strong>Rejected by {binding.state.decision.decidedBy.displayName}: {binding.state.decision.comment}</strong>
      </section>}
      {binding && binding.referrals.length > 0 && <section className="bind-banner bind-pending" aria-label="Open Legal referrals">
        {binding.referrals.map(referral => {
          const clause = preview?.clauses.find(item => item.clauseId === referral.clauseId);
          return <div key={referral.key}><strong>Open Legal referral: {referral.clauseId}</strong>
            {!readOnly && binding.canRequest && clause?.houseStandardEquivalent &&
              <button className="button secondary" disabled={bindingBusy || saving}
                onClick={() => void performBindAction("replace", referral.clauseId)}>
                Replace with house standard {clause.houseStandardEquivalent} v{clause.houseStandardVersion}
              </button>}
          </div>;
        })}
        <p>Legal must be clear before delegated authority is checked. A Senior Underwriter cannot approve Legal referrals.</p>
      </section>}
      {unresolved.length > 0 && <div className="contract-review-notice" role="status">
        <strong>Final Word export is locked pending approval.</strong>
        <ul>{unresolved.map(item => <li key={item.key}>{item.layer ?? item.clauseId ?? item.parameter ?? item.rule}: {item.status}</li>)}</ul>
        <p>These items are also marked in the document and Appendix A. Use PDF for draft review.</p>
        <p>The underwriter signs off wording when requesting quote approval or releasing a quote within authority. Non-standard wording still requires Legal clearance.</p>
      </div>}
      {defaultsSaved && <p role="status">Organisation letterhead defaults saved for future contracts.</p>}
      {pendingDefaults && <button className="button secondary" disabled={savingDefaults || saving}
        onClick={() => void saveDefaults(pendingDefaults)}>Retry letterhead defaults</button>}
      <div className="contract-document-background">
        {preview && <ContractDocument data={preview} referenceId={treaty.id} editable={mode === "edit" && canEdit} onEditClause={beginClauseEdit} onEditSubjectivity={beginSubjectivityEdit} onEditSection={beginSectionEdit} />}
      </div>
      <footer className="contract-bind-footer">
        <div>{binding?.metrics ? <strong>Our line {(binding.metrics.ourLinePct * 100).toLocaleString("en-GB", { maximumFractionDigits: 2 })}%
          {" · "}Exposure {bindMoney(binding.metrics.exposureEur)}{" · "}Premium share {bindMoney(binding.metrics.premiumShareEur)}</strong>
          : <strong>Binding checks need attention. Resolve the validation error above before binding.</strong>}
          {binding?.participationRequired && <p>Confirm the saved programme participation in Pricing before binding.</p>}
          {binding && binding.referrals.length > 0 && <p>Open Legal referral: {binding.referrals.map(item => item.clauseId).join(", ")}</p>}
          {binding && binding.state?.status !== "PENDING_FOUR_EYES" && binding.breaches.length > 0 &&
            <ul>{binding.breaches.map((item, index) => <li key={index}>{item.message}</li>)}</ul>}
        </div>
        {binding?.canReset && <button className="button secondary" disabled={bindingBusy || saving} onClick={() => void performBindAction("reset")}>Reset demo treaty</button>}
        {!showBindSteps && ["QUOTE_RELEASED", "FIRM_ORDER_RECEIVED"].includes(binding?.state?.status ?? "") ? <p role="status">
          Demo complete. {binding?.state?.quoteRelease?.channel === "clipboard"
            ? "The quote has been copied for review and sending to the broker."
            : "The quote has been prepared for the broker; review and send the draft in Outlook."}
        </p> : (!binding?.precheck.action || !["firm-order", "bind"].includes(binding.precheck.action) || showBindSteps) && <div>
          {binding?.precheck.reason && <p>{binding.precheck.reason}</p>}
          <button className="button primary" disabled={!binding || readOnly || !binding.canRequest || bindingBusy || saving || !binding.metrics ||
          Boolean(binding.readinessError) || !binding.termsHash ||
          binding.participationRequired || binding.referrals.length > 0 || binding.state?.status === "PENDING_FOUR_EYES" || bound || binding.precheck.disabled}
          onClick={() => binding?.precheck.action && void performBindAction(binding.precheck.action)}>
            {bindingBusy ? "Saving..." : binding?.precheck.label ?? "Quote checks unavailable"}</button>
        </div>}
      </footer>
      {quotePreview && <QuoteReleaseDialog draftId={draft.id} preview={quotePreview} onClose={() => setQuotePreview(null)}
        onReleased={() => load(false)} />}
      {showBindSteps && firmOrderOpen && binding?.metrics && binding.termsHash && <FirmOrderDialog draftId={draft.id}
        termsHash={binding.termsHash} metrics={binding.metrics} onClose={() => setFirmOrderOpen(false)} onRecorded={() => load(false)} />}
      {editing && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal contract-edit-modal" role="dialog" aria-modal="true" aria-labelledby="contract-edit-title">
            <span className="eyebrow">Section editor</span>
            <h2 id="contract-edit-title">{editing.kind === "details" ? contractSections[editing.section] : "Edit contract section"}</h2>
            {editing.kind === "details" ? <>
              <p>Fill in the contract details below. Empty fields retain source data or TBC placeholders. Every save creates an audited draft version and reopens the relevant approvals.</p>
              {sectionFields.map(field => <label key={field.id}>{field.label}
                {field.multiline
                  ? <textarea className="contract-detail-input" value={fieldValues[field.id] ?? ""} maxLength={20000} onChange={event => changeField(field.id, event.target.value)} />
                  : <input value={fieldValues[field.id] ?? ""} maxLength={20000} onChange={event => changeField(field.id, event.target.value)} />}
              </label>)}
              {editing.section === "letterhead" && <label className="contract-share-letterhead">
                <input type="checkbox" checked={shareLetterhead} onChange={event => setShareLetterhead(event.target.checked)} />
                Also use this letterhead as the organisation default for future contracts
              </label>}
            </> : <>
            {editing.kind === "clause" && (
              <label>Section title<input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
            )}
            <label>Section content<textarea value={text} onChange={(event) => setText(event.target.value)} /></label>
            </>}
            <label>Reason for edit<input value={reason} onChange={(event) => setReason(event.target.value)} /></label>
            <div className="modal-actions">
              <button className="button secondary" onClick={() => setEditing(null)} disabled={saving}><X size={14} /> Cancel</button>
              <button className="button primary" onClick={() => void saveSection()} disabled={saving || !canSave}><Save size={14} /> {saving ? "Saving..." : "Save section"}</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
