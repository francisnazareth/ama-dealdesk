import { useId, useState } from "react";
import { calendarDate, getNow } from "../../../server/clock.mjs";
import type { SlipData } from "../../submission/visualisation/parseSlip";
import { LayerTower } from "./LayerTower";
import { slipTheme as theme, slipThemeStyle } from "./slipTheme";
import { amount, change, comparisonGeometry, deriveSlip, displayDate, largestFloodSite, layerName, locateLoss,
  points, premium, premiumDetailValues, rate, timelineGeometry, CLAUSE_GROUPS, type LayerLoss, type OepPoint, type SlipDetails } from "./slipDerived";
import "./slip.css";
import organization from "../../../appsettings/organization.json";
import { ValueSource } from "../../review/Provenance";

type Props = { data: SlipData; ep?: OepPoint[]; aal?: number; losses?: LayerLoss[] };
function Kpi({ value, label, colour }: { value: string; label: string; colour?: string }) {
  return <div><strong style={{ color: colour }}>{value}</strong><span>{label}</span></div>;
}
export function SlipTowerModel({ data, ep, aal, losses }: Props) {
  const derived = deriveSlip(data, { ep, aal, losses });
  const [hovered, setHovered] = useState<string>();
  const shown = ep?.filter(point => [10, 25, 50, 100, 250].includes(point.returnPeriod));
  const kpiPoint = (rp: number) => {
    const point = ep?.find(value => value.returnPeriod === rp);
    return <Kpi key={rp} value={point ? `${amount(point.oepBlended)}m` : "Not available"}
      label={`1-in-${rp} OEP${point ? ` · ${locateLoss(data.layers, point.oepBlended)}` : ""}`} colour={theme.loss} />;
  };
  return <div className="slip-dialog-view" style={slipThemeStyle}>
    <div className="slip-kpis">
      <Kpi value={`EUR ${amount(derived.limit)}m`} label={`total limit · top ${amount(derived.top)}m`} />
      <Kpi value={`EUR ${amount(derived.retention)}m`} label="retention" />
      {kpiPoint(100)}{kpiPoint(250)}
      <Kpi value={aal === undefined ? "Not available" : `EUR ${amount(aal)}m`} label={`AAL${aal === undefined ? "" : ` · ${locateLoss(data.layers, aal)}`}`} />
    </div>
    {!shown?.length && <p className="slip-empty">Load cat model outputs to overlay return periods.</p>}
    <div className="slip-two-columns">
      <section className="slip-wide-tower"><h3>Programme tower + blended OEP</h3>
        <LayerTower layers={data.layers} retention={derived.retention} top={derived.top} oepLines={shown} aal={aal}
          width={600} height={650} showLabels hoveredLayer={hovered} onHover={setHovered} />
        <p>Hatched = new limit vs expiring. Red dashed = blended OEP; grey dashed = AAL.</p>
      </section>
      <section><h3>What the model says about each layer</h3><div className="slip-model-cards">
        {[...derived.layers].reverse().map(layer => <article key={layer.name} tabIndex={0}
          className={`slip-model-card${layer.changed ? " slip-layer-changed" : ""}${hovered === layer.name ? " slip-layer-hovered" : ""}`}
          onMouseEnter={() => setHovered(layer.name)} onMouseLeave={() => setHovered(undefined)}
          onFocus={() => setHovered(layer.name)} onBlur={() => setHovered(undefined)}>
          <div className="slip-model-heading"><h4><ValueSource path={`/layers/${data.layers.find(item => item.name === layer.name)?.sourceIndex ?? data.layers.findIndex(item => item.name === layer.name)}`} label={`${layer.name} terms`}>{layerName(layer.name)} &nbsp; {amount(layer.limit)} xs {amount(layer.attachment)}</ValueSource></h4>
            {layer.model && <span className="slip-status">{layer.model.status}</span>}</div>
          <strong>{layer.model?.headline ?? "Model not available"}</strong>
          <p>{layer.model?.sentence ?? "Upload cat model outputs to assess this layer."}</p>
          {layer.added && <span className="slip-change-pill">+{amount(layer.added.amount)}m new vs expiring</span>}
        </article>)}
      </div></section>
    </div>
  </div>;
}

