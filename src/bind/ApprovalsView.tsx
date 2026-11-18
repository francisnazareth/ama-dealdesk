import { useCallback, useEffect, useRef, useState } from "react";
import { bindService } from "./bindService";
import type { BindApproval } from "./types";
import type { ContractPreviewData } from "../terms/types";
import { ContractDocument } from "../terms/ContractDocument";

const money = (value: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(value);
const percent = (value: number) => `${(value * 100).toFixed(2)}%`;

export function ApprovalsView() {
  const [approvals, setApprovals] = useState<BindApproval[]>([]);
  const [continuation, setContinuation] = useState<string | null>(null);
  const [preview, setPreview] = useState<ContractPreviewData | null>(null);
  const [comments, setComments] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const inFlight = useRef(false);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams(window.location.search);
      if (query.get("preview")) {
        const result = await bindService.approval(query.get("preview")!, query.get("partitionKey") ?? "");
        setPreview(result.preview);
        setNotice(`Saved approval snapshot · ${result.approval.status}. The live treaty may have newer terms.`);
      } else {
        const result = await bindService.pending();
        setApprovals(result.approvals);
        setContinuation(result.continuation);
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The approval queue could not be loaded."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const decide = async (approval: BindApproval, action: "APPROVE" | "REJECT") => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(approval.id);
    setError("");
    try {
      const result = await bindService.decide(approval.id, approval.partitionKey, action, comments[approval.id]?.trim() ?? "");
      setNotice(action === "APPROVE" ? ["QUOTE_APPROVED", "FIRM_ORDER_RECEIVED"].includes(result.state.status)
        ? "Four-eyes approval recorded. The quote is approved, not bound. The underwriter completes the next step."
        : "This approval was already recorded; the live quote has moved on."
        : "Rejected. The quote is back in draft with your comment.");
      await load();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The decision could not be saved."); }
    finally { inFlight.current = false; setBusy(""); }
  };
  const more = async () => {
    if (!continuation || inFlight.current) return;
    inFlight.current = true;
    setBusy("more");
    try {
      const result = await bindService.pending(continuation);
      setApprovals(current => [...current, ...result.approvals.filter(item => !current.some(old => old.id === item.id))]);
      setContinuation(result.continuation);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "More approvals could not be loaded."); }
    finally { inFlight.current = false; setBusy(""); }
  };
  return <section className="bind-approvals">
    <header className="section-header"><div><span className="eyebrow">Senior Underwriter</span>
      <h1>{preview ? "Read-only contract preview" : "Quote awaiting approval"}</h1>
      <p>Approve or reject the saved quote. Only the underwriter can release it to the broker and later bind. Pricing and wording are read-only.</p></div>
      {preview ? <a className="button secondary" href="/approvals">Back to awaiting approvals</a> :
        <button className="button secondary" disabled={loading || Boolean(busy)} onClick={() => void load()}>Refresh</button>}</header>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {loading && <p role="status">Loading approvals...</p>}
    {preview && <div className="contract-document-background"><ContractDocument data={preview} /></div>}
    {!loading && !preview && !error && !approvals.length && <section className="panel"><h2>No requests awaiting your approval</h2></section>}
    {!preview && approvals.map(approval => <article className="panel bind-approval-card" key={approval.id}>
      <h2>{approval.snapshot.treaty.programmeName}</h2>
      <dl className="bind-facts">
        <div><dt>Treaty / UMR</dt><dd>{approval.treatyId} / {approval.snapshot.treaty.umr}</dd></div>
        <div><dt>Cedent</dt><dd>{approval.snapshot.treaty.cedent}</dd></div>
        <div><dt>Broker</dt><dd>{approval.snapshot.treaty.broker || "Not recorded"}</dd></div>
        <div><dt>Our line</dt><dd>{percent(approval.snapshot.metrics.ourLinePct)} · {approval.snapshot.participation.placementRole}</dd></div>
        <div><dt>Our exposure</dt><dd>{money(approval.snapshot.metrics.exposureEur)}</dd></div>
        <div><dt>Premium share</dt><dd>{money(approval.snapshot.metrics.premiumShareEur)}</dd></div>
        <div><dt>Requested by</dt><dd>{approval.requestedBy.displayName} · {approval.requestedBy.upn} · {new Date(approval.requestedAt).toLocaleString()}</dd></div>
      </dl>
      <table className="bind-layer-table"><thead><tr><th>Layer</th><th>Decision</th><th>Reason</th><th>Quoted ROL</th><th>Technical ROL</th><th>Adequacy</th></tr></thead>
        <tbody>{approval.snapshot.metrics.layers.map(layer => {
          const decision = approval.snapshot.draft.layers.find(item => item.layer === layer.layer);
          return <tr key={layer.layer}><td>{layer.layer}</td>
            <td>{decision?.underwriterAction === "ACCEPT_BROKER_TERMS" ? "Accepted broker's rate" :
              decision?.underwriterAction === "COUNTER_OFFER" ? "Counter-offer" : "Source not captured"}</td>
            <td>{decision?.reason || "Source not captured"}</td>
            <td>{percent(layer.quotedRol)}</td><td>{percent(layer.technicalRol)}</td><td>{layer.adequacy.toFixed(3)}</td></tr>;
        })}</tbody></table>
      <ul className="bind-breaches">{approval.breaches.map((item, index) => <li key={index}>{item.message}</li>)}</ul>
      <a href={`/approvals?preview=${encodeURIComponent(approval.id)}&partitionKey=${encodeURIComponent(approval.partitionKey)}`}
        target="_blank" rel="noreferrer">Read-only contract preview</a>
      <label className="bind-comment">Decision comment (required)
        <textarea value={comments[approval.id] ?? ""} disabled={Boolean(busy)} aria-label={`Decision comment for ${approval.treatyId}`}
          onChange={event => { const value = event.target.value; setComments(current => ({ ...current, [approval.id]: value })); }} /></label>
      <div className="terms-header-actions">
        <button className="button primary" disabled={Boolean(busy) || !comments[approval.id]?.trim()} onClick={() => void decide(approval, "APPROVE")}>Approve</button>
        <button className="button secondary" disabled={Boolean(busy) || !comments[approval.id]?.trim()} onClick={() => void decide(approval, "REJECT")}>Reject</button>
      </div>
    </article>)}
    {!preview && continuation && <button className="button secondary" disabled={Boolean(busy)} onClick={() => void more()}>Load more</button>}
  </section>;
}
