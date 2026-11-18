import { useId, useState, type CSSProperties } from "react";
import { GERMANY_STATES, exposureColour, exposureColours, exposureGroup, project, statePath, treemapGroups } from "./geometry";
import type { ExposureData, ExposureSite, ExposureState } from "./parseExposureSchedule";
import "./exposure.css";
import { ValueSource } from "../../../review/Provenance";

// Single integration entry point; parser implementation remains independent of React.
// eslint-disable-next-line react-refresh/only-export-components
export { parseExposureSchedule, exposureFindings } from "./parseExposureSchedule";
export type { ExposureData, ExposureState, ExposureLoB, ExposureSite } from "./parseExposureSchedule";
export { EXPOSURE_VIEWS } from "./views";

const number = (value: number) => value.toLocaleString("en-GB", { maximumFractionDigits: 0 });
const change = (value: number) => `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;
const stateDetail = (row: ExposureState, data: ExposureData) => `${row.state}: ${data.priorYear} ${number(row.priorTiv)}; ${data.currentYear} ${number(row.currentTiv)}; ${change(row.change)}.`;
const locationQuality = (site: ExposureSite) => site.coordinateSource === "state-centroid"
  ? `${site.geocoding} reported; approximate state-centroid display only — no site coordinates supplied`
  : `${site.geocoding}; CSV coordinates${site.postcodeCentroid ? " — approximate postcode centroid" : ""}`;
const siteDetail = (site: ExposureSite) => `${site.id} · ${site.type} · ${site.location}. PD ${number(site.pd)}; BI ${number(site.bi)}; total ${number(site.total)}. ZUERS ${site.floodZone ?? "unknown"}. ${locationQuality(site)}.${site.note ? ` ${site.note}.` : ""}`;
const shortState = (state: string) => ({
  "Lower Saxony": "Lower Saxony", "North Rhine-Westphalia": "NRW",
  "Mecklenburg-Western Pomerania": "Meck.-W. Pomerania",
  "Saxony-Anhalt and Brandenburg": "Saxony-A. / Brandenburg",
}[state] ?? state);
const shortLob = (lob: string) => lob.replace("Farm buildings and contents", "Farm buildings")
  .replace("Greenhouses and horticulture", "Greenhouses").replace("Agribusiness (storage, trade, retail)", "Agribusiness")
  .replace("Agri-processing and feed", "Processing / feed");

function CompactExposure({ data }: { data: ExposureData }) {
  const maximum = Math.max(...data.states.flatMap(row => [row.priorTiv, row.currentTiv]), 1);
  return <section className="exposure-viz exposure-compact" aria-label="State exposure comparison">
    <div className="exposure-summary"><strong><ValueSource path="/tiv" label="Intake TIV">{number(data.currentTotal)}</ValueSource></strong><span>{data.currentYear} TIV · {change(data.change)}</span></div>
    <div className="exposure-legend"><span><i className="exposure-light" />{data.priorYear}</span><span><i className="exposure-dark" />{data.currentYear}</span><span><i className="exposure-accent" />Change &gt;8%</span></div>
    <div className="exposure-mini-bars">
      {data.states.map(row => <div key={row.state} className="exposure-mini-row" tabIndex={0} role="img"
        aria-label={stateDetail(row, data)} title={stateDetail(row, data)}>
        <span className="exposure-mini-label">{shortState(row.state)}</span>
        <span className="exposure-bar-pair" aria-hidden="true">
          <i className="exposure-light" style={{ width: `${row.priorTiv / maximum * 100}%` }} />
          <i className={row.change > 0.08 ? "exposure-accent" : "exposure-dark"} style={{ width: `${row.currentTiv / maximum * 100}%` }} />
        </span>
        <span className={row.change > 0.08 ? "exposure-change-high" : ""}>{change(row.change)}</span>
        <span className="exposure-focus-detail">{stateDetail(row, data)}</span>
      </div>)}
    </div>
  </section>;
}

function StateTable({ rows, title, data }: { rows: ExposureState[]; title: string; data: ExposureData }) {
  return <section className="exposure-table-section"><h3>{title}</h3>
    <div className="exposure-table-scroll"><table><caption className="exposure-sr-only">{title}, TIV comparison in EUR millions</caption>
      <thead><tr><th scope="col">State / group</th><th scope="col">{data.priorYear}</th><th scope="col">{data.currentYear}</th><th scope="col">Change</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.state}><th scope="row">{row.state}</th><td>{number(row.priorTiv)}</td>
        <td>{number(row.currentTiv)}</td><td className={row.change > 0.08 ? "exposure-change-high" : ""}>{change(row.change)}</td></tr>)}</tbody>
    </table></div>
  </section>;
}

function ExposureMap({ data }: { data: ExposureData }) {
  const [mode, setMode] = useState<"tiv" | "change">("tiv");
  const [detail, setDetail] = useState("Focus or hover a state or site to inspect exposure and geocoding.");
  const detailId = useId();
  const maximum = Math.max(...data.states.map(row => row.currentTiv), 1);
  const maxSite = Math.max(...data.sites.map(row => row.total), 1);
  return <div className="exposure-map-view">
    <div className="exposure-map-toolbar"><h3>German state exposure</h3><div role="group" aria-label="Map shading">
      <button type="button" aria-pressed={mode === "tiv"} onClick={() => setMode("tiv")}>{data.currentYear} TIV</button>
      <button type="button" aria-pressed={mode === "change"} onClick={() => setMode("change")}>{data.priorYear}–{data.currentYear} change</button>
    </div></div>
    <div className="exposure-map-layout">
      <div className="exposure-map-canvas">
        <svg viewBox="0 0 640 760" className="exposure-map" aria-label={`Offline map of Germany with ${data.accountName} top sites`} role="group"
          onKeyDown={event => { if (event.key === "Escape") setDetail("Focus or hover a state or site to inspect exposure and geocoding."); }}>
          {GERMANY_STATES.map(feature => {
            const row = exposureGroup(feature.properties.name, data.states);
            const label = `${feature.properties.name}. ${row ? stateDetail(row, data) : "No exposure data."}${row && row.state !== feature.properties.name ? " Shared group total, not a separate allocation to this state." : ""}`;
            return <path key={feature.properties.iso} d={statePath(feature)} tabIndex={0} role="img" aria-label={label} aria-describedby={detailId}
              fill={row ? exposureColour(row.change, row.currentTiv, maximum, mode) : "#e4e6e9"} fillRule="evenodd"
              onFocus={() => setDetail(label)} onMouseEnter={() => setDetail(label)}><title>{label}</title></path>;
          })}
          {data.sites.map((site, index) => {
            const [anchorX, anchorY] = project(site.longitude, site.latitude);
            const approximate = site.coordinateSource === "state-centroid";
            // Separate schematic anchors so that co-located approximate sites remain selectable.
            const angle = index * 2.4;
            const x = anchorX + (approximate ? Math.cos(angle) * (32 + index * 2) : 0);
            const y = anchorY + (approximate ? Math.sin(angle) * (32 + index * 2) : 0);
            const radius = Math.sqrt(site.total / maxSite) * 24;
            const label = siteDetail(site);
            return <g key={site.id} tabIndex={0} role="img" aria-label={label} aria-describedby={detailId}
              className={`exposure-map-site ${site.floodZone && site.floodZone >= 3 ? "exposure-site-high" : "exposure-site-low"}`}
              onFocus={() => setDetail(label)} onMouseEnter={() => setDetail(label)}>
              <title>{label}</title>
              {approximate && <line className="exposure-anchor-line" x1={anchorX} y1={anchorY} x2={x} y2={y} />}
              <circle cx={x} cy={y} r={radius} className={site.approximate ? "exposure-site-hollow" : ""} />
              <text x={x} y={y + radius + 12} textAnchor="middle">{site.id}</text>
            </g>;
          })}
        </svg>
        <p className="exposure-map-credit">Made with <a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noreferrer">Natural Earth</a> · public domain · simplified boundaries</p>
      </div>
      <aside className="exposure-map-info">
        <div className="exposure-map-scale" aria-label={mode === "tiv" ? `Light to dark blue: increasing ${data.currentYear} TIV` : "Light to dark blue: 0 to 8 percent change; amber above 8 percent"}>
          <span>{mode === "tiv" ? `${data.currentYear} TIV · low → high` : "Change · 0% → 8%; amber >8%"}</span>
          <div aria-hidden="true">{[0, 0.2, 0.4, 0.6, 0.8, 1].map(value => <i key={value} style={{ background: exposureColour(value * 0.08, value * maximum, maximum, mode) }} />)}{mode === "change" && <i className="exposure-accent" />}</div>
        </div>
        <ul className="exposure-map-key">
          <li>Saxony-Anhalt + Brandenburg share one combined value.</li>
          <li>Other states: Baden-Württemberg, Berlin, Bremen, Hamburg, Hesse, Rhineland-Palatinate, Saarland, Saxony and Thuringia share one combined value.</li>
          <li>Circle area = site PD + BI; amber = ZUERS 3–4; grey = ZUERS 1–2.</li>
          <li>Hollow dashed = postcode centroid or approximate state anchor. These are not precise site locations.</li>
          <li>Without CSV coordinates, state anchors are offset with dashed leaders for readability; all are labelled approximate.</li>
        </ul>
        <div id={detailId} className="exposure-detail" role="status" aria-live="polite">{detail}</div>
      </aside>
    </div>
    <StateTable rows={data.states} title="Portfolio TIV by state" data={data} />
  </div>;
}

function ExposureTreemap({ data }: { data: ExposureData }) {
  const [detail, setDetail] = useState("Focus or hover a tile to inspect the state, line of business and data status.");
  const tooltipId = useId();
  const groups = treemapGroups(data.linesOfBusiness);
  return <section className="exposure-treemap-view">
    <div className="exposure-treemap-heading">
      <div><h3>State → line of business</h3><p>Tile area represents {data.currentYear} TIV. Colour shows change from {data.priorYear}.</p></div>
      <div className="exposure-treemap-legend" aria-label="Change colour scale">
        <span><i className="exposure-treemap-gradient" />0–8% change</span>
        <span><i className="exposure-accent" />Above 8%</span>
      </div>
    </div>
    <p className="exposure-treemap-hint">Hover or focus a tile for full details. ⚠ marks incomplete data. Smaller screens can scroll across the chart.</p>
    <div className="exposure-treemap-scroll" tabIndex={0} role="region" aria-label="Scrollable exposure treemap">
    <svg viewBox="0 0 1000 640" className="exposure-treemap" role="group" aria-label={`${data.currentYear} exposure treemap grouped by state and line of business`}>
      {groups.map(group => <g key={group.state}>
        {group.tiles.map(tile => {
          const warning = tile.row.status.toLowerCase() !== "complete";
          const label = `${stateDetail(tile.row, data)} ${tile.row.lob}. Data status: ${tile.row.status}.`;
          const colours = exposureColours(tile.row.change, 0, 1, "change");
          const labelHeight = Math.max(0, Math.min(tile.height - 20, group.y + group.height - 40 - tile.y));
          const showName = tile.width >= 90 && labelHeight >= 72;
          return <g key={tile.row.lob} tabIndex={0} role="img" aria-label={label} aria-describedby={tooltipId}
            className="exposure-tile" onFocus={() => setDetail(label)} onMouseEnter={() => setDetail(label)}>
            <title>{label}</title>
            <rect x={tile.x + 2} y={tile.y + 2} width={Math.max(0, tile.width - 4)} height={Math.max(0, tile.height - 4)} rx="5" fill={colours.background} />
            {warning && !showName && tile.width >= 24 && tile.height >= 28 && <text className="exposure-tile-warning"
              x={tile.x + tile.width - 10} y={tile.y + 24} textAnchor="end" fill={colours.color} aria-hidden="true">⚠</text>}
            {tile.width >= 90 && labelHeight >= 24 && <foreignObject x={tile.x + 12} y={tile.y + 12}
              width={Math.max(0, tile.width - 24 - (warning && !showName ? 18 : 0))} height={labelHeight} aria-hidden="true">
              <div className="exposure-tile-label" style={{ color: colours.color }}>
                {showName && <span className="exposure-tile-name">{warning ? "⚠ " : ""}{shortLob(tile.row.lob)}</span>}
                <strong className="exposure-tile-value">{number(tile.row.currentTiv)}</strong>
                {showName && <span className="exposure-tile-change">{change(tile.row.change)}{warning && " · Check data"}</span>}
              </div>
            </foreignObject>}
          </g>;
        })}
        <rect className="exposure-state-outline" x={group.x} y={group.y} width={group.width} height={group.height} />
        <rect x={group.x + 3} y={group.y + group.height - 28} width={Math.max(0, group.width - 6)} height="25" fill="#f8fafc" />
        <foreignObject x={group.x + 12} y={group.y + group.height - 25} width={Math.max(0, group.width - 24)} height="22">
          <div className="exposure-state-label" title={group.state}>{shortState(group.state)}</div>
        </foreignObject>
      </g>)}
    </svg>
    </div>
    <div id={tooltipId} className="exposure-detail" role="status" aria-live="polite">{detail}</div>
    <h3>Data quality exceptions</h3>
    <ul className="exposure-status-list">{data.linesOfBusiness.filter(row => row.status.toLowerCase() !== "complete").map(row =>
      <li key={`${row.state}-${row.lob}`}><strong>⚠ {row.state} · {row.lob}</strong><span>{row.status}</span></li>)}</ul>
  </section>;
}

function ExposureSites({ data }: { data: ExposureData }) {
  const maximum = Math.max(...data.sites.map(site => site.total), 1);
  const [detail, setDetail] = useState("Focus or hover a site bar to inspect PD, BI, flood zone and geocoding.");
  const detailId = useId();
  return <section className="exposure-sites-view"><h3>{data.accountName} top sites · descending total TIV</h3>
    <div className="exposure-legend"><span><i className="exposure-dark" />Property damage</span><span><i className="exposure-light" />Business interruption</span></div>
    <ol className="exposure-site-bars">
      {data.sites.slice(0, 12).map(site => <li key={site.id}>
        <button type="button" className="exposure-site-button" aria-label={siteDetail(site)} aria-describedby={detailId}
          onFocus={() => setDetail(siteDetail(site))} onMouseEnter={() => setDetail(siteDetail(site))} onClick={() => setDetail(siteDetail(site))}>
          <span className="exposure-site-heading"><strong>{site.id}</strong><span>{site.type}</span><b>{number(site.total)}</b></span>
          <span className="exposure-stacked-bar" style={{ "--exposure-width": `${site.total / maximum * 100}%` } as CSSProperties} aria-hidden="true">
            <i className="exposure-dark" style={{ width: `${site.pd / site.total * 100}%` }} />
            <i className="exposure-light" style={{ width: `${site.bi / site.total * 100}%` }} />
          </span>
          <span className="exposure-site-meta"><span>PD {number(site.pd)} + BI {number(site.bi)}</span>
            <span className={`exposure-badge ${site.floodZone && site.floodZone >= 3 ? "exposure-badge-high" : ""}`}>ZUERS {site.floodZone ?? "unknown"}</span>
            <span className="exposure-badge">{site.geocoding}</span>
            {site.approximate && <span className="exposure-badge">Approximate {site.coordinateSource === "state-centroid" ? "state anchor" : "postcode centroid"}</span>}
          </span>
        </button>
      </li>)}
    </ol>
    <div id={detailId} className="exposure-detail" role="status" aria-live="polite">{detail}</div>
    <p className="exposure-caution">{data.missingGeocodes} {data.accountName} locations not geocoded. Top-site bars exclude “Other” and BI summary rows; BI is already included, not added twice.</p>
    <StateTable rows={data.accountStates} title={`${data.accountName} TIV by state`} data={data} />
  </section>;
}

export function ExposureVisualisation({ data, compact = false, view = "map" }: { data: ExposureData; compact?: boolean; view?: string }) {
  if (compact) return <CompactExposure data={data} />;
  return <div className="exposure-viz exposure-full">
    <div className="exposure-summary"><strong>{number(data.priorTotal)} → <ValueSource path="/tiv" label="Intake TIV">{number(data.currentTotal)}</ValueSource></strong><span>Portfolio TIV · {change(data.change)}</span></div>
    {data.warnings.length > 0 && <div className="exposure-caution" role="note">{data.warnings.map((warning, index) => <p key={index}>{warning}</p>)}</div>}
    {view === "treemap" ? <ExposureTreemap data={data} /> : view === "sites" ? <ExposureSites data={data} /> : <ExposureMap data={data} />}
  </div>;
}
