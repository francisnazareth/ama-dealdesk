import { useId } from "react";
import type { TriangleData } from "./parseLossTriangles";
import { ChartFrame } from "./DevelopmentCurves";
import { chartScale, linePoints } from "./triangleChartHelpers";

export function PaidVsIncurred({ data, year, onYear }: { data: TriangleData; year: number; onYear: (year: number) => void }) {
  const id = useId();
  const incurred = data.incurred.find(row => row.accidentYear === year)?.cumulative ?? [];
  const paid = data.paid.find(row => row.accidentYear === year)?.cumulative ?? [];
  const { x, y } = chartScale(data);
  const segments: number[][] = [];
  data.ages.forEach((_, i) => {
    if (incurred[i] == null || paid[i] == null) return;
    const previous = segments[segments.length - 1];
    if (previous?.[previous.length - 1] === i - 1) previous.push(i);
    else segments.push([i]);
  });
  return <div>
    <label className="triangle-year-select" htmlFor={id}>Accident year
      <select id={id} value={year} onChange={event => onYear(Number(event.target.value))}>
        {data.incurred.filter(row => row.status === "reported").map(row => <option key={row.accidentYear}>{row.accidentYear}</option>)}
      </select>
    </label>
    <div className="triangle-legend"><span className="incurred-key">Incurred = paid + case reserves</span><span className="paid-key">Paid</span><span>Reserves (still to pay)</span></div>
    <ChartFrame data={data} label={`Paid versus incurred for ${year}; shaded gap is reserves still to pay`}>
      {segments.map((indices, index) => <polygon key={index} className="triangle-reserves"
        points={[...indices.map(i => `${x(data.ages[i])},${y(incurred[i]!)}`),
          ...[...indices].reverse().map(i => `${x(data.ages[i])},${y(paid[i]!)}`)].join(" ")} />)}
      <path d={linePoints(data, incurred)} className="triangle-incurred" fill="none" strokeWidth={3} />
      <path d={linePoints(data, paid)} className="triangle-paid" fill="none" strokeWidth={3} />
      {[incurred, paid].map((values, index) => values.map((value, i) => value === null ? null :
        <circle key={`${index}-${i}`} cx={x(data.ages[i])} cy={y(value)} r={4} className={index === 0 ? "triangle-incurred" : "triangle-paid"} />))}
      {segments[0]?.length > 1 && <text x={x(data.ages[segments[0][0]]) + 15}
        y={y((incurred[segments[0][0]]! + paid[segments[0][0]]!) / 2)} className="triangle-reserve-label">Reserves (still to pay)</text>}
    </ChartFrame>
  </div>;
}
