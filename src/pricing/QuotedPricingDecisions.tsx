import { useRef, useState } from "react";
import { pricingService } from "./pricingService";
import type { PricedTechnicalPricingResult, PricingLayer, PricingLayerDecision, QuotedLayerInput } from "./types";

type QuoteDraft = QuotedLayerInput & { percentage: string };
const percent = (value: number) => `${(value * 100).toFixed(2)}%`;
const amount = (value: number, currency: string) => new Intl.NumberFormat("en-GB", {
  style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(value);

function initialQuote(layer: PricingLayer, saved?: PricingLayerDecision): QuoteDraft {
  const quotedRol = saved?.quotedRol ?? saved?.agreedRateOnLine ??
    (layer.recommendation === "COUNTER_OFFER" ? layer.counterOfferRateOnLine : null) ?? layer.proposedRateOnLine;
  return {
    quotedRol, percentage: (quotedRol * 100).toFixed(2),
    decision: saved?.decision ?? (saved?.action === "REJECT" ? "DECLINE" :
      quotedRol === layer.proposedRateOnLine ? "ACCEPT_BROKER_TERMS" : "COUNTER_OFFER"),
    reason: saved?.reason ?? "",
  };
}

function matchesSaved(draft: QuoteDraft, layer: PricingLayer, saved?: PricingLayerDecision) {
  return Boolean(saved && draft.quotedRol === (saved.quotedRol ?? saved.agreedRateOnLine) &&
    draft.reason.trim() === saved.reason && draft.decision === initialQuote(layer, saved).decision);
}

export function QuotedPricingDecisions({ result, currency, onUpdated, onReadyForTerms, readOnly = false }: {
  result: PricedTechnicalPricingResult;
  currency: string;
  onUpdated: (result: PricedTechnicalPricingResult) => void;
  onReadyForTerms?: () => void;
  readOnly?: boolean;
}) {
  const initialParticipation = result.programmeParticipation ?? result.participationDefaults;
  const [linePercentage, setLinePercentage] = useState(initialParticipation ? String(initialParticipation.ourLinePct * 100) : "");
  const [placementRole, setPlacementRole] = useState(initialParticipation?.placementRole ?? "");
  const line = Number(linePercentage) / 100;
  const participation: QuotedLayerInput["programmeParticipation"] | null = line > 0 && line <= 1 && Number.isFinite(line) && (placementRole === "Lead" || placementRole === "Follow")
    ? { ourLinePct: line, placementRole } : null;
  const participationSaved = participation && result.programmeParticipation?.ourLinePct === line &&
    result.programmeParticipation.placementRole === placementRole;
  const [drafts, setDrafts] = useState<Record<string, QuoteDraft>>(() => Object.fromEntries(result.layers.map(layer =>
    [layer.layer, initialQuote(layer, result.underwriterDecision?.layers.find(item => item.layer === layer.layer))])));
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const locked = Boolean(result.termsDraftingRequestRef) || readOnly;
  const decisions = new Map(result.underwriterDecision?.layers.map(item => [item.layer, item]));
  const unsaved = result.layers.filter(layer => !matchesSaved(drafts[layer.layer], layer, decisions.get(layer.layer))).length;
  const escalated = result.underwriterDecision?.layers.filter(item => item.status === "ESCALATED").length ?? 0;
  const unconfirmed = unsaved;
  const declined = result.underwriterDecision?.layers.filter(item => item.decision === "DECLINE" || item.action === "REJECT").length ?? 0;
  const brokerPremium = result.layers.reduce((sum, layer) => sum + layer.proposedRateOnLine * layer.limit, 0);
  const technicalPremium = result.layers.reduce((sum, layer) => sum + layer.technicalPremium, 0);
  const quotedPremium = result.layers.reduce((sum, layer) => sum +
    (drafts[layer.layer].decision === "DECLINE" ? 0 : drafts[layer.layer].quotedRol * layer.limit), 0);
  const programmeAdequacy = quotedPremium / technicalPremium;
  const change = (layer: PricingLayer, patch: Partial<QuoteDraft>) =>
    setDrafts(current => ({ ...current, [layer.layer]: { ...current[layer.layer], ...patch } }));
  const setRate = (layer: PricingLayer, percentage: string, exactRol = Number(percentage) / 100) => {
    change(layer, { percentage, quotedRol: exactRol,
      decision: exactRol === layer.proposedRateOnLine ? "ACCEPT_BROKER_TERMS" : "COUNTER_OFFER" });
  };
  const save = async (layer: PricingLayer) => {
    if (inFlight.current || !participation || readOnly) return;
    inFlight.current = true;
    setSaving(layer.layer);
    setError("");
    try {
      const { quotedRol, decision, reason } = drafts[layer.layer];
      const updated = await pricingService.quoteLayer(result.resultId, layer.layer, {
        quotedRol, decision, reason: reason.trim(), programmeParticipation: participation,
      });
      if (updated.status !== "PRICED") throw new Error("The server did not return a priced decision.");
      onUpdated(updated);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The quoted rate could not be saved.");
    } finally {
      inFlight.current = false;
      setSaving(null);
    }
  };
  const saveParticipation = async () => {
    if (!participation || inFlight.current || readOnly) return;
    inFlight.current = true;
    setSaving("participation");
    setError("");
    try {
      const updated = await pricingService.saveParticipation(result.resultId, participation);
      if (updated.status !== "PRICED") throw new Error("The programme participation was not returned with confirmed pricing.");
      onUpdated(updated);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Our programme line could not be saved."); }
    finally { inFlight.current = false; setSaving(null); }
  };

  return (
    <section className="quoted-pricing" aria-labelledby="quoted-pricing-title">
      <div className="panel-heading">
        <div><span className="eyebrow">Underwriter decision · L2</span><h2 id="quoted-pricing-title">Your quoted rates</h2></div>
        <span title="Technical rate is what our model says the layer is worth. Your quoted rate is what we offer the broker." tabIndex={0}>About these rates</span>
      </div>
      <p>Engine suggestions are recommendations only. Confirm each layer explicitly; nothing is sent to the broker.</p>
      <div className="programme-participation panel">
        <label>Our line %<input type="number" min="0.01" max="100" step="0.1" value={linePercentage}
          disabled={locked || Boolean(saving)} onChange={event => setLinePercentage(event.target.value)} /></label>
        <div role="group" aria-label="Lead or Follow">{(["Lead", "Follow"] as const).map(role =>
          <button type="button" className="button secondary" key={role} aria-pressed={placementRole === role}
            disabled={locked || Boolean(saving)} onClick={() => setPlacementRole(role)}>{role}</button>)}</div>
        <p aria-live="polite">Our exposure: {participation ? amount(result.layers.reduce((sum, item) => sum + item.limit * line, 0), currency) : "Select our line"}
          {" · "}Premium share: {participation ? amount(quotedPremium * line, currency) : "Select our line"}</p>
        <button className="button secondary" disabled={readOnly || Boolean(saving) || !participation || Boolean(participationSaved) ||
          (locked && Boolean(result.programmeParticipation))} onClick={() => void saveParticipation()}>
          {saving === "participation" ? "Saving..." : "Confirm programme participation"}</button>
        {result.programmeParticipation && <small>Recorded by {result.programmeParticipation.decidedBy.displayName} · {result.programmeParticipation.decidedBy.upn}</small>}
        {result.termsDraftingRequestRef && !result.programmeParticipation && <p>Confirm the saved treaty line before binding. Pricing and line changes are locked after Terms Drafting starts.</p>}
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {result.layers.map(layer => {
        const draft = drafts[layer.layer];
        const saved = decisions.get(layer.layer);
        const same = matchesSaved(draft, layer, saved);
        const ratio = draft.quotedRol / layer.technicalRateOnLine;
        const premium = draft.quotedRol * layer.limit;
        const broker = layer.proposedRateOnLine * layer.limit;
        const maximum = Math.max(1.5 * layer.technicalRateOnLine, 1.3 * layer.proposedRateOnLine);
        const needsReason = draft.decision === "DECLINE" || ratio < 1 ||
          (draft.quotedRol !== layer.proposedRateOnLine && draft.quotedRol !== layer.counterOfferRateOnLine);
        const markers = [
          { label: `Broker ${percent(layer.proposedRateOnLine)}`, value: layer.proposedRateOnLine },
          { label: `Technical ${percent(layer.technicalRateOnLine)}`, value: layer.technicalRateOnLine },
          { label: `0.95 × technical (escalation) ${percent(.95 * layer.technicalRateOnLine)}`, value: .95 * layer.technicalRateOnLine },
          ...(layer.counterOfferRateOnLine === null ? [] : [{ label: `Engine counter ${percent(layer.counterOfferRateOnLine)}`, value: layer.counterOfferRateOnLine }]),
        ];
        const markerPosition = (value: number) => `${Math.max(0, Math.min(100,
          (value - layer.proposedRateOnLine) / (maximum - layer.proposedRateOnLine) * 100))}%`;
        const tone = ratio >= 1 ? "good" : ratio >= .95 ? "medium" : "bad";
        const belowAuthority = draft.quotedRol < layer.technicalRateOnLine * .95;
        return (
          <article className="panel quoted-layer" key={layer.layer} aria-label={`${layer.layer} quoted rate`}>
            <header><h3>{layer.layer}</h3><span>{same ? saved?.status === "ESCALATED" ? "Confirmed · four-eyes required at bind" : "Confirmed" :
              !saved && layer.recommendation === "COUNTER_OFFER" ? "Engine suggestion – not yet confirmed" : "Not yet confirmed"}</span></header>
            <dl className="quoted-rate-basis">
              <div><dt>Broker's rate</dt><dd>{percent(layer.proposedRateOnLine)}</dd></div>
              <div><dt>Technical rate (engine)</dt><dd>{percent(layer.technicalRateOnLine)}</dd></div>
              <div><dt>Layer limit</dt><dd>{amount(layer.limit, currency)}</dd></div>
            </dl>
            <label className="quoted-rate-input">Your quoted rate (%)
              <input aria-label={`${layer.layer} quoted rate input`} type="number" min="0.01" step="0.01"
                value={draft.percentage} disabled={locked || Boolean(saving)}
                onChange={event => setRate(layer, event.target.value)}
                onBlur={() => { if (draft.percentage && Number.isFinite(draft.quotedRol)) change(layer, { percentage: (draft.quotedRol * 100).toFixed(2) }); }} />
            </label>
            <input aria-label={`${layer.layer} quoted rate slider`} type="range"
              min={layer.proposedRateOnLine * 100} max={maximum * 100} step="0.05"
              value={Math.min(maximum, Math.max(layer.proposedRateOnLine, draft.quotedRol)) * 100}
              disabled={locked || Boolean(saving)}
              onChange={event => setRate(layer, Number(event.target.value).toFixed(2))} />
            <div className="quoted-track-markers" aria-hidden="true">{markers.map(marker =>
              <i key={marker.label} style={{ left: markerPosition(marker.value) }} />)}</div>
            <ul className="quoted-marker-labels">{markers.map(marker =>
              <li key={marker.label}>{marker.label}{marker.value < layer.proposedRateOnLine ? " · below slider range" : marker.value > maximum ? " · above slider range" : ""}</li>)}</ul>
            <dl className="quoted-readouts" aria-live="polite">
              <div><dt>Quoted premium</dt><dd>{amount(premium, currency)}</dd></div>
              <div><dt>Change vs broker</dt><dd>{amount(premium - broker, currency)} ({((premium / broker - 1) * 100).toFixed(2)}%)</dd></div>
              <div><dt>Adequacy</dt><dd><span className={`quote-adequacy ${tone}`}>{ratio.toFixed(2)}×</span></dd></div>
            </dl>
            {draft.quotedRol > 0 && draft.decision !== "DECLINE" && belowAuthority &&
              <p className="quoted-escalation">Requires four-eyes approval when the underwriter requests a bind on the contract screen.</p>}
            {draft.quotedRol > 0 && (draft.quotedRol < layer.proposedRateOnLine || draft.quotedRol > maximum) &&
              <p>The numeric quote is outside the slider range; its exact value is retained.</p>}
            <div className="quoted-actions">
              <button type="button" className="button secondary" disabled={locked || Boolean(saving)}
                onClick={() => setRate(layer, (layer.proposedRateOnLine * 100).toFixed(2), layer.proposedRateOnLine)}>Accept broker's rate</button>
              <button type="button" className="button secondary" disabled={locked || Boolean(saving) || layer.counterOfferRateOnLine === null}
                onClick={() => { if (layer.counterOfferRateOnLine !== null) setRate(layer, (layer.counterOfferRateOnLine * 100).toFixed(2), layer.counterOfferRateOnLine); }}>Use engine suggestion</button>
              <button type="button" className="button secondary" disabled={locked || Boolean(saving)}
                onClick={() => change(layer, { decision: "DECLINE" })}>Decline layer</button>
            </div>
            {draft.decision === "DECLINE" && <p>Layer declined and excluded from quoted totals. Revise this decision before continuing to Terms.</p>}
            <label>Reason {needsReason ? "(required)" : "(optional)"}
              <textarea aria-label={`${layer.layer} decision reason`} value={draft.reason} required={needsReason}
                disabled={locked || Boolean(saving)} onChange={event => change(layer, { reason: event.target.value })} />
            </label>
            {saved && <p>Recorded by {saved.decidedBy} · {new Date(saved.decidedAt).toLocaleString()}</p>}
            <button type="button" className="button primary"
              disabled={locked || Boolean(saving) || !participation || same || !(draft.quotedRol > 0) || !Number.isFinite(draft.quotedRol) || (needsReason && !draft.reason.trim())}
              onClick={() => void save(layer)}>
              {saving === layer.layer ? "Saving…" : draft.decision === "DECLINE" ? "Confirm decline" :
                "Confirm quoted rate"}
            </button>
          </article>
        );
      })}
      <footer className="quoted-summary">
        <dl>
          <div><dt>Total quoted premium</dt><dd>{amount(quotedPremium, currency)}</dd></div>
          <div><dt>Total broker premium</dt><dd>{amount(brokerPremium, currency)}</dd></div>
          <div><dt>Total technical premium</dt><dd>{amount(technicalPremium, currency)}</dd></div>
          <div><dt>Programme adequacy</dt><dd>{programmeAdequacy.toFixed(2)}×</dd></div>
        </dl>
        <p role="status">{unconfirmed} layers unconfirmed{escalated > 0 ? ` · ${escalated} require four-eyes at bind` : ""}{declined > 0 ? ` · ${declined} declined` : ""}</p>
        {unconfirmed > 0 && <p>Confirm every layer before continuing to Terms.</p>}
        <button type="button" className="button primary" disabled={Boolean(saving) || unconfirmed > 0 || declined > 0 || !participationSaved || !result.termsDraftingRequestRef}
          onClick={onReadyForTerms}>Continue to terms</button>
      </footer>
    </section>
  );
}
