import { useEffect, useRef, useState } from "react";
import { Copy, X } from "lucide-react";
import {
  renderBrokerQueryBody,
  type BrokerQueryDraft,
  type BrokerQueryEditedMessage,
  type BrokerQueryOutlookDraft,
} from "../../server/broker-query-template.mjs";
import { brokerQueryClient, BrokerQueryClientError, type BrokerQueryClient } from "./brokerQueryService";
import "./broker-query.css";

const categoryLabels = {
  ask_broker: "Ask broker",
  underwriter_judgement: "Underwriter judgement",
  internal_note: "Internal note",
};

export function BrokerQueryDialog({
  submissionId, onClose, client = brokerQueryClient,
}: { submissionId: string; onClose: () => void; client?: BrokerQueryClient }) {
  const [draft, setDraft] = useState<BrokerQueryDraft>();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [edited, setEdited] = useState(false);
  const [pendingIds, setPendingIds] = useState<string[]>();
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [working, setWorking] = useState(false);
  const [graphReason, setGraphReason] = useState("");
  const [created, setCreated] = useState<BrokerQueryOutlookDraft>();
  const [confirmAnother, setConfirmAnother] = useState(false);
  const createdRef = useRef<BrokerQueryOutlookDraft>();
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  const workingRef = useRef(working);
  closeRef.current = onClose;

  useEffect(() => {
    let active = true;
    client.draft(submissionId).then(result => {
      if (!active) return;
      setDraft(result);
      setSelectedIds(result.issues.map(issue => issue.id));
      setTo(result.template.to);
      setCc(result.template.cc);
      setSubject(result.template.subject);
      setBody(result.body);
      setCreated(result.outlookDraft);
      createdRef.current = result.outlookDraft;
      setGraphReason(result.outlookPending
        ? "An Outlook draft request is in progress or its outcome is unconfirmed. Check your Outlook Drafts folder before creating another draft."
        : result.graph.available ? "" : result.graph.reason);
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : "The broker query could not be prepared.");
    });
    return () => { active = false; };
  }, [client, submissionId]);

  useEffect(() => {
    const previous = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.focus();
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !workingRef.current) closeRef.current();
      if (event.key !== "Tab" || !dialog) return;
      const elements = [...dialog.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
      )];
      const first = elements[0], last = elements.at(-1);
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) {
        event.preventDefault(); first?.focus();
      }
    };
    document.addEventListener("keydown", keyboard);
    return () => {
      document.removeEventListener("keydown", keyboard);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  const regenerate = (ids: string[]) => {
    if (!draft) return;
    setSelectedIds(ids);
    setBody(renderBrokerQueryBody(draft.template, draft.issues, ids));
    setEdited(false);
    setPendingIds(undefined);
    setStatus("");
  };

  const toggle = (id: string) => {
    const ids = selectedIds.includes(id) ? selectedIds.filter(value => value !== id) : [...selectedIds, id];
    if (edited) setPendingIds(ids);
    else regenerate(ids);
  };

  const message = (current: BrokerQueryDraft): BrokerQueryEditedMessage => ({
    to, cc, subject, body, warningsHash: current.warningsHash,
    issueIds: current.issues.filter(issue => issue.category === "ask_broker" && selectedIds.includes(issue.id)).map(issue => issue.id),
  });

  const copy = async () => {
    if (!draft || workingRef.current) return;
    workingRef.current = true;
    setWorking(true); setError(""); setStatus("");
    let copied = false;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable. Use a secure browser context and allow clipboard access.");
      const value = message(draft);
      await navigator.clipboard.writeText([
        `To: ${to}`, ...(cc.trim() ? [`Cc: ${cc}`] : []), `Subject: ${subject}`, "", body,
      ].join("\n"));
      copied = true;
      await client.recordCopy(submissionId, value);
      setStatus("Copied to clipboard.");
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "Clipboard action failed.";
      setError(copied ? `Copied to clipboard, but the audit event could not be recorded: ${reason}` : reason);
    } finally { workingRef.current = false; setWorking(false); }
  };

  const create = async (another = false) => {
    if (!draft || workingRef.current || (createdRef.current && !another) || (another && !created)) return;
    workingRef.current = true;
    setConfirmAnother(false);
    setWorking(true); setError(""); setStatus("");
    try {
      const result = await client.createOutlookDraft(submissionId, {
        ...message(draft), ...(another && created ? { previousDraftId: created.id } : {}),
      });
      createdRef.current = result;
      setCreated(result);
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "The Outlook draft could not be created.";
      setError(reason);
      if (cause instanceof BrokerQueryClientError) {
        if ([401, 403].includes(cause.status) ||
          ["GRAPH_CONNECTION_FAILED", "GRAPH_DRAFT_RESPONSE_INVALID", "GRAPH_DRAFT_FAILED",
            "OUTLOOK_DRAFT_PENDING", "BROKER_QUERY_RECEIPT_FAILED"].includes(cause.code)) setGraphReason(reason);
        if (cause.draft) {
          createdRef.current = cause.draft;
          setCreated(cause.draft);
        }
      }
    } finally { workingRef.current = false; setWorking(false); }
  };

  return (
    <div className="modal-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget && !working) onClose();
    }}>
      <section className="modal broker-query-dialog" ref={dialogRef} tabIndex={-1}
        role="dialog" aria-modal="true" aria-labelledby="broker-query-title" aria-describedby="broker-query-description">
        <header className="broker-query-heading">
          <div>
            <h2 id="broker-query-title">Draft broker query</h2>
            <p id="broker-query-description">Review the issues and edit your query. Atlas never sends email.</p>
          </div>
          <button type="button" className="icon-button" disabled={working} onClick={onClose} aria-label="Close broker query"><X /></button>
        </header>
        {!draft && !error && <p role="status">Consolidating intake warnings...</p>}
        {error && <p className="broker-query-error" role="alert">{error}</p>}
        {draft && <>
          {draft.notice && <p className="broker-query-notice">{draft.notice}</p>}
          {draft.template.dateNotice && <p className="broker-query-notice">{draft.template.dateNotice}</p>}
          <div className="broker-query-columns">
            <aside className="broker-query-issues" aria-label="Grouped intake issues" tabIndex={0}>
              <h3>Intake issues</h3>
              <p>Only "Ask broker" items appear in the email.</p>
              {!draft.issues.length && <p>No intake issues were reported.</p>}
              {draft.issues.map(issue => <div className="broker-query-issue" key={issue.id}>
                <label>
                  <input type="checkbox" checked={selectedIds.includes(issue.id)} disabled={working || Boolean(pendingIds) || confirmAnother}
                    onChange={() => toggle(issue.id)} />
                  <span>{issue.title}<small className={`broker-query-category ${issue.category}`}>{categoryLabels[issue.category]}</small></span>
                </label>
                <details>
                  <summary>{issue.sourceWarningIds.length} source {issue.sourceWarningIds.length === 1 ? "warning" : "warnings"}</summary>
                  <ul>{issue.sourceWarningIds.map(id => {
                    const warning = draft.warnings.find(item => item.id === id);
                    return warning ? <li key={id}><strong>{warning.fileName}</strong>{warning.text}</li> : null;
                  })}</ul>
                </details>
              </div>)}
            </aside>
            <div className="broker-query-email">
              <div className="broker-query-fields">
                <label>To<input value={to} onChange={event => setTo(event.target.value)} disabled={working || confirmAnother} placeholder="broker@example.com" /></label>
                <label>Cc (optional)<input value={cc} onChange={event => setCc(event.target.value)} disabled={working || confirmAnother} /></label>
                <label>Subject<input value={subject} onChange={event => setSubject(event.target.value)} disabled={working || confirmAnother} /></label>
                <label className="broker-query-body">Body<textarea value={body} rows={18} disabled={working || confirmAnother}
                  onChange={event => { setBody(event.target.value); setEdited(true); }} /></label>
              </div>
              {pendingIds && <div className="broker-query-confirm" role="alertdialog" aria-labelledby="broker-query-replace-title" aria-modal="false">
                <strong id="broker-query-replace-title">Replace your edited body?</strong>
                <p>Regenerating the numbered list will replace your manual body edits. To, Cc and Subject are kept.</p>
                <button className="button secondary" onClick={() => regenerate(pendingIds)}>Regenerate body</button>
                <button className="button secondary" onClick={() => setPendingIds(undefined)}>Keep editing</button>
              </div>}
              {graphReason && <p className="broker-query-notice">{graphReason}</p>}
              {created && <p className="broker-query-saved" role="status">
                Draft saved in your Outlook. Changes to this preview do not update the saved draft.
              </p>}
              {confirmAnother && <div className="broker-query-confirm" role="alertdialog" aria-modal="false"
                aria-labelledby="broker-query-another-title">
                <strong id="broker-query-another-title">Create another Outlook draft?</strong>
                <p>Your existing draft will be kept. Create a separate draft using the current fields?</p>
                <button type="button" className="button primary" disabled={working} onClick={() => void create(true)}>Confirm create another draft</button>
                <button type="button" className="button secondary" disabled={working} onClick={() => setConfirmAnother(false)}>Keep existing draft</button>
              </div>}
              {status && <p role="status">{status}</p>}
              <div className="modal-actions">
                {created && <a className="button primary" href={created.webLink} target="_blank" rel="noopener noreferrer">Open in Outlook</a>}
                {draft.graph.available && !graphReason && (created
                  ? <button type="button" className="button secondary" disabled={working || Boolean(pendingIds) || confirmAnother}
                      onClick={() => setConfirmAnother(true)}>Create another draft</button>
                  : <button type="button" className="button primary" disabled={working || Boolean(pendingIds)} aria-busy={working} onClick={() => void create()}>
                    Create Outlook draft
                  </button>
                )}
                <button type="button" className="button secondary" aria-label="Copy to clipboard" title="Copy to clipboard"
                  disabled={working || Boolean(pendingIds) || confirmAnother} onClick={() => void copy()}><Copy size={16} aria-hidden="true" /></button>
                <button type="button" className="button secondary" disabled={working} onClick={onClose}>Cancel</button>
              </div>
            </div>
          </div>
        </>}
        {!draft && <div className="modal-actions">
          <button type="button" className="button secondary" disabled={working} onClick={onClose}>Cancel</button>
        </div>}
      </section>
    </div>
  );
}
