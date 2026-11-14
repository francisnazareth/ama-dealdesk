export function validateDemoToday(value = "") {
  if (value === "") return value;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new Error("ATLAS_DEMO_TODAY must be a valid ISO calendar date (YYYY-MM-DD), or empty.");
  }
  return value;
}

export function businessToday(override = "", now = new Date()) {
  const date = validateDemoToday(override);
  return date ? new Date(`${date}T12:00:00`) : now;
}

export function calendarDate(date) {
  if (!Number.isFinite(date.getTime())) throw new Error("A valid current date is required.");
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function daysUntil(deadline, today) {
  const parsed = Date.parse(`${deadline}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || !Number.isFinite(parsed) ||
      new Date(parsed).toISOString().slice(0, 10) !== deadline) {
    throw new Error("A valid quote deadline and current date are required.");
  }
  return Math.round((parsed - Date.parse(`${calendarDate(today)}T00:00:00Z`)) / 86_400_000);
}

export function applyDemoToday(html, override = "") {
  return html.replace(/(<meta name="atlas-demo-today" content=")[^"]*(")/,
    `$1${validateDemoToday(override)}$2`);
}
