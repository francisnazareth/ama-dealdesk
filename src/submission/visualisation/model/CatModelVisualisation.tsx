import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ProgrammeLayer } from "../types";
import { modelLayersDiffer, modelNumber as fmt, type CatModelData, type CatModelEp } from "./parseCatModel";
import "./model.css";

// eslint-disable-next-line react-refresh/only-export-components -- The shared visualiser entry point exposes its parser API.
export { parseCatModel, CAT_MODEL_VIEWS, catModelFindings, catModelProvenance } from "./parseCatModel";
export type { CatModelData, CatModelEp, CatModelAal, CatModelLayer, CatModelRun } from "./parseCatModel";

type Props = { data: CatModelData; compact?: boolean; view?: string; slipLayers?: ProgrammeLayer[] };
type Tooltip = { key: string; text: string };
const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
const period = (probability: number) => probability > 0 ? `1 in ${fmt(1 / probability)} years` : "0% (no finite return period)";
const niceMax = (value: number) => {
  if (value <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(value)) / 2;
  return Math.ceil(value / step) * step;
};

function useChartWidth(compact: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(compact ? 300 : 760);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      if (node.clientWidth > 0) setWidth(node.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

function Legend({ blend = false }: { blend?: boolean }) {
  return <div className="cat-model-legend" aria-label="Model legend">
    <span><i className="cat-model-swatch cat-model-a" />Model A</span>
    <span><i className="cat-model-swatch cat-model-b" />Model B</span>
    {blend && <span><i className="cat-model-swatch cat-model-blend" />Blended</span>}
  </div>;
}

function ChartShell({ compact, children, tooltip, tooltipId }: {
  compact: boolean; children: ReactNode; tooltip: Tooltip | null; tooltipId: string;
}) {
  return <div className={`cat-model-chart-shell${compact ? " cat-model-chart-shell-compact" : ""}`}>
    {children}
    <div id={tooltipId} role="tooltip" className={`cat-model-tooltip${tooltip ? " cat-model-tooltip-visible" : ""}`}>
      {tooltip?.text}
    </div>
  </div>;
}

function EpChart({ data, compact, slipLayers }: Props & { compact: boolean }) {
  const [basis, setBasis] = useState<"oep" | "aep">("oep");
  const [tooltip, setTooltip] = useState<Tooltip | null>(null);
  const tooltipId = useId();
  const { ref, width } = useChartWidth(compact);
  const height = compact ? 200 : 360;
  const left = compact ? 36 : 46, right = 10, top = 23, bottom = 32;
  const plotWidth = Math.max(1, width - left - right), plotHeight = height - top - bottom;
  const layers = [...(slipLayers?.length ? slipLayers : data.layers)].sort((a, b) => a.attachment - b.attachment);
  const minRp = Math.min(2, ...data.ep.map(row => row.returnPeriod));
  const maxRp = Math.max(1000, ...data.ep.map(row => row.returnPeriod));
  const selected = compact ? "oep" : basis;
  const val = (row: CatModelEp, model: "A" | "B" | "Blended") => row[`${selected}${model}`];
  const maxLoss = niceMax(Math.max(...layers.map(layer => layer.exhaustion), ...data.ep.flatMap(row =>
    compact ? [row.oepBlended] : [val(row, "A"), val(row, "B"), val(row, "Blended")])));
  const x = (rp: number) => left + Math.log(rp / minRp) / Math.log(maxRp / minRp) * plotWidth;
  const y = (loss: number) => top + (1 - loss / maxLoss) * plotHeight;
  const bands = [
    ...(layers[0]?.attachment > 0 ? [{ name: "Retention", attachment: 0, exhaustion: layers[0].attachment }] : []),
    ...layers,
  ];
  const labelPositions = bands.reduce<number[]>((positions, band) => {
    const centre = y((band.attachment + band.exhaustion) / 2);
    positions.push(positions.length ? Math.min(centre, positions[positions.length - 1] - 14) : centre);
    return positions;
  }, []);
  const values = (row: CatModelEp) => `1-in-${fmt(row.returnPeriod)} ${selected.toUpperCase()}: A €${fmt(val(row, "A"))}m; B €${fmt(val(row, "B"))}m; blended €${fmt(val(row, "Blended"))}m`;
  return <div className="cat-model-ep">
    {!compact && <div className="cat-model-controls" role="group" aria-label="Exceedance probability basis">
      {(["oep", "aep"] as const).map(value => <button type="button" key={value} aria-pressed={basis === value}
        onClick={() => { setBasis(value); setTooltip(null); }}>{value.toUpperCase()}</button>)}
      <Legend blend />
    </div>}
    <ChartShell compact={compact} tooltip={tooltip} tooltipId={tooltipId}>
      <div ref={ref} className="cat-model-viewport">
        <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}
          role="group" aria-label={`${selected.toUpperCase()} ${compact ? "blended curve" : "model curves"}, logarithmic return period, EUR millions`}>
          <text x={left} y={14} className="cat-model-axis-title">{compact ? "Blended OEP · EUR m" : "Loss · EUR m"}</text>
          {bands.map((band, index) => <g key={`${band.name}-${index}`} className="cat-model-band">
            <title>{band.name}: €{fmt(band.attachment)}m–€{fmt(band.exhaustion)}m</title>
            <rect x={left} y={y(band.exhaustion)} width={plotWidth} height={y(band.attachment) - y(band.exhaustion)}
              className={index % 2 ? "cat-model-band-odd" : "cat-model-band-even"} />
            <line x1={left} x2={width - right} y1={y(band.exhaustion)} y2={y(band.exhaustion)} />
            <text x={width - right - 4} y={labelPositions[index] + 4} textAnchor="end">
              {compact ? band.name.replace(/^Layer /, "L") : band.name}
            </text>
          </g>)}
          {[0, 1, 2, 3, 4, 5].map(tick => <g key={tick} className="cat-model-axis">
            <text x={left - 5} y={y(maxLoss * tick / 5) + 4} textAnchor="end">{fmt(maxLoss * tick / 5)}</text>
          </g>)}
          <line className="cat-model-axis-line" x1={left} x2={width - right} y1={y(0)} y2={y(0)} />
          {[2, 10, 100, 1000].filter(rp => rp >= minRp && rp <= maxRp).map((rp, i) =>
            <g key={rp} className="cat-model-axis">
              <line x1={x(rp)} x2={x(rp)} y1={y(0)} y2={y(0) + 4} />
              <text x={x(rp)} y={height - 16} textAnchor={i === 0 ? "start" : rp === maxRp ? "end" : "middle"}>{rp}</text>
            </g>)}
          <text x={left + plotWidth / 2} y={height - 2} textAnchor="middle" className="cat-model-axis-title">Return period · years (log)</text>
          {(compact ? ["Blended"] as const : ["A", "B", "Blended"] as const).map(model =>
            <path key={model} className={`cat-model-line cat-model-line-${model.toLowerCase()}`}
              d={data.ep.map((row, i) => `${i ? "L" : "M"}${x(row.returnPeriod)},${y(val(row, model))}`).join(" ")} />)}
          {data.ep.map(row => {
            const key = String(row.returnPeriod), label = values(row);
            return <g key={key} tabIndex={0} role="img" aria-label={label}
              aria-describedby={tooltip?.key === key ? tooltipId : undefined}
              className="cat-model-point" onFocus={() => setTooltip({ key, text: label })}
              onBlur={() => setTooltip(null)} onMouseEnter={() => setTooltip({ key, text: label })}
              onMouseLeave={() => setTooltip(null)} onKeyDown={event => { if (event.key === "Escape") setTooltip(null); }}>
              <title>{label}</title>
              <circle cx={x(row.returnPeriod)} cy={y(val(row, "Blended"))} r={compact ? 8 : 10} className="cat-model-hit" />
              <circle cx={x(row.returnPeriod)} cy={y(val(row, "Blended"))} r={compact ? 2.5 : 4} className="cat-model-marker" />
            </g>;
          })}
        </svg>
      </div>
    </ChartShell>
    {!compact && <p className="cat-model-note">OEP: largest event in a year. AEP: all events combined. Bands: {slipLayers?.length ? "parsed slip" : "model layer loss cost"}. Hover or focus a point for all three model values.</p>}
  </div>;
}

function LayerChart({ data }: { data: CatModelData }) {
  const { ref, width } = useChartWidth(false);
  const [tooltip, setTooltip] = useState<Tooltip | null>(null);
  const tooltipId = useId();
  const height = 300, left = 44, right = 12, top = 24, bottom = 32;
  const max = niceMax(Math.max(...data.layerLossCost.flatMap(row => [row.elA, row.elB, row.elBlended])));
  const y = (loss: number) => top + (height - top - bottom) * (1 - loss / max);
  const groupWidth = Math.max(1, width - left - right) / data.layerLossCost.length;
  const barWidth = Math.min(30, groupWidth * .25);
  return <div className="cat-model-layer-view">
    <Legend blend />
    <ChartShell compact={false} tooltip={tooltip} tooltipId={tooltipId}>
      <div ref={ref} className="cat-model-viewport">
        <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Expected layer loss by model, EUR millions">
          <text x={left} y={14} className="cat-model-axis-title">Expected loss · EUR m</text>
          {[0, 1, 2, 3, 4].map(tick => <g className="cat-model-axis" key={tick}>
            <line x1={left} x2={width - right} y1={y(max * tick / 4)} y2={y(max * tick / 4)} />
            <text x={left - 5} y={y(max * tick / 4) + 4} textAnchor="end">{fmt(max * tick / 4)}</text>
          </g>)}
          {data.layerLossCost.map((row, i) => {
            const x = left + groupWidth * (i + .5);
            const label = `${row.name}: A €${fmt(row.elA)}m; B €${fmt(row.elB)}m; blended €${fmt(row.elBlended)}m; loss on line ${percent(row.lossOnLine)}. Attachment A ${period(row.pAttachA)}, B ${period(row.pAttachB)}. Exhaustion A ${period(row.pExhaustA)}, B ${period(row.pExhaustB)}.`;
            return <g key={row.name} tabIndex={0} role="img" aria-label={label}
              aria-describedby={tooltip?.key === row.name ? tooltipId : undefined} className="cat-model-bar-group"
              onFocus={() => setTooltip({ key: row.name, text: label })} onBlur={() => setTooltip(null)}
              onMouseEnter={() => setTooltip({ key: row.name, text: label })} onMouseLeave={() => setTooltip(null)}
              onKeyDown={event => { if (event.key === "Escape") setTooltip(null); }}>
              <title>{label}</title>
              <rect x={x - barWidth - 2} y={y(row.elA)} width={barWidth} height={y(0) - y(row.elA)} className="cat-model-bar-a" />
              <rect x={x + 2} y={y(row.elB)} width={barWidth} height={y(0) - y(row.elB)} className="cat-model-bar-b" />
              <line x1={x - barWidth - 4} x2={x + barWidth + 4} y1={y(row.elBlended)} y2={y(row.elBlended)} className="cat-model-blend-tick" />
              <circle cx={x} cy={y(row.elBlended)} r={4} className="cat-model-marker" />
              <text x={x} y={height - 12} textAnchor="middle" className="cat-model-axis-title">{row.name.replace(/^Layer /, "L")}</text>
            </g>;
          })}
        </svg>
      </div>
    </ChartShell>
    <div className="cat-model-layer-details" aria-label="Layer loss cost and return periods">
      {data.layerLossCost.map(row => <section key={row.name}>
        <h4>{row.name} · {fmt(row.limit)} xs {fmt(row.attachment)}</h4>
        <p>Blended EL €{fmt(row.elBlended)}m · LoL {percent(row.lossOnLine)}</p>
        <p>Attachment — A {period(row.pAttachA)}; B {period(row.pAttachB)}</p>
        <p>Exhaustion — A {period(row.pExhaustA)}; B {period(row.pExhaustB)}</p>
      </section>)}
    </div>
  </div>;
}

function AalChart({ data }: { data: CatModelData }) {
  const { ref, width } = useChartWidth(false);
  const [tooltip, setTooltip] = useState<Tooltip | null>(null);
  const tooltipId = useId();
  const rows = data.aal.filter(row => !/^total$/i.test(row.peril)).sort((a, b) => b.blended - a.blended);
  const height = rows.length * 68 + 55, left = 8, right = 15, top = 30;
  const max = niceMax(Math.max(...rows.flatMap(row => [row.a, row.b])));
  const x = (value: number) => left + (width - left - right) * value / max;
  return <div className="cat-model-aal-view">
    <Legend />
    <p className="cat-model-note">Sorted by blended AAL. Reported total: A €{fmt(data.aalTotal.a)}m · B €{fmt(data.aalTotal.b)}m · blended €{fmt(data.aalTotal.blended)}m.</p>
    <ChartShell compact={false} tooltip={tooltip} tooltipId={tooltipId}>
      <div ref={ref} className="cat-model-viewport">
        <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label="AAL by peril, models A and B, sorted by blended AAL">
          <text x={left} y={14} className="cat-model-axis-title">Average annual loss · EUR m</text>
          {rows.map((row, i) => {
            const y = top + i * 68;
            const label = `${row.peril}: A €${fmt(row.a)}m; B €${fmt(row.b)}m; blended €${fmt(row.blended)}m. Model B basis: ${row.modelBBasis || "not supplied"}.`;
            return <g key={row.peril} tabIndex={0} role="img" aria-label={label}
              aria-describedby={tooltip?.key === row.peril ? tooltipId : undefined} className="cat-model-bar-group"
              onFocus={() => setTooltip({ key: row.peril, text: label })} onBlur={() => setTooltip(null)}
              onMouseEnter={() => setTooltip({ key: row.peril, text: label })} onMouseLeave={() => setTooltip(null)}
              onKeyDown={event => { if (event.key === "Escape") setTooltip(null); }}>
              <title>{label}</title>
              <text x={left} y={y} className="cat-model-axis-title">{row.peril}</text>
              <rect x={left} y={y + 6} width={x(row.a) - left} height={13} className="cat-model-bar-a" />
              <rect x={left} y={y + 22} width={x(row.b) - left} height={13} className="cat-model-bar-b" />
            </g>;
          })}
          {[0, 1, 2, 3, 4].map((tick, i) => <text key={tick} x={x(max * tick / 4)} y={height - 5}
            className="cat-model-axis-title" textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}>{fmt(max * tick / 4)}</text>)}
        </svg>
      </div>
    </ChartShell>
    <p className="cat-model-note">Hover or focus a peril for its reported values and Model B basis.</p>
  </div>;
}

export function CatModelVisualisation({ data, compact = false, view = "ep", slipLayers }: Props) {
  const mismatch = modelLayersDiffer(data, slipLayers);
  return <div className={`cat-model${compact ? " cat-model-compact" : ""}`}>
    {!compact && mismatch && <p className="cat-model-mismatch" role="status">Model layers differ from slip</p>}
    {compact || view === "ep" ? <EpChart data={data} compact={compact} slipLayers={slipLayers} />
      : view === "layers" ? <LayerChart data={data} />
        : view === "aal" ? <AalChart data={data} />
          : <p className="cat-model-note" role="status">This catastrophe model view is unavailable.</p>}
  </div>;
}
