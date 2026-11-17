import type { ContractPreviewData } from "./types";

type WordLogo = { bytes: Uint8Array; type: "png" | "jpg" | "gif" | "bmp"; width: number; height: number };
const value = (text: string | null | undefined, gap: string) => text || `[TBC - ${gap}]`;
const percent = (number: number | null, digits = 2) => number == null ? "[TBC - percentage]" : `${(number * 100).toFixed(digits)}%`;

export async function buildContractDocument(data: ContractPreviewData, logo?: WordLogo) {
  const { AlignmentType, Document, Footer, Header, HeadingLevel, ImageRun, PageNumber,
    Paragraph, Table, TableCell, TableRow, TextRun, WidthType } = await import("docx");
  const { draft, schedule, premium, letterhead } = data;
  const details = draft.contractFields ?? {};
  const money = (amount: number | null) => amount == null ? "[TBC - amount]" :
    `${value(schedule.currency, "currency")} ${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 }).format(amount)}`;
  const p = (text: string) => new Paragraph({
    children: text.split(/\r?\n/).map((line, index) => new TextRun({ text: line, break: index ? 1 : undefined })),
  });
  const heading = (text: string, pageBreakBefore = false) => new Paragraph({
    text, heading: HeadingLevel.HEADING_1, pageBreakBefore,
  });
  const table = (headers: string[], rows: string[][]) => new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headers, ...rows].map((row, index) => new TableRow({
      cantSplit: true, tableHeader: index === 0,
      children: row.map(text => new TableCell({ children: [p(text)] })),
    })),
  });
  const notes = (section: string) => data.reviews.filter(item => item.open && item.parameter === section)
    .map(item => p(`REVIEW: ${item.status}`));
  const clauses = (group: ContractPreviewData["clauses"][number]["group"], article: number) =>
    data.clauses.filter(clause => clause.group === group).flatMap((clause, index) => [
      new Paragraph({
        text: `${article}.${index + 1} ${clause.title} [${clause.source === "manual_edit" ? "manually edited from " : ""}${clause.clauseId} v${clause.version}]`,
        heading: HeadingLevel.HEADING_2,
      }),
      ...data.reviews.filter(item => item.open && item.clauseId === clause.clauseId).map(item => p(`REVIEW: ${item.status}`)),
      p(clause.text),
    ]);
  const footer = `UMR ${draft.umr} | Treaty ${draft.treatyId} | Draft v${draft.draftVersion} | Generated ${data.generatedAt.slice(0, 10)}`;
  return new Document({
    creator: "Atlas Underwriting Workbench",
    title: draft.document.fileName.replace(/\.docx$/i, ""),
    description: `TermsDraft ${draft.id}`,
    styles: { default: { document: { run: { font: "Georgia", size: 24 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1020, bottom: 1420, left: 1020, right: 1020 } } },
      headers: { default: new Header({ children: data.binding?.status === "BOUND" ? [p("BOUND")] :
        ["QUOTE_RELEASED", "FIRM_ORDER_RECEIVED"].includes(data.binding?.status ?? "") ? [p("QUOTED")] : [
        p("DRAFT - NOT BINDING UNTIL SIGNED"),
      ] }) },
      footers: { default: new Footer({ children: [
        p(footer),
        new Paragraph({ children: [new TextRun("Page "), new TextRun({ children: [PageNumber.CURRENT] }),
          new TextRun(" of "), new TextRun({ children: [PageNumber.TOTAL_PAGES] })] }),
      ] }) },
      children: [
        logo ? new Paragraph({ children: [new ImageRun({
          type: logo.type, data: logo.bytes, transformation: { width: logo.width, height: logo.height },
        })] }) : p(value(letterhead.name, "reinsurer name")),
        p(value(letterhead.legalName, "reinsurer legal name")),
        ...letterhead.addressLines.map(p),
        new Paragraph({ text: `${value(schedule.contractType, "type")} Reinsurance Contract ${schedule.underwritingYear ?? "[TBC - year]"}`,
          heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }),
        ...(schedule.programmeName ? [p(schedule.programmeName)] : []),
        p(footer),
        heading("Article 1 - Schedule"), ...notes("schedule"),
        table(["Item", "Contract terms"], [
          ["Type", value(schedule.contractType, "contract type")], ["Reinsured", value(schedule.reinsured, "reinsured")],
          ["Reinsurers", "As per signing schedule, each for its own proportion."],
          ["Period and basis", `${value(schedule.inception, "inception")} to ${value(schedule.expiry, "expiry")}; ${value(schedule.basis, "period basis")}`],
          ["Territory", value(schedule.territory, "territory")], ["Perils", value(schedule.perils, "perils")],
          ["Currency", value(schedule.currency, "currency")], ...(schedule.interest ? [["Interest", schedule.interest]] : []),
        ]),
        heading("Article 2 - Limits, retentions and rates", true),
        table(["Layer", "Limit", "Excess of", "Reinstatements", "Rate on line (quoted)", "Deposit premium", "Adjustment rate (% GNPI)"],
          data.layers.map(layer => [layer.layer, money(layer.limit), money(layer.attachment), layer.reinstatements,
            percent(layer.quotedRol), money(layer.depositPremium), percent(layer.adjustmentRateOfGnpi, 3)])),
        ...data.reviews.filter(item => item.open && item.layer).map(item => p(`${item.layer}: ${item.status}`)),
        heading("Article 3 - Premium", true), ...notes("premium"),
        table(["Item", "Contract terms"], [
          ["Deposit premium total (100%)", money(premium.depositPremiumTotal)],
          ["Minimum and deposit premium", `${percent(premium.minimumAndDepositPct)} of total: ${money(premium.minimumAndDeposit)}`],
          ["Estimated GNPI", money(premium.gnpiEstimate)], ["Instalments", value(premium.instalments, "instalment schedule")],
          ["Payment terms", value(premium.paymentTerms, "payment terms")], ["Adjustment", value(premium.adjustment, "adjustment terms")],
          ["Brokerage", percent(premium.brokeragePct)],
        ]),
        heading("Article 4 - Ultimate net loss and loss occurrence", true), ...notes("loss"),
        ...clauses("loss", 4),
        ...(details.ultimateNetLoss ? [p(`Manually entered ultimate net loss definition:\n${details.ultimateNetLoss}`)] :
          data.clauses.some(clause => /ultimate net loss/i.test(clause.title)) ? [] : [p("[TBC - approved ultimate net loss definition]")]),
        ...(details.lossOccurrence ? [p(`Manually entered loss occurrence definition:\n${details.lossOccurrence}`)] :
          data.clauses.some(clause => /loss occurrence|hours clause/i.test(clause.title)) ? [] : [p("[TBC - approved loss occurrence definition]")]),
        heading("Article 5 - Conditions and exclusions", true), ...notes("conditions"), ...clauses("conditions", 5),
        ...(details.conditions ? [p(`Additional manually entered conditions:\n${details.conditions}`)] : []),
        heading("Article 6 - Subjectivities", true),
        ...draft.subjectivities.map((item, index) => p(`${index + 1}. ${item.text}`)),
        heading("Article 7 - Security, regulatory and subscription", true), ...notes("security"), ...clauses("security", 7),
        ...(details.security ? [p(`Additional manually entered security wording:\n${details.security}`)] : []),
        p(`Proposed written line: ${percent(draft.ourProposedWrittenLinePct)}`),
        p(value(details.subscription, "subscription and claims agreement arrangements")),
        heading("Article 8 - Law and jurisdiction", true), ...notes("law"), ...clauses("law", 8),
        ...(details.law ? [p(`Manually entered law and arbitration wording:\n${details.law}`)] :
          data.clauses.some(clause => clause.group === "law") ? [] : [p("[TBC - governing law and arbitration clause]")]),
        heading("Signing schedule", true), ...notes("signing"),
        table(["Reinsurer", "Line % (proposed)", "Lead / follow", "Signature", "Date"], [
          [value(letterhead.legalName ?? letterhead.name, "reinsurer name"), percent(draft.ourProposedWrittenLinePct),
            value(data.participation?.placementRole ?? details.leadFollow, "lead / follow"), "________________", "________________"],
        ]),
        p(value(details.subscribers, "remaining subscribing reinsurers and lines")),
        heading("Appendix A - Deviation summary", true),
        ...(data.deviations.length ? [table(["Item", "Type", "Detail", "Status"],
          data.deviations.map(item => [item.item, item.type, item.detail, item.status]))] : [p("No deviations recorded.")]),
        heading("Approval", true),
        p(`Prepared by (agent): ${data.preparedBy}`),
        ...(data.binding?.currentApprovalId && data.binding.requestedBy ? [p(`Quote sent for approval: ${data.binding.requestedBy.displayName} · ${data.binding.requestedBy.upn} · ${data.binding.requestedAt}`)] : []),
        ...(data.fourEyesApproved && data.binding?.decision ? [p(`Four-eyes approval: ${data.binding.decision.decidedBy.displayName} (Senior Underwriter) · ${data.binding.decision.decidedBy.upn} · ${data.binding.decision.decidedAt} · ${data.binding.decision.comment}`)] : []),
        ...(data.binding?.quoteRelease ? [p(`Quote released: ${data.binding.quoteRelease.releasedBy.displayName} · ${data.binding.quoteRelease.releasedAt}`)] : []),
        ...(data.binding?.firmOrder ? [p(`Firm order: ${data.binding.firmOrder.date} · ${data.binding.firmOrder.brokerReference}`)] : []),
        ...(data.binding?.boundBy ? [p(`Bound by: ${data.binding.boundBy.displayName} · ${data.binding.boundBy.upn} · ${data.binding.boundAt}`)] : []),
        ...draft.approvals.map(item => p(`${item.actorRole}: ${item.decidedBy}; ${item.kind}; ${item.action}; ${item.decidedAt}`)),
        ...(!draft.approvals.some(item => /legal/i.test(item.actorRole) && item.action === "APPROVE") && data.reviews.some(item => item.needsLegal)
          ? [p("[TBC - Legal sign-off not recorded]")] : []),
        ...(!data.binding?.requestedBy && !draft.approvals.some(item => item.kind === "RELEASE" && item.action === "APPROVE")
          ? [p("[TBC - underwriter release approval and date]")] : []),
      ],
    }],
  });
}

