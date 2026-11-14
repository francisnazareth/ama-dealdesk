import { Fragment, useEffect, useRef, useState } from "react";
import { formatDate, isCalendarDate } from "../../../server/clock.mjs";
import { X } from "lucide-react";
import { DevelopmentCurves } from "./DevelopmentCurves";
import { PaidVsIncurred } from "./PaidVsIncurred";
import { largestYear, type TriangleData } from "./parseLossTriangles";
import { TriangleHeatmap } from "./TriangleHeatmap";

export function TriangleExplorer({ data, view, initialEventYear }: {
  data: TriangleData; view: string; initialEventYear?: number;
}) {
  const eventHeading = useRef<HTMLHeadingElement>(null);
  const selectedCell = useRef<HTMLButtonElement>();
  const [basis, setBasis] = useState<"incurred" | "paid">("incurred");
  const [highlightedYear, setHighlightedYear] = useState(() => largestYear(data));
  const [year, setYear] = useState(() => largestYear(data));
  const [eventYear, setEventYear] = useState(initialEventYear);
  useEffect(() => { if (eventYear !== undefined) eventHeading.current?.focus(); }, [eventYear]);
  const events = data.events.filter(event => event.accidentYear === eventYear);
  return <>
    <div className="triangle-toolbar">
      <div className="triangle-basis" role="group" aria-label="Loss basis">
        {(["incurred", "paid"] as const).map(value => <button type="button" key={value} aria-pressed={basis === value}
          disabled={view === "comparison"} onClick={() => setBasis(value)}>{value === "incurred" ? "Incurred" : "Paid"}</button>)}
      </div>
      <span className="input-provenance">Valuation {isCalendarDate(data.valuationDate)
        ? formatDate(data.valuationDate) : data.valuationDate || "not reported"}</span>
    </div>
    <div className="triangle-dialog-body">
      <div className="triangle-full-chart">
        {view === "heatmap" && <TriangleHeatmap data={data} basis={basis} onSelect={(year, cell) => {
          selectedCell.current = cell; setEventYear(year);
        }} />}
        {view === "curves" && <DevelopmentCurves data={data} basis={basis} highlightedYear={highlightedYear} onHighlight={setHighlightedYear} />}
        {view === "comparison" && <PaidVsIncurred data={data} year={year} onYear={setYear} />}
      </div>
      {view === "heatmap" && eventYear !== undefined && <aside className="triangle-events" aria-label={`Events for accident year ${eventYear}`}>
        <header><h3 ref={eventHeading} tabIndex={-1}>{eventYear} events</h3>
          <button type="button" className="triangle-icon-button" aria-label="Close accident year events" onClick={() => {
            setEventYear(undefined); selectedCell.current?.focus();
          }}><X aria-hidden="true" /></button></header>
        {events.length === 0 ? <p>No events listed for this accident year.</p> : events.map((event, i) => <article key={i}>
          <h4>{event.event}</h4>
          <dl><dt>Date of loss</dt><dd>{event.dateOfLoss}</dd><dt>Peril</dt><dd>{event.peril}</dd>
            <dt>Gross indexed</dt><dd>EUR {event.grossIndexed.toFixed(1)}m</dd>
            {Object.entries(event.accountShares ?? {}).map(([account, amount]) => <Fragment key={account}>
              <dt>{account} share</dt><dd>EUR {amount.toFixed(1)}m</dd>
            </Fragment>)}
            {!Object.keys(event.accountShares ?? {}).length && <><dt>Key account shares</dt><dd>Not reported</dd></>}</dl>
        </article>)}
      </aside>}
    </div>
  </>;
}
