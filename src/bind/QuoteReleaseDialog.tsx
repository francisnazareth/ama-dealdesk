import { useRef, useState } from "react";
import { BindRequestError, bindService } from "./bindService";
import type { QuoteMessage, QuotePreview } from "./types";

export function QuoteReleaseDialog({ draftId, preview, onClose, onReleased }: {
  draftId: string; preview: QuotePreview; onClose: () => void; onReleased: () => Promise<void>;
}) {
  const [message, setMessage] = useState<QuoteMessage>({
    to: preview.to, cc: preview.cc, subject: preview.subject, body: preview.body, termsHash: preview.termsHash,
  });
  const [pdf, setPdf] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: string; webLink: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const inFlight = useRef(false);
  const update = (field: "to" | "cc" | "subject" | "body", value: string) =>
    setMessage(previous => ({ ...previous, [field]: value }));
  const perform = async (copy: boolean) => {
    if (inFlight.current || created || copied) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (copy) {
        await navigator.clipboard.writeText(`To: ${message.to}\nCc: ${message.cc}\nSubject: ${message.subject}\n\n${message.body}`);
        await bindService.copyQuote(draftId, message);
        setCopied(true);
      } else {
        let attachment: QuoteMessage["attachment"];
        if (pdf) {
          const bytes = new Uint8Array(await pdf.arrayBuffer());
          let binary = "";
          for (let offset = 0; offset < bytes.length; offset += 8192) {
            binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
          }
          attachment = { name: pdf.name, contentBytes: btoa(binary) };
        }
        const result = await bindService.releaseQuote(draftId, { ...message, ...(attachment ? { attachment } : {}) });
        setCreated(result.draft);
        if (result.draft.attachmentNote) setNote(result.draft.attachmentNote);
      }
      await onReleased();
    } catch (failure) {
      if (failure instanceof BindRequestError && failure.draft) setCreated(failure.draft);
      setError(failure instanceof Error ? failure.message : "The quote could not be released. Check Outlook before retrying.");
    } finally { inFlight.current = false; setBusy(false); }
  };
  return <div className="modal-backdrop" role="presentation">
    <section className="modal contract-edit-modal" role="dialog" aria-modal="true" aria-labelledby="quote-preview-title">
      <h2 id="quote-preview-title">Quote to broker</h2>
      <p>Prepared from the approved terms. Atlas creates a draft only; review and send it yourself in Outlook.</p>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {created ? <p role="status">Draft created in your Outlook Drafts folder.{" "}
        <a href={created.webLink} target="_blank" rel="noreferrer">Open in Outlook</a></p> : copied
        ? <p role="status">Quote copied. Review and release it to the broker using your email client.</p> : <>
          <label>To<input value={message.to} disabled={busy} onChange={event => update("to", event.target.value)} /></label>
          <label>Cc<input value={message.cc} disabled={busy} onChange={event => update("cc", event.target.value)} /></label>
          <label>Subject<input value={message.subject} disabled={busy} onChange={event => update("subject", event.target.value)} /></label>
          <label>Quote message<textarea value={message.body} disabled={busy} onChange={event => update("body", event.target.value)} /></label>
          <label>Contract PDF (optional)<input type="file" accept=".pdf,application/pdf" disabled={busy} onChange={event => {
            const file = event.target.files?.[0] ?? null;
            setPdf(file && file.size <= 3 * 1024 * 1024 ? file : null);
            setNote(file && file.size > 3 * 1024 * 1024
              ? "Contract PDF exceeds 3 MB and will not be attached. Attach it manually in Outlook." : "");
          }} /></label>
          {!preview.graph.available && <p role="note">{preview.graph.reason} You can copy the quote instead.</p>}
        </>}
      {note && <p role="note">{note}</p>}
      <div className="modal-actions">
        <button className="button secondary" disabled={busy} onClick={onClose}>{created || copied ? "Done" : "Cancel"}</button>
        {!created && !copied && <>
          <button className="button secondary" disabled={busy || !message.subject.trim() || !message.body.trim()}
            onClick={() => void perform(true)}>Copy to clipboard</button>
          <button className="button primary" disabled={busy || !preview.graph.available || !message.to.trim() || !message.subject.trim() || !message.body.trim()}
            onClick={() => void perform(false)}>{busy ? "Creating..." : "Create Outlook draft"}</button>
        </>}
      </div>
    </section>
  </div>;
}
