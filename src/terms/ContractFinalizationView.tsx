import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Printer,
  Save,
  X,
} from "lucide-react";
import type { DemoUser, TreatySubmission } from "../domain";
import { exportContractWord } from "./contractExport";
import { ContractDocument } from "./ContractDocument";
import { termsService } from "./termsService";
import {
  type ContractPreviewData,
} from "./types";

export function ContractFinalizationView({
  treaty,
  user,
  onBackToTerms,
}: {
  treaty: TreatySubmission;
  user: DemoUser;
  onBackToTerms: () => void;
}) {
  const [preview, setPreview] = useState<ContractPreviewData | null>(null);
  const draft = preview?.draft ?? null;
  const [mode, setMode] = useState<"document" | "edit">("document");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [reason, setReason] = useState("Updated final contract wording.");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportedVersion, setExportedVersion] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setPreview(await termsService.getPreview(treaty.id));
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "The final contract could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, [treaty.id]);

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
    setEditing(`clause:${clauseId}`);
    setTitle(clause.title);
    setText(clause.text);
  };

  const beginSubjectivityEdit = (source: string) => {
    const subjectivity = draft?.subjectivities.find(
      (item) => item.source === source,
    );
    if (!subjectivity) return;
    setEditing(`subjectivity:${source}`);
    setTitle("");
    setText(subjectivity.text);
  };

  const saveSection = async () => {
    if (!draft || !editing || !text.trim() || !reason.trim()) return;
    setSaving(true);
    setError("");
    try {
      const [kind, key] = editing.split(":", 2);
      const updated = await termsService.saveContent(draft.id, {
        clauses: draft.clauses.map((clause) => ({
          clauseId: clause.clauseId,
          title: kind === "clause" && clause.clauseId === key
            ? title.trim()
            : clause.title,
          text: kind === "clause" && clause.clauseId === key
            ? text.trim()
            : clause.text,
        })),
        subjectivities: draft.subjectivities.map((subjectivity) => ({
          source: subjectivity.source,
          text:
            kind === "subjectivity" && subjectivity.source === key
              ? text.trim()
              : subjectivity.text,
        })),
        reason: reason.trim(),
      });
      const next = await termsService.getPreview(updated.id);
      if (!next) throw new Error("The edit was saved, but the updated preview is unavailable. Refresh before editing again.");
      setPreview(next);
      setEditing(null);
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

  const exportWord = async () => {
    if (!draft) return;
    setExporting(true);
    setError("");
    try {
      await exportContractWord(draft);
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
          <h1>Contract draft</h1>
          <p>Prepared for {user.name} · Preview saved wording; approval and signature remain separate.</p>
        </div>
        <div className="terms-header-actions">
          <span className="contract-saved"><CheckCircle2 size={16} /> Draft v{draft.draftVersion} saved</span>
          <div className="contract-view-toggle" role="group" aria-label="Contract view">
            <button type="button" className="button secondary" aria-pressed={mode === "document"} onClick={() => { setEditing(null); setMode("document"); }}>Document</button>
            <button type="button" className="button secondary" aria-pressed={mode === "edit"} disabled={draft.status === "RELEASED"} onClick={() => setMode("edit")}>Edit</button>
          </div>
          <button type="button" className="button secondary" onClick={() => window.print()}><Printer size={15} /> Print / Save as PDF</button>
          <button type="button" className="button secondary" onClick={onBackToTerms}>Return to Terms Drafting</button>
          <button
            className="button primary"
            onClick={() => void exportWord()}
            disabled={exporting || unresolved.length > 0}
            title={unresolved.length ? "Resolve outstanding approvals before exporting the final Word document." : undefined}
          >
            <Download size={15} /> {exporting ? "Generating Word…" : "Export Word"}
          </button>
          {exportedVersion && (
            <span className="contract-exported" role="status">
              Word export created from draft v{exportedVersion}
            </span>
          )}
        </div>
      </div>
      {error && <div className="inline-error"><AlertTriangle size={16} /> {error}</div>}
      {unresolved.length > 0 && <p className="contract-review-notice" role="status">{unresolved.length} outstanding approval items are marked in the draft and listed in Appendix A. This is not a released contract.</p>}
      <div className="contract-document-background">
        {preview && <ContractDocument data={preview} editable={mode === "edit"} onEditClause={beginClauseEdit} onEditSubjectivity={beginSubjectivityEdit} />}
      </div>
      {editing && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal contract-edit-modal" role="dialog" aria-modal="true" aria-labelledby="contract-edit-title">
            <span className="eyebrow">Section editor</span>
            <h2 id="contract-edit-title">Edit contract section</h2>
            {editing.startsWith("clause:") && (
              <label>Section title<input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
            )}
            <label>Section content<textarea value={text} onChange={(event) => setText(event.target.value)} /></label>
            <label>Reason for edit<input value={reason} onChange={(event) => setReason(event.target.value)} /></label>
            <div className="modal-actions">
              <button className="button secondary" onClick={() => setEditing(null)} disabled={saving}><X size={14} /> Cancel</button>
              <button className="button primary" onClick={() => void saveSection()} disabled={saving || !text.trim() || !reason.trim()}><Save size={14} /> Save section</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
