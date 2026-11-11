import type { TriangleData } from "./parseLossTriangles";
export const TRIANGLE_CHART = { left: 65, top: 30, width: 670, height: 370 };

export function heatmapColour(value: number, max: number) {
  const t = Math.log1p(value) / Math.log1p(Math.max(1, max));
  const light = [255, 244, 224], dark = [124, 45, 0];
  const rgb = light.map((v, i) => Math.round(v + (dark[i] - v) * t));
  const luminance = rgb.map(v => {
    const c = v / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  return { background: `rgb(${rgb.join(", ")})`, color: luminance <= .179 ? "#ffffff" : "#000000" };
}
export function chartScale(data: TriangleData) {
  const { left, top, width, height } = TRIANGLE_CHART;
  const maxAge = Math.max(...data.ages), minAge = Math.min(...data.ages);
  const maxValue = Math.max(1, ...[...data.incurred, ...data.paid].flatMap(row => row.cumulative ?? [])
    .filter((v): v is number => v !== null)) * 1.1;
  return {
    x: (age: number) => left + ((age - minAge) / Math.max(1, maxAge - minAge)) * width,
    y: (value: number) => top + height - value / maxValue * height,
    maxValue,
  };
}
export function linePoints(data: TriangleData, values: (number | null)[]) {
  const { x, y } = chartScale(data);
  let started = false;
  return values.map((value, i) => {
    if (value === null) { started = false; return ""; }
    const point = `${started ? "L" : "M"}${x(data.ages[i])},${y(value)}`;
    started = true;
    return point;
  }).join(" ");
}
