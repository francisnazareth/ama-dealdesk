import { useEffect, useRef } from "react";
import { DriveGlyph } from "./DriveGlyph";
import { driveConfig, localTime, tripAt } from "./driveConfig";

const WIDTH = 760;
const HEIGHT = 636;
const ROUTE = "M350 1300 L445 1155 Q460 1130 490 1120 L685 1040 Q710 1030 724 1005 L825 820 Q840 795 863 778 L1040 650 Q1065 632 1065 602 L1065 505 Q1065 475 1095 465 L1280 405 Q1310 395 1325 370 L1370 300 Q1385 275 1415 272 L1530 260";

// Fixed geometry is created once; no tiles, geocoding or per-frame React trees.
const STREETS = Array.from({ length: 28 }, (_, index) => {
  const x = index * 78;
  const y = index * 65;
  return `M${x} 0 ${x - 130} 1650 M0 ${y} 1900 ${y - 70} M${x + 25} 0 ${x + 210} 1650`;
}).join(" ");

export function DriveMap({ duration, paused, resetKey, progress, now, onProgress }: {
  duration: number;
  paused: boolean;
  resetKey: number;
  progress: number;
  now: number;
  onProgress: (progress: number) => void;
}) {
  const route = useRef<SVGPathElement>(null);
  const ahead = useRef<SVGPathElement>(null);
  const camera = useRef<SVGGElement>(null);
  const marker = useRef<SVGGElement>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const path = route.current!;
    const length = path.getTotalLength();
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let elapsed = 0;
    let previous: number | undefined;
    let lastStep = -2000;
    let lastReport = -250;
    const origin = path.getPointAtLength(0);
    let cameraX = WIDTH * 0.5 - origin.x;
    let cameraY = HEIGHT * 0.65 - origin.y;
    let heading: number | undefined;

    const paint = (value: number, delta: number, immediate = false) => {
      const position = length * value;
      const point = path.getPointAtLength(position);
      const before = path.getPointAtLength(Math.max(0, position - 4));
      const after = path.getPointAtLength(Math.min(length, position + 4));
      const target = Math.atan2(after.y - before.y, after.x - before.x) * 180 / Math.PI + 90;
      const ease = immediate ? 1 : 1 - Math.pow(0.92, delta / (1000 / 60));
      const rotationEase = immediate ? 1 : 1 - Math.pow(0.85, delta / (1000 / 60));
      heading ??= target;
      heading += ((target - heading + 540) % 360 - 180) * rotationEase;
      cameraX += (WIDTH * 0.5 - point.x - cameraX) * ease;
      cameraY += (HEIGHT * 0.65 - point.y - cameraY) * ease;
      camera.current!.setAttribute("transform", `translate(${cameraX} ${cameraY})`);
      marker.current!.setAttribute("transform", `translate(${point.x} ${point.y}) rotate(${heading})`);
      ahead.current!.setAttribute("stroke-dasharray", `${length - position} ${length + 1}`);
      ahead.current!.setAttribute("stroke-dashoffset", String(-position));
    };

    paint(0, 0, true);
    onProgress(0);
    const tick = (timestamp: number) => {
      const delta = previous === undefined ? 0 : timestamp - previous;
      previous = timestamp;
      if (!pausedRef.current) elapsed = Math.min(duration * 1000, elapsed + delta);
      const value = elapsed / (duration * 1000);
      const finished = value === 1;
      if (!preference.matches || elapsed - lastStep >= 2000 || finished) {
        paint(value, delta, preference.matches);
        lastStep = elapsed;
        if (elapsed - lastReport >= 250 || finished) {
          onProgress(value);
          lastReport = elapsed;
        }
      }
      if (!finished) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [duration, resetKey, onProgress]);

  const trip = tripAt(progress, now);
  const waypoint = Math.min(driveConfig.streets.length - 1, Math.floor(progress * driveConfig.streets.length));
  const distance = progress === 1 ? 0 : Math.max(1, Math.ceil((1 - (progress * driveConfig.streets.length - waypoint)) * 800));

  return (
    <section className="drive-map" aria-label={`Simulated route to ${driveConfig.destination}`}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Moving stylised city map">
        <defs>
          <filter id="drive-car-shadow" x="-100%" y="-100%" width="300%" height="300%">
            <feDropShadow dx="0" dy="3" stdDeviation="5" floodOpacity=".65" />
          </filter>
        </defs>
        <rect width={WIDTH} height={HEIGHT} fill="#1B2230" />
        <g ref={camera}>
          <rect width="1900" height="1650" fill="#1B2230" />
          <path d="M-150 1200 Q480 1000 860 1060 T2050 720" stroke="#1E3A56" strokeWidth="125" fill="none" />
          <path d={STREETS} stroke="#273142" strokeWidth="4" fill="none" />
          <path d="M0 1390 1900 900 M210 1650 540 0 M0 400 1900 460 M0 790 1900 590 M1510 0 1490 1650" stroke="#313D50" strokeWidth="12" fill="none" />
          <g fill="#AEB6C4" fontSize="18" opacity=".8">
            <text x="370" y="1200">Enge</text><text x="890" y="955">Zürichsee</text>
            <text x="1130" y="570">City</text><text x="1400" y="200">{driveConfig.destination}</text>
          </g>
          <path id="drive-route-line" ref={route} d={ROUTE} stroke="#3B9CFF" strokeWidth="10" strokeLinejoin="round" strokeLinecap="round" opacity=".35" fill="none" />
          <path ref={ahead} d={ROUTE} stroke="#3B9CFF" strokeWidth="10" strokeLinejoin="round" strokeLinecap="round" fill="none" />
          {driveConfig.streets.map((street, index) => (
            <text key={street} dy="-20" fill="#D9E2EF" fontSize="18" textAnchor="middle" stroke="#1B2230" strokeWidth="5" paintOrder="stroke">
              <textPath href="#drive-route-line" startOffset={`${(index + 0.6) / driveConfig.streets.length * 100}%`}>{street}</textPath>
            </text>
          ))}
          <circle cx="1530" cy="260" r="13" fill="#FFFFFF" stroke="#3B9CFF" strokeWidth="6" />
          <g ref={marker} filter="url(#drive-car-shadow)">
            <path d="M0-20 14 15 0 9-14 15Z" fill="white" />
          </g>
        </g>
      </svg>
      <div className="drive-turn"><DriveGlyph name="turn" /><div><strong>{distance} m</strong><span>{progress === 1 ? driveConfig.routeComplete : driveConfig.streets[waypoint]}</span></div></div>
      <div className="drive-trip" aria-label="Remaining journey">
        <strong>{localTime(trip.arrival)} arrival</strong>
        <span>{trip.minutes} min · {trip.km} km · {driveConfig.destination}</span>
      </div>
    </section>
  );
}
