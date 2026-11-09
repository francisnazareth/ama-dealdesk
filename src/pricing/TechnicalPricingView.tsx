import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Fingerprint,
  Gauge,
  RefreshCcw,
  Sparkles,
} from "lucide-react";
import type { DemoUser, TreatySubmission } from "../domain";
import { pricingService } from "./pricingService";
import type {
  BiAdjustmentReview,
  PricingLayer,
  PricingLayerAction,
  PricedTechnicalPricingResult,
  TechnicalPricingResult,
} from "./types";

function money(value: number, currency = "EUR") {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(value);
}

function rate(value: number) {
  return `${(value * 100).toFixed(2)}%`;
}

function adequacyTone(value: number) {
  if (value >= 1) return "good";
  if (value >= 0.95) return "medium";
  return "bad";
}

function LayerBreakdown({
  layer,
  result,
}: {
  layer: PricingLayer;
  result: PricedTechnicalPricingResult;
}) {
  const imputedYears = new Set(
    result.eventsUsed
      .filter((event) => event.imputed)
      .map((event) => event.accidentYear),
  );
  return (
    <div className="pricing-breakdown">
      <div className="pricing-waterfall">
        {[
          ["Exposure EL", layer.exposure.elBlendedAdjusted],
          ["Burning cost", layer.experience.burningCost],
          [`Credibility-weighted EL · Z ${layer.credibilityZ.toFixed(4)}`, layer.expectedLoss],
          ["Allocated capital", layer.capital.allocatedCapital],
          ["Risk load", layer.riskLoad],
          ["Technical premium", layer.technicalPremium],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <span>{label}</span>
            <strong>{money(Number(value))}</strong>
          </div>
        ))}
      </div>
      <div className="pricing-evidence">
        <div>
          <strong>Events hitting layer</strong>
          {layer.experience.recoveries.length === 0 && <p>No historical event pierced this layer.</p>}
          {layer.experience.recoveries.map((recovery) => (
            <p key={`${recovery.event}-${recovery.accidentYear}`}>
              {recovery.event} · {recovery.accidentYear} · {money(recovery.recovery)}
              {imputedYears.has(recovery.accidentYear) && <em>Imputed</em>}
            </p>
          ))}
        </div>
        <div>
          <strong>Exposure adjustments</strong>
          {result.exposureAdjustments.map((factor) => (
            <p key={factor.id}>
              {factor.vendor} × {factor.factor.toFixed(4)}
              <small>{factor.basis}</small>
            </p>
          ))}
          {layer.exposure.dataQualityLoadPct > 0 && (
            <p>Data-quality load +{rate(layer.exposure.dataQualityLoadPct)}</p>
          )}
        </div>
      </div>
    </div>
  );
}