export function SlipComparison({ data }: { data: SlipData }) {
  const derived = comparisonGeometry(data);
  const y = (value: number) => 360 - (value - derived.minimum) / (derived.maximum - derived.minimum) * 280;
  const step = 620 / Math.max(derived.bridgeBars.length, 1);
  return <div className="slip-dialog-view" style={slipThemeStyle}>
    <div className="slip-kpis">
      <Kpi value={derived.expiringLimit === undefined ? "Not available" : `EUR ${amount(derived.expiringLimit)}m → ${amount(derived.limit)}m`}
        label={`total limit${derived.addedLimit === undefined ? "" : ` · ${derived.addedLimit >= 0 ? "+" : ""}${amount(derived.addedLimit)}m`}${derived.layers.filter(layer => layer.added).map(layer => ` on ${layerName(layer.name)}`).join(", ")}`} />
      <Kpi value={derived.expiringDeposit === undefined ? "Not available" : `${premium(derived.expiringDeposit)} → ${premium(derived.deposit)}`}
        label={`deposit premium${derived.premiumChange === undefined ? "" : ` · ${change(derived.premiumChange, 1)}`}`}
        colour={derived.premiumChange !== undefined && derived.premiumChange < 0 ? theme.decrease : theme.ink} />
      <Kpi value={`${derived.expiringProgrammeRol === undefined ? "Not available" : rate(derived.expiringProgrammeRol)} → ${rate(derived.programmeRol)}`} label="programme rate on line" />
      <Kpi value={`${derived.lowerRateCount} of ${derived.layers.length}`} label="layers with a lower rate on line" colour={theme.decrease} />
    </div>
    <div className="slip-comparison-columns"><section><h3>Layer by layer</h3>
      <p>Grey = expiring · Blue = proposed · Orange = changed limit. Premiums on one scale (EUR m), starting at zero.</p>
      <div className="slip-comparison-head" aria-hidden="true"><span>Layer</span><span>Limit</span><span>Rate on line</span><span>Deposit premium</span></div>
      {[...derived.layers].reverse().map(layer => <article className={`slip-comparison-row${layer.changed ? " slip-layer-changed" : ""}`} key={layer.name}>
        <div><h4><ValueSource path={`/layers/${data.layers.find(item => item.name === layer.name)?.sourceIndex ?? data.layers.findIndex(item => item.name === layer.name)}`} label={`${layer.name} terms`}>{layerName(layer.name)}</ValueSource></h4><small>xs {amount(layer.attachment)}</small></div>
        <div><strong>{layer.prior ? `${amount(layer.prior.limit)} → ` : ""}{amount(layer.limit)}</strong>
          <small>{layer.added ? <span className="slip-change-pill">+{amount(layer.added.amount)}m</span> : layer.prior ? "unchanged" : "Expiring not available"}</small></div>
        <div><strong>{layer.prior ? `${rate(layer.prior.rate)} → ` : ""}{rate(layer.rate)}</strong>
          <small className={layer.rolPoints !== undefined && layer.rolPoints < 0 ? "slip-decrease" : "slip-increase"}>
            {layer.rolPoints === undefined ? "Expiring not available" : `${layer.rolPoints < 0 ? "↓" : layer.rolPoints > 0 ? "↑" : "="} ${points(layer.rolPoints)}`}</small></div>
        <div className="slip-premium-pair"><svg viewBox="0 0 340 90" role="img"
          aria-label={`${layerName(layer.name)} premium, expiring ${layer.expiringPremium === undefined ? "not available" : premium(layer.expiringPremium)}, proposed ${premium(layer.deposit)}`}>
          <line x1="1" x2="1" y1="8" y2="73" stroke={theme.muted} />
          {layer.expiringPremium !== undefined && <><rect x="2" y="12" width={layer.expiringPremium / derived.premiumScale * 225} height="23" fill="#B7C0CD" />
            <text x={8 + layer.expiringPremium / derived.premiumScale * 225} y="28" fontSize="13">{layer.expiringPremium.toFixed(2)}</text></>}
          <rect x="2" y="44" width={layer.deposit / derived.premiumScale * 225} height="23" fill={layer.changed ? theme.accent : theme.blue} />
          <text x={8 + layer.deposit / derived.premiumScale * 225} y="60" fontSize="13">{layer.deposit.toFixed(2)}</text>
          <text x="0" y="87" fill={theme.muted} fontSize="12">0</text>
          <text x="338" y="41" textAnchor="end" fill={layer.premiumChange !== undefined && layer.premiumChange < 0 ? theme.decrease : theme.accent} fontSize="16" fontWeight="700">
            {layer.premiumChange === undefined ? "N/A" : change(layer.premiumChange)}</text>
        </svg></div>
      </article>)}
    </section><section><h3>Premium bridge</h3><p>How expiring becomes proposed (EUR m)</p>
      {derived.expiringDeposit === undefined ? <p className="slip-empty">Expiring terms are not available.</p> : <>
        <svg className="slip-waterfall" viewBox="0 0 680 430" role="img" aria-label={`Premium bridge. ${derived.bridgeBars.map(bar => `${bar.label} ${bar.value.toFixed(2)}m`).join("; ")}`}>
          {[derived.minimum, (derived.minimum + derived.maximum) / 2, derived.maximum].map(tick => <g key={tick}>
            <line x1="42" x2="674" y1={y(tick)} y2={y(tick)} stroke={theme.line} /><text x="35" y={y(tick) + 4} textAnchor="end" fill={theme.muted} fontSize="12">{amount(tick)}</text>
          </g>)}
          {derived.bridgeBars.map((bar, index) => {
            const x = 48 + index * step, width = step * .7;
            const colour = bar.kind === "total" ? index === 0 ? theme.muted : theme.blue : bar.value < 0 ? theme.decrease : theme.accent;
            return <g key={bar.label}>
              <rect x={x} y={y(Math.max(bar.from, bar.to))} width={width} height={Math.abs(y(bar.from) - y(bar.to))} fill={colour} />
              <text x={x + width / 2} y={y(Math.max(bar.from, bar.to)) - 9} textAnchor="middle" fill={colour} fontSize="14" fontWeight="600">
                {bar.kind !== "total" && bar.value > 0 ? "+" : ""}{bar.value.toFixed(2)}</text>
              <text x={x + width / 2} y="386" textAnchor="middle" fontSize="12">{bar.label}</text>
              {index < derived.bridgeBars.length - 1 && <line x1={x + width} x2={x + step} y1={y(bar.to)} y2={y(bar.to)} stroke={theme.line} strokeDasharray="3 3" />}
            </g>;
          })}
          <text x="42" y="421" fill={theme.muted} fontSize="12">Axis starts at {amount(derived.minimum)} to show the steps</text>
        </svg>
        {Math.abs(derived.bridgeResidual ?? 0) > .005 && <p role="alert" className="slip-increase">Rate and limit effects do not reconcile with the parsed deposit (difference {premium(derived.bridgeResidual!)}).</p>}
        <div className="slip-takeaway">{derived.takeaway}</div>
      </>}
    </section></div>
  </div>;
}

