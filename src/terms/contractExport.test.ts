import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Packer } from "docx";
import { describe, expect, it } from "vitest";
import { buildContractDocument } from "./contractExport";
import type { TermsDraft } from "./types";

describe("contract Word export", () => {
  it("generates a valid non-empty DOCX package", async () => {
    const draft = JSON.parse(
      readFileSync(
        resolve("terms-drafting-seed/97_expected_terms_draft.json"),
        "utf8",
      ),
    ) as TermsDraft;
    const document = await buildContractDocument(draft);
    const buffer = await Packer.toBuffer(document);

    expect(buffer.length).toBeGreaterThan(10_000);
    expect(buffer.subarray(0, 4).toString("hex")).toBe("504b0304");
  });
});
