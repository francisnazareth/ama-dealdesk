import type { TermsDraft } from "./types";

function money(value: number) {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(value);
}

function rate(value: number) {
  return `${(value * 100).toFixed(2)}%`;
}

export async function buildContractDocument(draft: TermsDraft) {
  const {
    AlignmentType,
    Document,
    HeadingLevel,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import("docx");
  const cell = (text: string, bold = false) =>
    new TableCell({
      children: [
        new Paragraph({
          children: [new TextRun({ text, bold })],
        }),
      ],
    });
  const layerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          cell("Layer", true),
          cell("Limit / attachment", true),
          cell("Agreed ROL", true),
          cell("Deposit premium", true),
        ],
      }),
      ...draft.layers.map(
        (layer) =>
          new TableRow({
            children: [
              cell(layer.layer),
              cell(`${money(layer.limit)} xs ${money(layer.attachment)}`),
              cell(rate(layer.agreedRateOnLine)),
              cell(money(layer.depositPremium)),
            ],
          }),
      ),
    ],
  });
  const document = new Document({
    creator: "Atlas Underwriting Workbench",
    title: draft.document.fileName.replace(/\.docx$/i, ""),
    description: `TermsDraft ${draft.id}`,
    sections: [
      {
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            heading: HeadingLevel.TITLE,
            children: [new TextRun("CONTRACT WORDING")],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: `${draft.treatyId} · UMR ${draft.umr} · Draft v${draft.draftVersion}`,
                italics: true,
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            children: [new TextRun("Layers and premium")],
          }),
          layerTable,
          new Paragraph({
            children: [
              new TextRun({
                text:
                  `Deposit premium ${money(draft.premium.depositPremiumTotal)} · ` +
                  `Minimum and deposit ${money(draft.premium.minimumAndDeposit)}`,
                bold: true,
              }),
            ],
          }),
          ...draft.clauses.flatMap((clause, index) => [
            new Paragraph({
              heading: HeadingLevel.HEADING_1,
              children: [
                new TextRun(
                  `${index + 1}. ${clause.title} (${clause.clauseId} v${clause.version})`,
                ),
              ],
            }),
            new Paragraph({
              children: [new TextRun(clause.text)],
            }),
          ]),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            children: [new TextRun("Subjectivities")],
          }),
          ...draft.subjectivities.map(
            (subjectivity, index) =>
              new Paragraph({
                children: [
                  new TextRun({
                    text: `${index + 1}. ${subjectivity.text}`,
                  }),
                ],
              }),
          ),
        ],
      },
    ],
  });
  return document;
}

export async function exportContractWord(draft: TermsDraft) {
  const [{ Packer }, document] = await Promise.all([
    import("docx"),
    buildContractDocument(draft),
  ]);
  const blob = await Packer.toBlob(document);
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement("a");
  anchor.href = url;
  anchor.download = draft.document.fileName;
  anchor.style.display = "none";
  window.document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
