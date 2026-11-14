export const getNow = () => new Date();

export function isCalendarDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function calendarDate(now = getNow(), timeZone) {
  if (!Number.isFinite(now.getTime())) throw new Error("A valid current date is required.");
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(now);
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type).value).join("-");
}

export function daysUntil(deadline, now = getNow(), timeZone) {
  if (!isCalendarDate(deadline)) throw new Error("A valid quote deadline and current date are required.");
  return Math.round((Date.parse(deadline) - Date.parse(calendarDate(now, timeZone))) / 86_400_000);
}

export function relativeDays(days) {
  return days === 0 ? "due today" : days < 0
    ? `overdue by ${Math.abs(days)} ${days === -1 ? "day" : "days"}`
    : `in ${days} ${days === 1 ? "day" : "days"}`;
}

export function formatDate(date, options = {}) {
  if (!isCalendarDate(date)) throw new Error("A valid calendar date is required.");
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", ...options, timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00Z`));
}
