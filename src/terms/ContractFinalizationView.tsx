import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  Save,
  X,
} from "lucide-react";
import type { DemoUser, TreatySubmission } from "../domain";
import { exportContractWord } from "./contractExport";
import { termsService } from "./termsService";
import {
  termsEscalationKey,
  type TermsDraft,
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

export function ContractFinalizationView({
  treaty,
  user,
  onBackToTerms,
}: {
  treaty: TreatySubmission;
  user: DemoUser;
  onBackToTerms: () => void;
}) {
  const [draft, setDraft] = useState<TermsDraft | null>(null);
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
      setDraft(await termsService.getDraft(treaty.id));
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
    const approved = new Set(
      draft.approvals
        .filter((approval) => approval.kind === "ESCALATION")
        .map((approval) => approval.escalationKey),
    );
    return draft.escalations.filter(
      (escalation) => !approved.has(termsEscalationKey(escalation)),
    );
  }, [draft]);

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
      setDraft(updated);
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
    return <section className="panel contract-empty"><AlertTriangle /><h2>No contract is available</h2><p>Complete Terms Drafting first.</p></section>;
  }
  if (unresolved.length > 0) {
    return (
      <section className="panel contract-empty">
        <AlertTriangle />
        <h2>Underwriter sign-off is required</h2>
        <p>Resolve {unresolved.length} Terms Drafting escalation before finalizing the contract.</p>
        <button className="button primary" onClick={onBackToTerms}>Return to Terms Drafting</button>
      </section>
    );
  }

  return (
    <>
      <div className="section-header">
        <div>
          <span className="eyebrow">{treaty.id} / Contract Finalization</span>
          <h1>Final contract</h1>
          <p>Review and edit each HTML section. Word export always uses the latest saved version.</p>
        </div>
        <div className="terms-header-actions">
          <span className="contract-saved"><CheckCircle2 size={16} /> Draft v{draft.draftVersion} saved</span>
          <button
            className="button primary"
            onClick={() => void exportWord()}
            disabled={exporting}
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
      <article className="panel contract-preview" aria-label="Final contract HTML preview">
        <header>
          <span>HTML preview</span>
          <h2>Contract Wording</h2>
          <p>{draft.treatyId} · UMR {draft.umr} · Prepared for {user.name}</p>
        </header>
        <section>
          <h3>Layers and premium</h3>
          <table>
            <thead><tr><th>Layer</th><th>Limit / attachment</th><th>Agreed ROL</th><th>Deposit premium</th></tr></thead>
            <tbody>
              {draft.layers.map((layer) => (
                <tr key={layer.layer}>
                  <td>{layer.layer}</td>
                  <td>{money(layer.limit)} xs {money(layer.attachment)}</td>
                  <td>{rate(layer.agreedRateOnLine)}</td>
                  <td>{money(layer.depositPremium)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p><strong>Total deposit premium:</strong> {money(draft.premium.depositPremiumTotal)}</p>
        </section>
        {draft.clauses.map((clause, index) => (
          <section className="contract-section" key={clause.clauseId}>
            <div className="contract-section-heading">
              <div><small>{clause.clauseId} v{clause.version}</small><h3>{index + 1}. {clause.title}</h3></div>
              <button className="button secondary" onClick={() => beginClauseEdit(clause.clauseId)}><Edit3 size={14} /> Edit section</button>
            </div>
            <p>{clause.text}</p>
          </section>
        ))}
        <section>
          <h3>Subjectivities</h3>
          {draft.subjectivities.map((subjectivity, index) => (
            <div className="contract-subjectivity" key={subjectivity.source}>
              <p>{index + 1}. {subjectivity.text}</p>
              <button className="button secondary" onClick={() => beginSubjectivityEdit(subjectivity.source)}><Edit3 size={14} /> Edit</button>
            </div>
          ))}
        </section>
      </article>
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
    </>
  );
}
