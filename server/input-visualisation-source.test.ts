import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { selectInputReferences, readExtractedSlip } from "./input-visualisation-source.mjs";

const document = (name: string) => JSON.parse(readFileSync(join("sample-documents", "nordmarsch-inputs", "nordmarsch-seed-data", name), "utf8"));
const lineage = document("00_treaty_lineage.json");
const loss = document("23_current_2027_loss_history_from_intake.json");
const prior = document("13_prior_2026_loss_history_at_renewal.json");
const priorTerms = document("10_prior_2026_bound_treaty_terms.json");
const envelopes = [lineage, loss, prior].map(document => ({ partitionKey: "agri-nordmarsch", document }));

describe("input visualisation reference selection", () => {
  it("does not return a current-submission loss fixture even for a matching UMR", () => {
    expect(selectInputReferences(envelopes, { umr: " b9999mrb2701401 " })).toEqual({ priorTerms: undefined });
    expect(selectInputReferences(envelopes, { umr: "unrelated" })).toEqual({});
    expect(selectInputReferences(envelopes, {})).toEqual({});
  });
  it("does not use another scenario's terms or silently choose between programmes", () => {
    expect(selectInputReferences([...envelopes, { partitionKey: "other", document: priorTerms }],
      { umr: "B9999MRB2701401" }).priorTerms).toBeUndefined();
    expect(() => selectInputReferences([...envelopes, envelopes[0]], { umr: "B9999MRB2701401" })).toThrow("Ambiguous reference programme");
  });
  it("selects only the correct expiring bound treaty terms", () => {
    expect(selectInputReferences([...envelopes, { partitionKey: "agri-nordmarsch", document: priorTerms }],
      { umr: "B9999MRB2701401" })).toEqual({ priorTerms });
  });
  it("reads only hash-matched agent terms belonging to the current uploaded slip", async () => {
    const metadata = { fileName: "Broker Slip.docx", sha256: "upload-sha" };
    const current = { sourceRefs: [metadata], layers: [] };
    const bytes = Buffer.from(JSON.stringify(current));
    const results = {
      url: "https://example.test/intake-results",
      getBlobClient: () => ({ downloadToBuffer: async () => bytes }),
    };
    const reference = {
      uri: `${results.url}/submission-intake/SUB-1/batch/normalized/treaty-terms.json`,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    const args = { reference, results, metadata, submissionId: "SUB-1" };
    await expect(readExtractedSlip(args)).resolves.toEqual(current);
    await expect(readExtractedSlip({ ...args, reference: undefined })).rejects.toThrow("not yet available");
    await expect(readExtractedSlip({ ...args, submissionId: "SUB-other" })).rejects.toThrow("do not belong");
    await expect(readExtractedSlip({ ...args, reference: { ...reference, uri: "https://other.test/source" } })).rejects.toThrow("outside");
    await expect(readExtractedSlip({ ...args, reference: { ...reference, sha256: "wrong" } })).rejects.toThrow("hash");
    await expect(readExtractedSlip({ ...args, metadata: { ...metadata, sha256: "other-upload" } })).rejects.toThrow("uploaded slip");
  });
  it("provides only the matching programme's clause library and rejects ambiguity", () => {
    const library = document("71_clause_library.json");
    const source = { partitionKey: "agri-nordmarsch", document: library };
    expect(selectInputReferences([...envelopes, source], { umr: "B9999MRB2701401" }).clauseLibrary).toEqual(library);
    expect(selectInputReferences([...envelopes, { ...source, partitionKey: "other" }], { umr: "B9999MRB2701401" }).clauseLibrary).toBeUndefined();
    expect(() => selectInputReferences([...envelopes, source, source], { umr: "B9999MRB2701401" })).toThrow("Ambiguous clause library");
  });
});