export function TechnicalPricingView({
  treaty,
  user,
  onReadyForTerms,
}: {
  treaty: TreatySubmission;
  user: DemoUser;
  onReadyForTerms?: () => void;
}) {
  const [result, setResult] = useState<TechnicalPricingResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [decisionLayer, setDecisionLayer] = useState<PricingLayer | null>(null);
  const [action, setAction] = useState<PricingLayerAction>("ACCEPT_RECOMMENDATION");
  const [reason, setReason] = useState("");
  const [editedRol, setEditedRol] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [biReview, setBiReview] = useState<BiAdjustmentReview | null>(null);
  const [biComment, setBiComment] = useState("");
  const [biConfirmed, setBiConfirmed] = useState(false);
  const [rerunRequestId, setRerunRequestId] = useState<string | null>(null);

  const reviewBiAdjustment = async () => {
    if (!result) return;
    setSubmitting(true);
    setError("");
    try {
      setBiReview(await pricingService.getBiAdjustment(result.resultId));
      setBiComment("");
      setBiConfirmed(false);
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : "The BI adjustment could not be loaded.");
    } finally {
      setSubmitting(false);
    }
  };

  const approveBiAdjustment = async () => {
    if (!biReview || !biComment.trim() || !biConfirmed || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const queued = await pricingService.approveBiAdjustment(biReview.sourceResultId, {
        sourceRequestHash: biReview.sourceRequestHash,
        modelHash: biReview.modelHash,
        method: biReview.method,
        confirmAdditional: biConfirmed,
        comment: biComment.trim(),
      });
      setRerunRequestId(queued.requestId);
      setBiReview(null);
      setResult(null);
    } catch (approvalError) {
      setError(approvalError instanceof Error ? approvalError.message : "The BI approval could not be saved.");
    } finally {
      setSubmitting(false);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setResult(await pricingService.getResult(treaty.id));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Pricing could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [treaty.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (loading || error || result) return;
    const timer = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(timer);
  }, [loading, error, result, load]);

  const decisions = useMemo(
    () => new Map(result?.underwriterDecision?.layers.map((item) => [item.layer, item]) ?? []),
    [result],
  );
  const counterCount =
    result?.layers.filter((layer) => layer.recommendation === "COUNTER_OFFER").length ?? 0;
  const baseRecommendations = useMemo(
    () => new Map(result?.layers.map((layer) => [layer.layer, layer.recommendation]) ?? []),
    [result],
  );

  const decide = async () => {
    if (!result || result.status !== "PRICED" || !decisionLayer || !reason.trim()) return;
    setSubmitting(true);
    setError("");
    try {
      const updated = await pricingService.decideLayer(
        result.resultId,
        decisionLayer.layer,
        action,
        reason.trim(),
        action === "EDIT" ? Number(editedRol) : undefined,
      );
      setResult(updated);
      setDecisionLayer(null);
      setReason("");
      setEditedRol("");
      setAction("ACCEPT_RECOMMENDATION");
      if (updated.underwriterDecision?.status === "COMPLETE") {
        onReadyForTerms?.();
      }
    } catch (decisionError) {
      setError(decisionError instanceof Error ? decisionError.message : "Decision could not be saved.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="section-header">
        <div>
          <span className="eyebrow">{treaty.id} / Technical Pricing Agent · L2</span>
          <h1>Technical pricing</h1>
          <p>Deterministic recommendations from approved assumptions. Every layer requires an authenticated underwriter action.</p>
        </div>
        <button className="button secondary" onClick={() => void load()} disabled={loading || submitting || Boolean(biReview)}>
          <RefreshCcw size={15} /> Refresh
        </button>
      </div>
      <div className="pricing-banner">
        <Bot size={19} />
        <div>
          <strong>Recommendation only · no terms changed and nothing sent to the broker</strong>
          <p>The language model explains engine output only; it does not calculate premiums or rates.</p>
        </div>
      </div>
      {error && <div className="inline-error"><AlertTriangle size={16} /> {error}</div>}
      {loading && <section className="panel reconstruction-empty"><Gauge /><h2>Loading technical pricing…</h2></section>}
      {!loading && !result && (
        <section className="panel reconstruction-empty">
          <Gauge />
          <h2>{rerunRequestId ? "Repricing with approved BI adjustment…" : "No pricing result yet"}</h2>
          <p>{rerunRequestId
            ? "Approval saved. Waiting for the pricing engine; this screen updates automatically."
            : "Technical Pricing has not persisted a result for this treaty."}</p>
        </section>
      )}
      {result && result.status !== "PRICED" && (
        <section className="panel reconstruction-empty">
          <AlertTriangle />
          <h2>{result.status === "ERROR" ? "Pricing failed" : "Pricing blocked"}</h2>
          <p>{result.blockedReasons.join(" · ")}</p>
          {result.status === "BLOCKED_PRECONDITION" &&
            result.blockedReasons.some((message) => message.includes("Vendor B excluded business interruption")) && (
              <button
                type="button" className="button primary"
                disabled={submitting}
                onClick={() => void reviewBiAdjustment()}
              >
                Review BI adjustment
              </button>
            )}
        </section>
      )}
      {biReview && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal resolution-modal bi-adjustment-modal" role="dialog" aria-modal="true" aria-labelledby="bi-adjustment-title">
            <span className="eyebrow">Explicit underwriter approval required</span>
            <h2 id="bi-adjustment-title">Review Vendor B BI adjustment</h2>
            <p>Values come from the exact live model used by this pricing request.</p>
            <dl className="bi-adjustment-values">
              <div><dt>Modelled TIV</dt><dd>{money(biReview.modelledTiv, biReview.currency)}</dd></div>
              <div><dt>Excluded business interruption</dt><dd>{money(biReview.biTivExcluded, biReview.currency)}</dd></div>
              <div><dt>Existing dropped-location adjustment</dt><dd>{money(biReview.droppedLocationTiv, biReview.currency)} · ×{biReview.tivFactor.toFixed(6)}</dd></div>
              <div><dt>Additional BI multiplier</dt><dd>×{biReview.biFactor.toFixed(6)}</dd></div>
              <div><dt>Combined TIV and BI multiplier</dt><dd>×{biReview.combinedFactor.toFixed(6)}</dd></div>
            </dl>
            <p>This treatment applies a pro rata BI gross-up in addition to the existing adjustments. It does not calculate or remove overlaps. If the exposures overlap, do not approve; correct the source inputs instead.</p>
            <label>
              Approval rationale
              <textarea value={biComment} maxLength={4000} disabled={submitting} onChange={(event) => setBiComment(event.target.value)} />
            </label>
            <label className="bi-adjustment-confirm">
              <input type="checkbox" checked={biConfirmed} disabled={submitting} onChange={(event) => setBiConfirmed(event.target.checked)} />
              I confirm the excluded BI is additional to the dropped-location adjustment and approve applying both multiplicatively.
            </label>
            <p className="resolution-note">Your identity, rationale and exact model inputs are recorded in a new immutable pricing request. Existing results remain unchanged. This does not approve any layer or release terms.</p>
            {error && <div className="inline-error"><AlertTriangle size={16} /> {error}</div>}
            <div className="button-row resolution-actions">
              <button className="button secondary" disabled={submitting} onClick={() => setBiReview(null)}>Cancel</button>
              <button
                className="button primary"
                disabled={submitting || !biComment.trim() || !biConfirmed || !["usr-underwriter", "usr-manager"].includes(user.id)}
                onClick={() => void approveBiAdjustment()}
              >
                {submitting ? "Saving approval…" : "Approve and rerun pricing"}
              </button>
            </div>
          </section>
        </div>
      )}
      {result?.status === "PRICED" && (
        <>
          <div className="pricing-summary-strip">
            <div><span>Technical premium</span><strong>{money(result.programme.technicalPremium)}</strong></div>
            <div><span>Proposed premium</span><strong>{money(result.programme.proposedPremium)}</strong></div>
            <div className={`adequacy-${adequacyTone(result.programme.adequacyRatio)}`}><span>Programme adequacy</span><strong>{(result.programme.adequacyRatio * 100).toFixed(2)}%</strong></div>
            <div><span>Layers to counter</span><strong>{counterCount}</strong></div>
          </div>

          <section className="panel">
            <div className="panel-heading">
              <div><span className="eyebrow">Engine output</span><h2>Layer indications</h2></div>
              <span className="pricing-decision-count">{decisions.size} / {result.layers.length} actioned</span>
            </div>
            <div className="pricing-layer-table">
              <div className="pricing-layer-row pricing-layer-head">
                <span>Layer</span><span>Z</span><span>Burning cost</span><span>Exposure EL</span><span>EL</span><span>Risk load</span><span>Technical ROL</span><span>Proposed</span><span>Adequacy</span><span>Recommendation</span><span />
              </div>
              {result.layers.map((layer) => {
                const decision = decisions.get(layer.layer);
                return (
                  <div className="pricing-layer-group" key={layer.layer}>
                    <div className="pricing-layer-row">
                      <span><button className="row-expander" onClick={() => setExpanded(expanded === layer.layer ? null : layer.layer)}>{expanded === layer.layer ? <ChevronDown /> : <ChevronRight />}{layer.layer}</button></span>
                      <span>{layer.credibilityZ.toFixed(4)}</span>
                      <span>{money(layer.experience.burningCost)}</span>
                      <span>{money(layer.exposure.elBlendedAdjusted)}</span>
                      <span>{money(layer.expectedLoss)}</span>
                      <span>{money(layer.riskLoad)}</span>
                      <span>{rate(layer.technicalRateOnLine)}</span>
                      <span>{rate(layer.proposedRateOnLine)}</span>
                      <span><i className={`adequacy-chip ${adequacyTone(layer.adequacyRatio)}`}>{(layer.adequacyRatio * 100).toFixed(2)}%</i></span>
                      <span><strong className={`recommendation recommendation-${layer.recommendation.toLowerCase()}`}>{layer.recommendation.replaceAll("_", " ")}</strong></span>
                      <span>{decision ? <span className="decision-recorded"><CheckCircle2 /> {decision.action.replaceAll("_", " ")}</span> : <button className="button secondary compact" onClick={() => setDecisionLayer(layer)}>Action</button>}</span>
                    </div>
                    {expanded === layer.layer && <LayerBreakdown layer={layer} result={result} />}
                  </div>
                );
              })}
            </div>
          </section>

          <div className="two-columns pricing-comparison-grid">
            <section className="panel">
              <div className="panel-heading"><div><span className="eyebrow">Year-over-year</span><h2>Rate vs. risk</h2></div></div>
              <div className="rate-risk-list">
                {result.rateChangeVsPrior.map((item) => (
                  <div key={item.layer}>
                    <strong>{item.layer}{item.structureChanged && <em>Structure changed</em>}</strong>
                    <span>ROL {rate(item.priorRateOnLine)} → {rate(item.proposedRateOnLine)}</span>
                    <span>LoL change {rate(item.lossOnLineChangePct)}</span>
                    <span className={item.riskAdjustedRateChangePct < -0.05 ? "text-bad" : ""}>Risk-adjusted {rate(item.riskAdjustedRateChangePct)}</span>
                  </div>
                ))}
              </div>
            </section>
            <section className="panel">
              <div className="panel-heading"><div><span className="eyebrow">S1–S6</span><h2>Sensitivities</h2></div></div>
              <div className="sensitivity-grid">
                {result.sensitivities.map((sensitivity) => {
                  const flips = Object.entries(sensitivity.recommendation).filter(
                    ([layer, recommendation]) =>
                      baseRecommendations.get(layer) !== recommendation,
                  );
                  return (
                    <div className={flips.length ? "sensitivity-flip" : ""} key={sensitivity.id}>
                      <strong>{sensitivity.id} · {sensitivity.label}</strong>
                      <span>Programme adequacy {(sensitivity.programmeAdequacyRatio * 100).toFixed(2)}%</span>
                      <small>{flips.length ? `Recommendation flip: ${flips.map(([layer]) => layer).join(", ")}` : "No recommendation flips"}</small>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          <section className="panel pricing-narrative">
            <Sparkles />
            <div>
              <span className="eyebrow">AI narrative · numbers validated against deterministic output</span>
              <h2>Underwriter explanation</h2>
              <p>{result.narrative}</p>
              <small>Generated from engine output v{result.engineVersion} / assumptions {result.assumptionsVersion}</small>
            </div>
          </section>

          <footer className="pricing-provenance">
            <span>Engine {result.engineVersion}</span>
            <span>Assumptions {result.assumptionsVersion}</span>
            <span>Agent {result.provenance.agentVersion}</span>
            {Object.entries(result.inputRefs).map(([name, reference]) => (
              <span key={name}><Fingerprint /> {name}: {reference.contentHash.slice(7, 19)}…</span>
            ))}
          </footer>
        </>
      )}

      {decisionLayer && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal pricing-decision-modal" role="dialog" aria-modal="true">
            <span className="eyebrow">{decisionLayer.layer} · {decisionLayer.recommendation.replaceAll("_", " ")}</span>
            <h2>Record underwriter action</h2>
            <p>Signed in as {user.name}. This action is append-only and does not bind or communicate terms.</p>
            <label>Action
              <select value={action} onChange={(event) => setAction(event.target.value as PricingLayerAction)}>
                <option value="ACCEPT_RECOMMENDATION">Accept recommendation</option>
                <option value="EDIT">Edit ROL</option>
                <option value="REJECT">Reject</option>
              </select>
            </label>
            {action === "EDIT" && <label>Agreed ROL (decimal)<input type="number" step="0.0001" value={editedRol} onChange={(event) => setEditedRol(event.target.value)} placeholder="0.2400" /></label>}
            <label>Reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Mandatory decision rationale…" /></label>
            <div className="button-row end">
              <button className="button secondary" onClick={() => setDecisionLayer(null)} disabled={submitting}>Cancel</button>
              <button className="button primary" onClick={() => void decide()} disabled={submitting || !reason.trim() || (action === "EDIT" && !(Number(editedRol) > 0))}>Record action</button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
