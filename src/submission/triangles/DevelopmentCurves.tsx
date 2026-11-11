import type { ReactNode } from "react";
import { type TriangleData, yearLabel } from "./parseLossTriangles";
import { chartScale, linePoints, TRIANGLE_CHART } from "./triangleChartHelpers";

const { left: LEFT, top: TOP, width: WIDTH, height: HEIGHT } = TRIANGLE_CHART;
export function ChartFrame({ data, label, children }: { data: TriangleData; label: string; children: ReactNode }) {
  const { x, y, maxValue } = chartScale(data);
  return <div className="triangle-svg-scroll">
    <svg viewBox="0 0 960 465" className="triangle-chart" role="img" aria-label={label}>
      {[0, 1, 2, 3, 4].map(tick => {
        const value = tick * maxValue / 4;
        return <g key={tick}><line x1={LEFT} x2={LEFT + WIDTH} y1={y(value)} y2={y(value)} className="triangle-axis" />
          <text x={LEFT - 10} y={y(value) + 5} textAnchor="end">{value.toFixed(0)}</text></g>;
      })}
      {data.ages.map(age => <g key={age}><line x1={x(age)} x2={x(age)} y1={TOP} y2={TOP + HEIGHT} className="triangle-axis" />
        <text x={x(age)} y={TOP + HEIGHT + 25} textAnchor="middle">{age}</text></g>)}
      <text x={LEFT + WIDTH / 2} y={455} textAnchor="middle">Development age (months)</text>
      <text transform="translate(18 215) rotate(-90)" textAnchor="middle">EUR m</text>
      {children}
    </svg>
  </div>;
}
export function DevelopmentCurves({ data, basis, highlightedYear, onHighlight }: {
  data: TriangleData; basis: "incurred" | "paid"; highlightedYear: number; onHighlight: (year: number) => void;
}) {
  const { x, y } = chartScale(data);
  const rows = data[basis].filter(row => row.status === "reported");
  return <div className="triangle-curves">
    <div className="triangle-legend" aria-label="Highlight accident year">
      {rows.map(row => <button type="button" key={row.accidentYear} aria-pressed={highlightedYear === row.accidentYear}
        onClick={() => onHighlight(row.accidentYear)}>{yearLabel(data, row.accidentYear)}</button>)}
    </div>
    <ChartFrame data={data} label={`${basis} development curves; highlighted ${yearLabel(data, highlightedYear)}`}>
      {[...rows].sort((a, b) => Number(a.accidentYear === highlightedYear) - Number(b.accidentYear === highlightedYear)).map(row => {
        const values = row.cumulative ?? [];
        const lastIndex = values.reduce<number>((last, value, i) => value === null ? last : i, -1);
        const highlighted = row.accidentYear === highlightedYear;
        return <g key={row.accidentYear} className={highlighted ? "triangle-line highlighted" : "triangle-line"}
          role="button" tabIndex={0} aria-label={`Highlight ${yearLabel(data, row.accidentYear)}`}
          aria-pressed={highlighted} onClick={() => onHighlight(row.accidentYear)}
          onKeyDown={event => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onHighlight(row.accidentYear); }
          }}>
          <path d={linePoints(data, values)} fill="none" strokeWidth={highlighted ? 4 : 2} />
          <path d={linePoints(data, values)} fill="none" stroke="transparent" strokeWidth={16} className="triangle-line-hit" />
          {values.map((value, i) => value === null ? null : <circle key={i} cx={x(data.ages[i])} cy={y(value)} r={highlighted ? 5 : 3} />)}
          {lastIndex >= 0 && <text x={x(data.ages[lastIndex]) + 10} y={y(values[lastIndex]!) - 8}>
            {highlighted ? yearLabel(data, row.accidentYear) : row.accidentYear}
          </text>}
        </g>;
      })}
    </ChartFrame>
  </div>;
}
