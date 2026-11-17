import policy from "../appsettings/quote-policy.json" with { type: "json" };

export function quoteDates(now, deadline) {
  const date = days => {
    if (!Number.isSafeInteger(days) || days < 1) throw new TypeError("Quote policy days must be positive integers.");
    const result = new Date(now);
    result.setUTCDate(result.getUTCDate() + days);
    return result.toISOString().slice(0, 10);
  };
  return { validUntil: date(policy.validityDays),
    firmOrderRequiredBy: deadline && Number.isFinite(Date.parse(deadline)) ? new Date(deadline).toISOString().slice(0, 10) : date(policy.firmOrderDays) };
}

export function quoteMessage(snapshot, user, to = "") {
  const percent = value => `${(value * 100).toFixed(2)}%`;
  const money = value => new Intl.NumberFormat("en-GB", { style: "currency",
    currency: snapshot.preview.schedule.currency, maximumFractionDigits: 2 }).format(value);
  const draft = snapshot.draft;
  return {
    to, cc: "", subject: `Quote \u2013 ${snapshot.treaty.programmeName} \u2013 UMR ${draft.umr}`,
    body: [
      "Dear Broker,", "", `We are pleased to quote ${snapshot.treaty.programmeName}, UMR ${draft.umr}.`,
      `Our line: ${percent(snapshot.metrics.ourLinePct)} (${snapshot.participation.placementRole}).`, "",
      "Per-layer terms (100%):",
      ...draft.layers.map(layer => `${layer.layer}: limit ${money(layer.limit)} excess of ${money(layer.attachment)}; ` +
        `quoted ROL ${percent(layer.agreedRateOnLine)}; deposit premium ${money(layer.depositPremium)}; reinstatements ${layer.reinstatements || "not recorded"}.`),
      "", "Wording deviations vs slip:",
      ...draft.changesVsSlip.map(item => `${item.target}: ${item.fromValue} -> ${item.toValue}. ${item.basis}`),
      ...(draft.referralResolutions ?? []).map(item => `${item.fromClauseId} replaced by ${item.toClauseId} v${item.toVersion} house standard.`),
      ...(!draft.changesVsSlip.length && !draft.referralResolutions?.length ? ["None recorded."] : []),
      "", "Subjectivities:", ...(draft.subjectivities.length ? draft.subjectivities.map(item => `- ${item.text}`) : ["None recorded."]),
      "", `Quote valid until: ${snapshot.quoteTerms?.validUntil ?? "[TBC - quote validity date]"}.`,
      `Firm order required by: ${snapshot.quoteTerms?.firmOrderRequiredBy ?? "[TBC - firm order deadline]"}.`,
      "This quote is not a binder. A firm order and an underwriter's separate bind decision are required.",
      "", "Kind regards,", user.displayName, user.upn, snapshot.preview.letterhead.legalName ?? snapshot.preview.letterhead.name ?? "",
    ].join("\n"),
  };
}
