import { useId, useState } from "react";
import type { TriangleData } from "./parseLossTriangles";
import { heatmapColour } from "./triangleChartHelpers";

export function TriangleHeatmap({ data, basis = "incurred", compact = false, onSelect }: {
  data: TriangleData;
  basis?: "incurred" | "paid";
  compact?: boolean;
  onSelect: (year: number, cell: HTMLButtonElement) => void;
}) {
  const [tooltip, setTooltip] = useState<{ key: string; text: string } | null>(null);
  const tooltipId = useId();
  const max = Math.max(1, ...data[basis].flatMap(row => row.cumulative ?? []).filter((v): v is number => v !== null));
  return (
    <div className={`triangle-heatmap ${compact ? "compact" : ""}`}>
      <div className="triangle-grid" role="table" aria-label={`${basis === "incurred" ? "Incurred" : "Paid"} cumulative losses, EUR millions`}
        style={{ gridTemplateColumns: `40px repeat(${data.ages.length}, minmax(0, 1fr))` }}>
        <div role="row" className="triangle-grid-row">
          <span role="columnheader" aria-label="Accident year">AY</span>
          {data.ages.map(age => <span role="columnheader" key={age}>{age}<span className="sr-only"> months</span></span>)}
        </div>
        {data[basis].map(row => (
          <div role="row" key={row.accidentYear} className="triangle-grid-row">
            <span role="rowheader">{row.accidentYear}</span>
            {row.status === "missing" ? (
              <span role="cell" className="triangle-missing" style={{ gridColumn: `2 / span ${data.ages.length}` }}>
                {row.accidentYear} missing from submission
              </span>
            ) : data.ages.map((age, i) => {
              const value = row.cumulative?.[i] ?? null;
              if (value === null) return <span role="cell" className="triangle-undeveloped" key={age} aria-label={`${row.accidentYear}, ${age} months: not yet developed`} />;
              const previous = i > 0 ? row.cumulative?.[i - 1] : null;
              const factor = previous !== null && previous !== undefined && previous > 0 ? `${(value / previous).toFixed(2)}x` : "not available";
              const description = `${row.accidentYear} / ${age}m: ${value.toFixed(1)} EUR m; age-to-age factor ${factor}`;
              const key = `${row.accidentYear}-${age}`;
              return (
                <span role="cell" key={age} className="triangle-cell-wrap">
                  <button type="button" className="triangle-cell" style={heatmapColour(value, max)}
                    aria-label={description} aria-describedby={tooltip?.key === key ? tooltipId : undefined}
                    onMouseEnter={() => setTooltip({ key, text: description })} onMouseLeave={() => setTooltip(null)}
                    onFocus={() => setTooltip({ key, text: description })} onBlur={() => setTooltip(null)}
                    onClick={event => onSelect(row.accidentYear, event.currentTarget)}>
                    {value.toFixed(1)}
                  </button>
                </span>
              );
            })}
          </div>
        ))}
      </div>
      {tooltip && <div role="tooltip" id={tooltipId} className="triangle-tooltip">{tooltip.text}</div>}
    </div>
  );
}
