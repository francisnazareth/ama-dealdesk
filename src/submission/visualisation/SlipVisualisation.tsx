import { InputCardVisualiser, type InputCardUploadProps } from "./InputCardVisualiser";
import { money, percent, short, parseSlip, slipFindings, type SlipData } from "./parseSlip";
export type { SlipData } from "./parseSlip";
import "./slip.css";
export function SlipTower({ data, compact = false, ep }: {
  data: SlipData; compact?: boolean; ep?: { returnPeriod: number; oepBlended: number }[];
}) {
  if (compact) return <div className="slip-compact-tower" style={{ gridTemplateRows: [...data.layers].reverse().map(layer => `${layer.limit}fr`).concat(`${data.retention}fr`).join(" ") }}>
    {[...data.layers].reverse().map(layer => <div key={layer.name} className={`slip-compact-layer ${layer.prior && layer.limit !== layer.prior.limit ? "changed" : ""}`}>
      <strong>{short(layer.name)} {money(layer.limit)} xs {money(layer.attachment)}</strong>
      <span>{percent(layer.rate)} {layer.prior ? `${layer.rate < layer.prior.rate ? "\u2193" : layer.rate > layer.prior.rate ? "\u2191" : "="} exp ${percent(layer.prior.rate)}` : "(expiring not available)"}</span>
      {layer.prior && layer.limit !== layer.prior.limit && <small>was {money(layer.prior.limit)} xs {money(layer.prior.attachment)}</small>}
    </div>)}
    <div className="slip-retention"><strong>Retention EUR {money(data.retention)}m</strong></div>
  </div>;
  const y = (value: number) => 500 - value / data.top * 450;
  const ticks = [...new Set([0, data.retention, ...data.layers.map(layer => layer.exhaustion)])];
  const markers = ep?.filter(point => [10, 25, 50, 100, 250].includes(point.returnPeriod));
  return <div className="slip-full-tower">
    {!ep?.length && <p className="input-provenance">Load cat model outputs to overlay return periods</p>}
    <svg viewBox="0 0 960 550" role="img" aria-label="Proposed layer tower with model return periods">
      {ticks.map(tick => <g key={tick}><line x1={70} x2={750} y1={y(tick)} y2={y(tick)} stroke="#d7dfe8" /><text x={60} y={y(tick) + 5} textAnchor="end">{money(tick)}</text></g>)}
      <text x={15} y={280} transform="rotate(-90 15 280)">EUR m</text>
      <rect x={100} y={y(data.retention)} width={330} height={500 - y(data.retention)} fill="#e4e7ec" />
      <text x={115} y={y(data.retention / 2) + 5}>Retention {money(data.retention)}</text>
      {data.layers.map(layer => <g key={layer.name}>
        <rect x={100} y={y(layer.exhaustion)} width={330} height={y(layer.attachment) - y(layer.exhaustion)}
          fill="#dbe8f9" stroke={layer.prior && layer.limit !== layer.prior.limit ? "#204fa8" : "#52657d"}
          strokeWidth={layer.prior && layer.limit !== layer.prior.limit ? 3 : 1} />
        <text x={115} y={y((layer.attachment + layer.exhaustion) / 2) + 5}>{short(layer.name)} {money(layer.limit)} xs {money(layer.attachment)} · {percent(layer.rate)}</text>
      </g>)}
      {markers?.map(point => <g key={point.returnPeriod} tabIndex={0} aria-label={`1-in-${point.returnPeriod} OEP EUR ${point.oepBlended}m`}>
        <line x1={440} x2={690} y1={y(point.oepBlended)} y2={y(point.oepBlended)} stroke="#204fa8" strokeDasharray="4 4" />
        <circle cx={445} cy={y(point.oepBlended)} r={4} fill="#204fa8" />
        <text x={705} y={y(point.oepBlended) + 5}>1-in-{point.returnPeriod} · {money(point.oepBlended)}m</text>
      </g>)}
    </svg>
    <div className="slip-terms">{data.layers.filter(layer => layer.prior && layer.limit !== layer.prior.limit).map(layer =>
      <span className="slip-changed-note" key={layer.name}>{short(layer.name)}: was {money(layer.prior!.limit)} xs {money(layer.prior!.attachment)}</span>)}</div>
  </div>;
}
function Slope({ label, old, current, format }: { label: string; old: number; current: number; format: (value: number) => string }) {
  const max = Math.max(old, current, .001) * 1.2;
  const y = (value: number) => 95 - value / max * 70;
  return <svg viewBox="0 0 320 125" role="img" aria-label={`${label}: expiring ${format(old)}, proposed ${format(current)}`}>
    <text x={160} y={15} textAnchor="middle">{label}</text>
    <line x1={70} x2={245} y1={y(old)} y2={y(current)} stroke="#204fa8" strokeWidth={3} />
    <circle cx={70} cy={y(old)} r={4} fill="#52657d" /><circle cx={245} cy={y(current)} r={4} fill="#204fa8" />
    <text x={70} y={y(old) - 8} textAnchor="middle">{format(old)}</text><text x={245} y={y(current) - 8} textAnchor="middle">{format(current)}</text>
    <text x={70} y={119} textAnchor="middle">Expiring</text><text x={245} y={119} textAnchor="middle">Proposed</text>
  </svg>;
}
export function SlipComparison({ data }: { data: SlipData }) {
  return <div className="slip-comparison">
    <table><caption>Expiring vs proposed terms</caption><thead><tr><th>Layer</th><th>Expiring ROL</th><th>Proposed ROL</th><th>Expiring premium</th><th>Proposed premium</th></tr></thead>
      <tbody>{data.layers.map(layer => <tr key={layer.name}><th>{layer.name}</th><td>{layer.prior ? percent(layer.prior.rate) : "Not available"}</td><td>{percent(layer.rate)}</td>
        <td>{layer.prior ? `EUR ${money(layer.prior.deposit)}m` : "Not available"}</td><td>EUR {money(layer.deposit)}m</td></tr>)}</tbody></table>
    {data.layers.map(layer => <section key={layer.name}><h3>{layer.name}</h3>
      {layer.prior ? <div className="slip-slopes"><Slope label="Rate on line" old={layer.prior.rate} current={layer.rate} format={percent} />
        <Slope label="Deposit premium (EUR m)" old={layer.prior.deposit} current={layer.deposit} format={money} /></div> : <p>Expiring terms are not available.</p>}
    </section>)}
  </div>;
}
export function SlipTerms({ data }: { data: SlipData }) {
  return <div className="slip-terms">{data.terms.map(term => {
    const changed = term.prior !== undefined && term.value !== term.prior;
    return <article key={term.label} className={changed ? "changed" : ""} tabIndex={0}
      aria-label={`${term.label}: ${term.value}${changed ? `. Previously: ${term.prior}` : ""}`}>
      <h3>{term.label}</h3><p>{term.value}</p>{changed && <span className="slip-term-old" role="tooltip">Previously: {term.prior}</span>}
    </article>;
  })}</div>;
}
const views = [{ value: "tower", label: "Tower + model" }, { value: "comparison", label: "Expiring vs proposed" }, { value: "terms", label: "Key terms" }];
export function SlipInputCard({ modelEp, onData, ...props }: InputCardUploadProps & {
  modelEp?: { returnPeriod: number; oepBlended: number }[]; onData: (data: SlipData | undefined) => void;
}) {
  return <InputCardVisualiser {...props} documentType="broker_slip" waitForExtraction parse={parseSlip}
    views={views} findings={slipFindings} onData={onData}
    renderCompact={data => <SlipTower data={data} compact />}
    renderView={(data, view) => <div className="slip-full-view">{view === "tower" ? <SlipTower data={data} ep={modelEp} />
      : view === "comparison" ? <SlipComparison data={data} /> : <SlipTerms data={data} />}</div>} />;
}
