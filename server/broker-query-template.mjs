import { calendarDate, formatDate, getNow, isCalendarDate } from "./clock.mjs";

function businessDay(date, direction, count) {
  const value = new Date(`${date}T00:00:00Z`);
  while (count > 0) {
    value.setUTCDate(value.getUTCDate() + direction);
    if (![0, 6].includes(value.getUTCDay())) count--;
  }
  return value.toISOString().slice(0, 10);
}

export function responseByDate(quoteDeadline, now = getNow(), timeZone) {
  const earliest = businessDay(calendarDate(now, timeZone), 1, 1);
  const target = isCalendarDate(quoteDeadline) ? businessDay(quoteDeadline, -1, 2) : earliest;
  return target < earliest ? earliest : target;
}

export function renderBrokerQueryBody(template, issues, selectedIds = issues.map(issue => issue.id)) {
  const selected = new Set(selectedIds);
  const questions = issues.filter(issue => issue.category === "ask_broker" && selected.has(issue.id))
    .map((issue, index) => `${index + 1}. ${issue.question || issue.title}`);
  const introduction = template.partialList && questions.length
    ? questions.length === 1 ? "This is the first item that I would like to be addressed."
      : `These are the first ${questions.length} items that I would like to be addressed.`
    : "";
  return [template.opening, introduction, questions.join("\n\n"), template.closing].filter(Boolean).join("\n\n");
}

export function brokerQueryTemplate(metadata, { displayName, companyName, now = getNow(), timeZone, partialList = false }) {
  const responseBy = responseByDate(metadata.quoteDeadline, now, timeZone);
  const date = value => formatDate(value, { weekday: "long", month: "long", year: undefined });
  const firstName = metadata.brokerName?.trim().split(/\s+/)[0];
  const deadline = isCalendarDate(metadata.quoteDeadline) ? metadata.quoteDeadline : null;
  return {
    to: metadata.brokerEmail || "",
    cc: "",
    subject: `${metadata.treatyName} \u2013 UMR ${metadata.umr || "not provided"} \u2013 information requests`,
    opening: [
      firstName ? `Dear ${firstName},` : "Hello,",
      "Thank you for the submission.",
      `To support our quote${deadline ? ` by ${date(deadline)}` : ""}, could you provide the following by ${date(responseBy)}:`,
    ].join("\n\n"),
    closing: [
      "Anything not received in time will appear as a subjectivity on our quote.",
      ["Kind regards,", displayName, companyName].filter(Boolean).join("\n"),
    ].join("\n\n"),
    partialList,
    responseBy,
    dateNotice: !deadline ? "Quote due date is unavailable; the response-by date is the next business day."
      : responseBy > deadline ? "The response-by date is after the quote deadline; review both dates before using this draft." : "",
  };
}
