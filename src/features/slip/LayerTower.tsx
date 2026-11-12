import { useId } from "react";
import type { SlipLayer } from "../../submission/visualisation/parseSlip";
import { addedLayerLimit, amount, bandLabelY, layerName, layerTop, rate, returnPeriodLabel, towerTicks, type OepPoint } from "./slipDerived";
import { slipTheme as theme } from "./slipTheme";

export interface LayerTowerProps {
  layers: SlipLayer[];
  retention: number;
  top: number;
  addedLimit?: ReturnType<typeof addedLayerLimit>[];
  oepLines?: OepPoint[];
  aal?: number;
  width: number;
  height?: number;
  showLabels: boolean;
  hoveredLayer?: string;
  onHover?: (name: string | undefined) => void;
}

export function LayerTower({
  layers, retention, top, addedLimit, oepLines = [], aal, width, height = 560,
  showLabels, hoveredLayer, onHover,
}: LayerTowerProps) {
  const hatch = useId().replace(/:/g, "");
  const chartTop = 34, bottom = height - 20;
  const x = showLabels ? 60 : 34;
  const towerWidth = showLabels ? Math.max(100, width * 0.53) : width - x - 12;
  const y = (value: number) => bottom - value / top * (bottom - chartTop);
  const overlays = [...oepLines.filter(point => point.oepBlended >= 0 && point.oepBlended <= top).map(point => ({
    value: point.oepBlended, text: returnPeriodLabel(point), colour: theme.loss,
  })), ...(aal === undefined || aal > top ? [] : [{ value: aal, text: `AAL · ${amount(aal)}m`, colour: theme.muted }])];
  const additions = addedLimit ?? layers.map(addedLayerLimit);
  return (
    <svg className="slip-layer-tower" viewBox={`0 0 ${width} ${height}`} role="img"
      aria-label={`Layer tower in EUR millions, retention ${amount(retention)}, programme top ${amount(top)}. ${layers.map(layer => `${layerName(layer.name)} ${amount(layer.limit)} xs ${amount(layer.attachment)}`).join("; ")}.${overlays.length ? ` ${overlays.map(line => line.text).join("; ")}.` : ""}`}>
      <defs><pattern id={hatch} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="7" height="7" fill={theme.hatch} /><line x1="0" x2="0" y1="0" y2="7" stroke={theme.accent} strokeWidth="2" />
      </pattern></defs>
      <text x="0" y="15" fill={theme.muted} fontSize={showLabels ? 14 : 12}>EUR m</text>
      {towerTicks(layers, retention, top).map(tick => <g key={tick}>
        <line x1={x - 7} x2={x} y1={y(tick)} y2={y(tick)} stroke={theme.muted} />
        <text x={x - 10} y={y(tick) + 4} textAnchor="end" fill={theme.muted} fontSize={showLabels ? 14 : 12}>{amount(tick)}</text>
      </g>)}
      <rect x={x} y={y(retention)} width={towerWidth} height={bottom - y(retention)} fill={theme.retention} stroke={theme.line} />
      {retention > 0 && <text x={x + 5} y={y(retention / 2) + 4} fill={theme.muted} fontSize={showLabels ? 14 : 12}>
        {showLabels ? `Retention ${amount(retention)}` : "Retention"}
      </text>}
      {layers.map((layer, index) => {
        const addition = additions.find(value => value?.name === layer.name);
        const changed = !!layer.prior && (layer.limit !== layer.prior.limit || layer.attachment !== layer.prior.attachment);
        const labelY = bandLabelY(y(layer.attachment + layer.limit / 2), y(layerTop(layer)), y(layer.attachment), overlays.map(line => y(line.value)));
        return <g key={layer.name} data-layer={layer.name} role="group"
          aria-label={`${layerName(layer.name)} ${amount(layer.limit)} xs ${amount(layer.attachment)}, rate on line ${rate(layer.rate)}`}
          tabIndex={onHover ? 0 : undefined}
          onMouseEnter={() => onHover?.(layer.name)} onMouseLeave={() => onHover?.(undefined)}
          onFocus={() => onHover?.(layer.name)} onBlur={() => onHover?.(undefined)}>
          <rect data-band={layer.name} x={x} y={y(layerTop(layer))} width={towerWidth} height={y(layer.attachment) - y(layerTop(layer))}
            fill={theme.layers[index % theme.layers.length]} stroke="white" strokeWidth="2" />
          {addition && <rect x={x} y={y(addition.to)} width={towerWidth} height={y(addition.from) - y(addition.to)} fill={`url(#${hatch})`} />}
          {(changed || hoveredLayer === layer.name) && <rect x={x} y={y(layerTop(layer))} width={towerWidth} height={y(layer.attachment) - y(layerTop(layer))}
            fill="none" stroke={changed ? theme.accent : theme.blue} strokeWidth="2" />}
          {showLabels && labelY !== undefined && <text x={x + 10} y={labelY} fill={theme.ink} fontSize="14" fontWeight="600">
            {layerName(layer.name)} {amount(layer.limit)} xs {amount(layer.attachment)} · {rate(layer.rate)}
          </text>}
          {showLabels && addition && <g>
            <rect x={x + towerWidth - 102} y={y(addition.to) + 7} width="94" height="23" rx="12" fill={theme.accent} />
            <text x={x + towerWidth - 55} y={y(addition.to) + 23} fill={theme.ink} fontSize="12" textAnchor="middle" fontWeight="700">+{amount(addition.amount)}m new</text>
          </g>}
        </g>;
      })}
      {overlays.map(line => <g key={line.text}>
        <line x1={x - 5} x2={showLabels ? x + towerWidth + 18 : width - 3} y1={y(line.value)} y2={y(line.value)} stroke={line.colour} strokeDasharray="5 4" />
        {showLabels && <circle cx={x + towerWidth + 19} cy={y(line.value)} r="4" fill={line.colour} />}
        <text x={showLabels ? x + towerWidth + 28 : width - 3} y={y(line.value) + (showLabels ? 4 : -7)}
          textAnchor={showLabels ? "start" : "end"} fill={line.colour} fontSize={showLabels ? 14 : 12} fontWeight={line.colour === theme.loss ? 600 : 400}
          stroke={showLabels ? undefined : theme.card} strokeWidth={showLabels ? undefined : 3} paintOrder="stroke">{line.text}</text>
      </g>)}
    </svg>
  );
}
