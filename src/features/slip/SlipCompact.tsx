import { useState } from "react";
import type { SlipData } from "../../submission/visualisation/parseSlip";
import { amount, change, deriveSlip, layerName, premium, rate, type LayerLoss, type OepPoint } from "./slipDerived";
import { LayerTower } from "./LayerTower";
import { slipTheme, slipThemeStyle } from "./slipTheme";
import { ValueSource } from "../../review/Provenance";
import "./slip.css";

export function SlipCompact({ data, ep, aal, losses }: {
  data: SlipData; ep?: OepPoint[]; aal?: number; losses?: LayerLoss[];
}) {
  const derived = deriveSlip(data, { ep, aal, losses });
  const [hoveredLayer, setHoveredLayer] = useState<string>();
  const topFirst = [...derived.layers].reverse();
  const rowHeight = 144, gap = 12, header = 34, footer = 64;
  const height = header + topFirst.length * rowHeight + (topFirst.length - 1) * gap + footer;
  const bandY = (value: number) => height - 20 - value / derived.top * (height - 20 - header);
  return <section className="slip-compact" style={slipThemeStyle} aria-label="Broker slip programme visualisation">
    <div className="slip-kpis">
      <div><strong>EUR {amount(derived.limit)}m</strong><span>limit · top {amount(derived.top)}m</span></div>
      <div><strong>{premium(derived.deposit)}</strong><span>deposit premium</span></div>
      <div className={derived.attention && derived.attention.premiumChange! > 0 ? "slip-attention-value" : ""}>
        <strong>{derived.attention ? change(derived.attention.premiumChange!) : "Not available"}</strong>
        <span>{derived.attention ? `${layerName(derived.attention.name)} premium` : "expiring comparison"}</span>
      </div>
    </div>
    <div className="slip-compact-body" style={{ height }}>
      <LayerTower layers={data.layers} retention={derived.retention} top={derived.top}
        oepLines={derived.compactOep} width={146} height={height} showLabels={false}
        hoveredLayer={hoveredLayer} onHover={setHoveredLayer} />
      <svg className="slip-leaders" viewBox={`0 0 18 ${height}`} preserveAspectRatio="none" role="img" aria-label="Leader lines connect tower bands to matching layer cards">
        {topFirst.map((layer, index) => <line key={layer.name} x1="-12" x2="18"
          y1={bandY(layer.attachment + layer.limit / 2)} y2={header + index * (rowHeight + gap) + rowHeight / 2}
          stroke={slipTheme.line} strokeWidth="1.5" />)}
      </svg>
      <div className="slip-layer-cards" style={{ paddingTop: header }}>
        {topFirst.map(layer => <article key={layer.name} tabIndex={0}
          className={`slip-layer-card${layer.changed ? " slip-layer-changed" : ""}${hoveredLayer === layer.name ? " slip-layer-hovered" : ""}`}
          style={{ borderLeftColor: slipTheme.layers[data.layers.findIndex(value => value.name === layer.name) % slipTheme.layers.length], minHeight: rowHeight }}
          aria-label={`${layerName(layer.name)} layer details`}
          onMouseEnter={() => setHoveredLayer(layer.name)} onMouseLeave={() => setHoveredLayer(undefined)}
          onFocus={() => setHoveredLayer(layer.name)} onBlur={() => setHoveredLayer(undefined)}>
          <h3><ValueSource path={`/layers/${data.layers.find(item => item.name === layer.name)?.sourceIndex ?? data.layers.findIndex(item => item.name === layer.name)}`} label={`${layer.name} terms`}>
            {layerName(layer.name)} <span>{amount(layer.limit)} xs {amount(layer.attachment)}</span>
          </ValueSource></h3>
          {layer.added && <span className="slip-change-pill">+{amount(layer.added.amount)}m vs {amount(layer.prior!.limit)} xs {amount(layer.prior!.attachment)}</span>}
          <div className="slip-layer-figures">
            <div><span>Rate on line</span><strong>{rate(layer.rate)}</strong>
              {layer.prior ? <small className={layer.rate < layer.prior.rate ? "slip-decrease" : layer.rate > layer.prior.rate ? "slip-increase" : ""}>
                {layer.rate < layer.prior.rate ? "↓" : layer.rate > layer.prior.rate ? "↑" : "="} from {rate(layer.prior.rate)}
              </small> : <small>Expiring not available</small>}
            </div>
            <div><span>Deposit</span><strong>{premium(layer.deposit)}</strong></div>
          </div>
        </article>)}
        <div className="slip-compact-retention"><strong>Retention EUR {amount(derived.retention)}m</strong><span>{derived.aalNote}</span></div>
      </div>
    </div>
    <p className="slip-chart-caption">Tower drawn to scale. Hatched = new limit vs expiring. Red dashed = blended OEP.</p>
  </section>;
}