export async function exportContractWord(data: ContractPreviewData) {
  let logo: WordLogo | undefined;
  const path = data.letterhead.logoPath;
  const extension = path?.split(".").at(-1)?.toLowerCase();
  if (path && (extension === "png" || extension === "jpg" || extension === "jpeg" || extension === "gif" || extension === "bmp")) {
    const response = await fetch(path);
    if (!response.ok) throw new Error("The reinsurer logo could not be loaded for Word export.");
    const image = window.document.querySelector<HTMLImageElement>(".contract-letterhead img");
    const scale = image?.naturalWidth && image.naturalHeight
      ? Math.min(160 / image.naturalWidth, 90 / image.naturalHeight) : null;
    logo = {
      bytes: new Uint8Array(await response.arrayBuffer()), type: extension === "jpeg" ? "jpg" : extension,
      width: scale && image ? Math.round(image.naturalWidth * scale) : 90,
      height: scale && image ? Math.round(image.naturalHeight * scale) : 90,
    };
  }
  const [{ Packer }, document] = await Promise.all([import("docx"), buildContractDocument(data, logo)]);
  const url = URL.createObjectURL(await Packer.toBlob(document));
  const anchor = window.document.createElement("a");
  anchor.href = url;
  anchor.download = data.draft.document.fileName;
  anchor.style.display = "none";
  window.document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
