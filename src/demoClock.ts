import { businessToday } from "../server/demo-clock.mjs";

export function demoToday() {
  return businessToday(document.querySelector<HTMLMetaElement>('meta[name="atlas-demo-today"]')?.content ?? "");
}