export function SlipKeyTerms({ data, details, sites = [], today = getNow() }: {
  data: SlipData; details: SlipDetails; sites?: { id: string; floodZone: number | null; total: number }[]; today?: Date;
}) {
  const derived = deriveSlip(data), values = premiumDetailValues(data, details), timeline = timelineGeometry(details, today);
  const floodSite = largestFloodSite(sites), hatch = useId().replace(/:/g, "");
  const maxAggregate = Math.max(...derived.layers.map(layer => layer.maxAggregate ?? layer.limit), 1);
  const todayDate = calendarDate(today);
  const coverRows = [["Type", details.programme], ["Reinsured", [details.cedent, details.city, details.division].filter(Boolean).join(" · ")],
    ["Basis", details.basis], ["Territory", details.territory], ["Currency", details.currency]];
  return <div className="slip-dialog-view slip-key-terms" style={slipThemeStyle}>
    <section className="slip-term-card slip-timeline"><h3>Placement timeline <span className={timeline.days !== undefined && timeline.days <= 7 ? "slip-deadline-attention" : ""}>Today {displayDate(todayDate)} · {timeline.due}</span></h3>
      <div className="slip-timeline-scroll"><div className="slip-timeline-track">
      <div className="slip-timeline-dates">{timeline.events.filter(event => event.position !== undefined).map(event => <div key={event.label}
        className={event.label === "Quote deadline" ? "slip-quote-date" : undefined} style={{ left: `${event.position}%` }}>
        <small>{event.label}</small><strong>{displayDate(event.date)}</strong></div>)}</div>
      <svg viewBox="0 0 1200 30" role="img" aria-label={`Separate placement and cover scales. ${timeline.events.map(event => `${event.label}: ${displayDate(event.date)}`).join("; ")}. Today ${displayDate(todayDate)}.`}>
        <line x1="60" x2={timeline.coverStart * 12} y1="14" y2="14" stroke={theme.line} strokeWidth="3" />
        {details.inception && details.expiry && <line x1={timeline.coverStart * 12} x2={timeline.coverEnd * 12} y1="14" y2="14" stroke={theme.blue} strokeWidth="7" />}
        {timeline.events.filter(event => event.position !== undefined).map(event => <g key={event.label}>
          <circle cx={event.position! * 12} cy="14" r="7" fill={event.label === "Quote deadline" ? theme.accent : event.label === "Expiry" || event.label === "Inception" ? theme.blue : theme.ink} />
        </g>)}
        {timeline.todayPosition !== undefined && timeline.todayPosition >= 0 && timeline.todayPosition <= 100 && <g>
          <line x1={timeline.todayPosition * 12} x2={timeline.todayPosition * 12} y1="3" y2="27" stroke={theme.loss} strokeWidth="2" />
        </g>}
      </svg><div className="slip-timeline-notes">
        {details.inception && details.expiry && <span className="slip-timeline-cover" style={{ left: `${(timeline.coverStart + timeline.coverEnd) / 2}%` }}>
          Cover period · {details.coverMonths === undefined ? "duration not reported" : `${details.coverMonths} months`}{details.basis ? `, ${details.basis}` : ""}
        </span>}
        {timeline.todayPosition !== undefined && <span className="slip-timeline-today" style={{ left: `${timeline.todayPosition}%` }}>Today</span>}
      </div></div></div>
      {timeline.events.filter(event => !event.date && !["Quote deadline", "Firm order"].includes(event.label)).map(event => <p key={event.label}>{event.label}: Not reported</p>)}
    </section>
    <div className="slip-terms-top">
      <section className="slip-term-card"><h3>Cover</h3><dl>{coverRows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || "Not reported"}</dd></div>)}</dl>
        <div className="slip-perils">{details.perils.map(peril => <span key={peril}>{peril}</span>)}</div>
        <p className="slip-increase">Exclusions: {details.exclusions ?? "Not reported"}</p>
      </section>
      <section className="slip-term-card"><h3>Event definition (hours clause)</h3><p>One loss occurrence = losses within the window</p>
        {details.hours.length ? <svg viewBox={`0 0 420 ${details.hours.length * 38 + 45}`} role="img" aria-label={details.hours.map(row => `${row.peril}: ${row.hours} hours`).join("; ")}>
          {details.hours.map((row, index) => <g key={row.peril}><text x="0" y={index * 38 + 24} fontSize="13">{row.peril}</text>
            <rect x="125" y={index * 38 + 8} width={row.hours / Math.max(details.maxHours, 1) * 230} height="24" fill={row.hours === details.maxHours ? theme.accent : theme.blue} />
            <text x={130 + row.hours / Math.max(details.maxHours, 1) * 230} y={index * 38 + 25} fontSize="12">{row.hours}h</text></g>)}
          {[0, details.maxHours / 2, details.maxHours].map(value => <text key={value} x={125 + value / Math.max(details.maxHours, 1) * 230} y={details.hours.length * 38 + 30} fontSize="12" fill={theme.muted}>{amount(value)}h</text>)}
        </svg> : <p className="slip-empty">Hours clauses not reported.</p>}
        {floodSite && details.hours.some(row => /flood/i.test(row.peril)) && <p>Flood window is relevant to the largest reported flood-zone site: {floodSite.id} (ZUERS {floodSite.floodZone}).</p>}
      </section>
      <section className="slip-term-card"><h3>Reinstatements</h3><p>{[...new Set(data.layers.map(layer => layer.reinstatements))].join(" · ")}</p>
        <svg viewBox={`0 0 420 ${derived.layers.length * 50 + 36}`} role="img" aria-label={`Original and reinstated limits. ${derived.layers.map(layer => `${layerName(layer.name)} max aggregate ${layer.maxAggregate === undefined ? "not reported" : amount(layer.maxAggregate)}m`).join("; ")}`}>
          <defs><pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill={theme.hatch} /><line x1="0" x2="0" y1="0" y2="6" stroke={theme.accent} /></pattern></defs>
          {derived.layers.map((layer, index) => <g key={layer.name}><text x="0" y={index * 50 + 28} fontSize="13">{layerName(layer.name)}</text>
            <rect x="48" y={index * 50 + 10} width={layer.limit / maxAggregate * 280} height="25" fill={theme.layers[index % theme.layers.length]} />
            {layer.maxAggregate !== undefined && <rect x={48 + layer.limit / maxAggregate * 280} y={index * 50 + 10} width={(layer.maxAggregate - layer.limit) / maxAggregate * 280} height="25" fill={`url(#${hatch})`} stroke={theme.accent} />}
            <text x={55 + (layer.maxAggregate ?? layer.limit) / maxAggregate * 280} y={index * 50 + 28} fontSize="13">{layer.maxAggregate === undefined ? "N/A" : `${amount(layer.maxAggregate)}m`}</text></g>)}
          <text x="48" y={derived.layers.length * 50 + 24} fontSize="12" fill={theme.muted}>Solid = original · Hatched = reinstated</text>
        </svg><strong>Max aggregate across programme: {derived.maxAggregate === undefined ? "Not reported" : `EUR ${amount(derived.maxAggregate)}m`}</strong>
      </section>
    </div>
    <div className="slip-terms-bottom">
      <section className="slip-term-card"><h3>Premium terms</h3><p>Adjustable on reported GNPI</p>
        <div className="slip-kpis"><Kpi value={details.gnpi === undefined ? "Not reported" : `EUR ${amount(details.gnpi)}m`} label={`Estimated GNPI${details.priorGnpi === undefined ? "" : ` · ${details.priorYear ?? "prior"} actual ${amount(details.priorGnpi)}m`}${values.gnpiChange === undefined ? "" : ` · ${change(values.gnpiChange, 1)}`}`} />
          <Kpi value={values.minimumDeposit === undefined ? "Not reported" : premium(values.minimumDeposit)} label={`Min & deposit${details.minimumPct === undefined ? "" : ` · ${rate(details.minimumPct)} of ${premium(data.deposit)}`}`} /></div>
        <p>Adjustment rate (% GNPI)</p><div className="slip-adjustment-rates">{values.adjustmentRates.map(layer => <div key={layer.name}>{layerName(layer.name)} <strong>{layer.rate === undefined ? "Not reported" : `${(layer.rate * 100).toFixed(2)}%`}</strong></div>)}</div>
        <p>Payment: {values.instalmentAmount === undefined ? "Schedule not reported" : `${details.instalments} × ${premium(values.instalmentAmount)}`}
          {details.paymentDates.length ? ` · ${details.paymentDates.map(displayDate).join(", ")}` : ""}
          {details.paymentDays === undefined ? "" : ` · ${details.paymentDays} days`}</p>
        <p>Brokerage {details.brokerage === undefined ? "not reported" : rate(details.brokerage)} · Adjustment {details.adjustmentDays === undefined ? "timing not reported" : `within ${details.adjustmentDays} days of expiry`}</p>
      </section>
      <section className="slip-term-card"><h3>Clauses</h3><p>{details.clauses.length} clauses · {details.matchedCount} matched to the {organization.name} clause library</p>
        {!details.clauses.length && <p className="slip-empty">Clauses are not present in the extracted slip. Library matches cannot be assessed.</p>}
        <div className="slip-clause-groups">{CLAUSE_GROUPS.map(group => <section key={group}><h4>{group}</h4>
          {details.clauses.filter(clause => clause.group === group).map(clause => <div className="slip-clause-row" key={clause.id}>
            <span className={clause.matched ? "slip-decrease" : "slip-increase"} aria-label={clause.matched ? "Matched" : clause.changed ? "Changed vs expiring" : "Unmatched"}>{clause.matched ? "✓" : "!"}</span>
            <span>{clause.title} · {clause.id}</span></div>)}
        </section>)}</div>
      </section>
    </div>
  </div>;
}
