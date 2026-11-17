import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Packer } from "docx";
import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { buildContractDocument } from "./contractExport";
import type { ContractPreviewData, TermsDraft } from "./types";

describe("contract Word export", () => {
  it("generates a valid non-empty DOCX package", async () => {
    const draft: TermsDraft = JSON.parse(
      readFileSync(
        resolve("terms-drafting-seed/97_expected_terms_draft.json"),
        "utf8",
      ),
    );
    draft.approvals = [];
    draft.contractFields = { law: "Test-only legal wording.", paymentTerms: "Test-only payment wording." };
    const preview: ContractPreviewData = {
      draft,
      letterhead: { name: "Example Re", legalName: "Example Re AG", addressLines: ["1 Example Square"], logoPath: null },
      schedule: {
        contractType: "Excess of loss", programmeName: null, underwritingYear: 2030, reinsured: "Example Insurance",
        inception: "2030-01-01", expiry: "2030-12-31", basis: "Losses occurring", territory: null, perils: null,
        currency: "CHF", interest: null,
      },
      layers: draft.layers.map(layer => ({ ...layer, quotedRol: layer.agreedRateOnLine })),
      premium: {
        ...draft.premium, minimumAndDepositPct: .9, brokeragePct: null, instalments: null,
        paymentTerms: draft.contractFields.paymentTerms ?? null, adjustment: null,
      },
      clauses: draft.clauses.map(clause => ({ ...clause, group: "conditions" })),
      reviews: [], deviations: [], preparedBy: "Test agent", underwriters: [], generatedAt: "2030-01-01T10:00:00Z", approved: false,
    };
    draft.layers[0].depositPremium = 1;
    const image = new Uint8Array(readFileSync(resolve("public/assets/alpenkreuz-re-logo.png")));
    const document = await buildContractDocument(preview, { type: "png", bytes: image, width: 90, height: 90 });
    const buffer = await Packer.toBuffer(document);

    expect(buffer.length).toBeGreaterThan(10_000);
    expect(buffer.subarray(0, 4).toString("hex")).toBe("504b0304");
    const files = unzipSync(buffer);
    const xml = strFromU8(files["word/document.xml"]);
    expect(xml).toContain("Test-only legal wording.");
    expect(xml).toContain("Test-only payment wording.");
    expect(xml).toContain("Rate on line (quoted)");
    expect(xml).toContain(`CHF ${new Intl.NumberFormat("en-GB").format(preview.layers[0].depositPremium)}`);
    const layers = new DOMParser().parseFromString(xml, "application/xml").getElementsByTagName("w:tbl")[1];
    expect(layers.textContent).not.toContain("EUR ");
    expect(strFromU8(files["word/header1.xml"])).toContain("NOT BINDING UNTIL SIGNED");
    expect(Object.keys(files).some(path => path.startsWith("word/media/") && path.endsWith(".png"))).toBe(true);
    preview.binding = { id: "bind-1", partitionKey: draft.partitionKey, revision: 2, status: "BOUND", currentApprovalId: "approval-1",
      approvedTermsHash: "sha256:approved", quoteRelease: null, firmOrder: null, reapprovalRequired: false,
      boundBy: { userId: "uw", displayName: "Actual Underwriter", upn: "uw@example.test", roles: ["Underwriter"] }, boundAt: "2030-01-02T10:00:00Z",
      requestedBy: { userId: "uw", displayName: "Actual Underwriter", upn: "uw@example.test", roles: ["Underwriter"] },
      requestedAt: "2030-01-01T10:00:00Z", decision: { action: "APPROVE",
        decidedBy: { userId: "su", displayName: "Actual Senior", upn: "senior@example.test", roles: ["SeniorUnderwriter"] },
        decidedAt: "2030-01-01T11:00:00Z", comment: "Independent approval comment." } };
    preview.fourEyesApproved = true;
    const boundFiles = unzipSync(await Packer.toBuffer(await buildContractDocument(preview)));
    const boundXml = strFromU8(boundFiles["word/document.xml"]);
    expect(strFromU8(boundFiles["word/header1.xml"])).toContain("BOUND");
    expect(strFromU8(boundFiles["word/header1.xml"])).not.toContain("NOT BINDING UNTIL SIGNED");
    expect(boundXml).toContain("Quote sent for approval: Actual Underwriter");
    expect(boundXml).toContain("Bound by: Actual Underwriter");
    expect(boundXml).toContain("Four-eyes approval: Actual Senior");
    expect(boundXml).toContain("senior@example.test");
    expect(boundXml).toContain("Independent approval comment.");
  });
});
