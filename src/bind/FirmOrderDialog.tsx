import { useRef, useState } from "react";
import { bindService } from "./bindService";
import type { BindMetrics } from "./types";

export function FirmOrderDialog({ draftId, termsHash, metrics, onClose, onRecorded }: {
  draftId: string; termsHash: string; metrics: BindMetrics; onClose: () => void; onRecorded: () => Promise<void>;
}) {
  const today = new Date();
  const [date, setDate] = useState(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`);
  const [brokerReference, setReference] = useState("");
  const [line, setLine] = useState(String(metrics.ourLinePct * 100));
  const [rates, setRates] = useState(metrics.layers.map(layer => ({ layer: layer.layer, rate: String(layer.quotedRol * 100) })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const valid = date && brokerReference.trim() && Number(line) > 0 && Number(line) <= 100 &&
    rates.every(layer => Number.isFinite(Number(layer.rate)) && Number(layer.rate) > 0);
  const save = async () => {
    if (inFlight.current || !valid) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await bindService.firmOrder(draftId, { termsHash, date, brokerReference: brokerReference.trim(),
        ourLinePct: Number(line) / 100, layers: rates.map(layer => ({ layer: layer.layer, quotedRol: Number(layer.rate) / 100 })) });
      await onRecorded();
      onClose();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The firm order could not be saved."); }
    finally { inFlight.current = false; setBusy(false); }
  };
  return <div className="modal-backdrop" role="presentation">
    <section className="modal contract-edit-modal" role="dialog" aria-modal="true" aria-labelledby="firm-order-title">
      <h2 id="firm-order-title">Record firm order</h2>
      <p>Confirm the broker's firm order. Changed terms above your authority require re-approval before binding.</p>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <label>Firm order date<input type="date" value={date} disabled={busy} onChange={event => setDate(event.target.value)} /></label>
      <label>Broker reference<input value={brokerReference} maxLength={500} disabled={busy} onChange={event => setReference(event.target.value)} /></label>
      <label>Our final line %<input type="number" min="0" max="100" step="any" value={line} disabled={busy} onChange={event => setLine(event.target.value)} /></label>
      {rates.map((layer, index) => <label key={layer.layer}>{layer.layer} final ROL %
        <input type="number" min="0" step="any" value={layer.rate} disabled={busy} onChange={event => {
          const value = event.target.value;
          setRates(previous => previous.map((item, position) => position === index ? { ...item, rate: value } : item));
        }} /></label>)}
      <div className="modal-actions">
        <button className="button secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="button primary" disabled={busy || !valid} onClick={() => void save()}>{busy ? "Saving..." : "Save firm order"}</button>
      </div>
    </section>
  </div>;
}
