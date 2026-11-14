import statesText from "../../../../public/assets/germany-states.geojson?raw";
import type { ExposureLoB, ExposureState } from "./parseExposureSchedule";

type Point = [number, number];
interface StateFeature {
  type: "Feature";
  properties: { name: string; iso: string };
  geometry: { type: "Polygon"; coordinates: Point[][] } | { type: "MultiPolygon"; coordinates: Point[][][] };
}
export const GERMANY_STATES = (JSON.parse(statesText) as { features: StateFeature[] }).features;

export function project(longitude: number, latitude: number): Point {
  return [(longitude - 5.5) * 61, (55.2 - latitude) * 92];
}

export function statePath(feature: StateFeature): string {
  const polygons = feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  return polygons.flatMap(polygon => polygon.map(ring => ring.map(([lon, lat], index) => {
    const [x, y] = project(lon, lat);
    return `${index ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join("") + "Z")).join("");
}

export function exposureGroup(name: string, rows: ExposureState[]) {
  const combined = ["Saxony-Anhalt", "Brandenburg"].includes(name) ? "Saxony-Anhalt and Brandenburg" : name;
  return rows.find(row => row.state === combined) ?? rows.find(row => row.state === "Other states");
}

export function exposureColours(change: number, value: number, maximum: number, mode: "tiv" | "change") {
  if (mode === "change" && change > 0.08) return { background: "#a65518", color: "#ffffff" };
  const fraction = Math.max(0, Math.min(1, mode === "change" ? Math.max(0, change) / 0.08 : value / (maximum || 1)));
  const shades = ["#e8eff7", "#c5d8ec", "#9ebdde", "#739cc8", "#4675a7", "#234f80"];
  const index = Math.min(5, Math.floor(fraction * 6));
  return { background: shades[index], color: index >= 4 ? "#ffffff" : "#142e4b" };
}

export function exposureColour(change: number, value: number, maximum: number, mode: "tiv" | "change") {
  return exposureColours(change, value, maximum, mode).background;
}

export interface Rectangle { x: number; y: number; width: number; height: number }
export interface Tile extends Rectangle { row: ExposureLoB }
interface Weighted { currentTiv: number }

/** Binary weighted partition; every leaf retains its exact share of the parent area. */
export function partition<T extends Weighted>(items: T[], box: Rectangle): (Rectangle & { item: T })[] {
  if (!items.length) return [];
  if (items.length === 1) return [{ ...box, item: items[0] }];
  const total = items.reduce((sum, item) => sum + item.currentTiv, 0);
  if (total <= 0) return [];
  let split = 1, left = items[0].currentTiv;
  while (split < items.length - 1 && left < total / 2) left += items[split++].currentTiv;
  const fraction = left / total;
  const vertical = box.width >= box.height;
  const first = { ...box, width: vertical ? box.width * fraction : box.width, height: vertical ? box.height : box.height * fraction };
  const second = { x: vertical ? box.x + first.width : box.x, y: vertical ? box.y : box.y + first.height,
    width: vertical ? box.width - first.width : box.width, height: vertical ? box.height : box.height - first.height };
  return [...partition(items.slice(0, split), first), ...partition(items.slice(split), second)];
}

export function treemapGroups(rows: ExposureLoB[]) {
  const grouped = [...new Set(rows.map(row => row.state))].map(state => ({
    state, currentTiv: rows.filter(row => row.state === state).reduce((sum, row) => sum + row.currentTiv, 0),
  })).filter(group => group.currentTiv > 0).sort((a, b) => b.currentTiv - a.currentTiv);
  return partition(grouped, { x: 0, y: 0, width: 1000, height: 640 }).map(({ item, ...box }) => ({
    ...box, state: item.state,
    tiles: partition(rows.filter(row => row.state === item.state && row.currentTiv > 0).sort((a, b) => b.currentTiv - a.currentTiv), box)
      .map(({ item: row, ...rectangle }) => ({ ...rectangle, row })),
  }));
}
