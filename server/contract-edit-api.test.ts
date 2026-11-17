import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { handleSubmissionApi, persistTermsDraft } from "./submission-api.mjs";
import { materializeTermsDraft } from "./terms-workflow.mjs";
import { loadContractLetterhead } from "./contract-letterhead.mjs";
import { createAuditEvent, hashCanonicalJson, InProcessEventBus, GovernanceWorker, loadGovernanceSeeds } from "./governance-workflow.mjs";

describe("contract content HTTP persistence", () => {
  it("reloads audited edits and organisation defaults, rejects stale/protected/released edits and preserves prior versions", async () => {
    const directory = await mkdtemp(join(tmpdir(), "atlas-contract-edit-"));
    vi.stubEnv("DATA_PROVIDER", "json");
    vi.stubEnv("DATA_RUNS_DIR", directory);
    vi.stubEnv("STORAGE_BLOB_ENDPOINT", "");
    const session = JSON.stringify({ userId: "usr-underwriter", email: "reviewer@alpenkreuz.ch" });
    const identity = Buffer.from(JSON.stringify({
      userId: "test-entra-reviewer", userDetails: "reviewer@alpenkreuz.ch", identityProvider: "aad",
      claims: [{ typ: "preferred_username", val: "reviewer@alpenkreuz.ch" }, { typ: "oid", val: "test-entra-reviewer" },
        { typ: "name", val: "Actual Contract Reviewer" }, { typ: "roles", val: "Underwriter" }],
    })).toString("base64");
    async function call(method: string, path: string, body?: unknown) {
      const request = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
        method, headers: { "x-atlas-demo-session": session, "x-ms-client-principal": identity },
      });
      let status = 0;
      let data: Record<string, unknown> = {};
      const response = {
        writeHead(code: number) { status = code; },
        end(value?: string) { data = value ? JSON.parse(value) : {}; },
      };
      expect(await handleSubmissionApi(request, response, path)).toBe(true);
      return { status, data };
    }
    try {
      const read = async (path: string) => JSON.parse(await readFile(path, "utf8"));
      const draft = materializeTermsDraft(
        await read(join("terms-drafting-seed", "70_terms_drafting_request.json")),
        await read(join("terms-drafting-seed", "97_expected_terms_draft.json")), "sha256:test",
      );
      draft.id = "td-contract-edit-api-v1";
      await persistTermsDraft(draft, null);
      const { register, policies } = await loadGovernanceSeeds("model-governance-seed");
      const bus = new InProcessEventBus({ runsDirectory: directory });
      const worker = new GovernanceWorker({ bus, register, policies, runsDirectory: directory });
      await bus.publish(createAuditEvent({
        treatyId: draft.treatyId, correlationId: draft.correlationId,
        type: "TermsDraftCreated", actor: { type: "user", userId: "uw.charlotte.waltson" },
        payload: { draftId: draft.id }, outputs: [{ ref: draft.id, hash: hashCanonicalJson(draft) }],
      }));
      worker.unsubscribe();
      const originalFile = join(directory, `${draft.id}.json`);
      const original = await readFile(originalFile, "utf8");
      const input = {
        clauses: draft.clauses, subjectivities: draft.subjectivities,
        contractFields: { contractType: "Excess of loss", legalName: "Example Re AG", address: "1 Example Square\nExample City" },
        reason: "Complete the reviewed contract details.",
      };
      const saved = await call("PUT", `/api/terms-drafts/${draft.id}/content`, input);
      expect(saved.status, JSON.stringify(saved.data)).toBe(200);
      expect(saved.data.documentHash).not.toBe(draft.documentHash);
      expect(saved.data.layers).toEqual(draft.layers);
      const savedId = saved.data.id;
      if (typeof savedId !== "string") throw new Error("Missing saved draft ID");
      const persisted = await read(join(directory, `${savedId}.json`));
      expect(persisted.contractFields).toEqual(input.contractFields);
      expect(persisted.auditEvents.at(-1).details).toMatchObject({
        decidedBy: "reviewer@alpenkreuz.ch", decidedByUserId: "test-entra-reviewer", reason: input.reason,
      });
      const preview = await call("GET", `/api/terms-drafts/${draft.treatyId}/preview`);
      expect(preview.status, JSON.stringify(preview.data)).toBe(200);
      expect(preview.data.schedule).toMatchObject({ contractType: "Excess of loss" });
      expect(preview.data.letterhead).toMatchObject({ legalName: "Example Re AG" });
      expect((await call("POST", `/api/terms-drafts/${savedId}/letterhead-defaults`, { reason: input.reason })).status).toBe(200);
      expect(await loadContractLetterhead({ name: "Example Re" }, null)).toMatchObject({
        contractLetterhead: { legalName: "Example Re AG", addressLines: ["1 Example Square", "Example City"] },
      });
      expect(await loadContractLetterhead({ name: "Original Re" }, null, "2000-01-01T00:00:00.000Z"))
        .toEqual({ name: "Original Re" });
      expect(await loadContractLetterhead({ name: "Original Re" }, null, "2100-01-01T00:00:00.000Z"))
        .toMatchObject({ contractLetterhead: { legalName: "Example Re AG" } });
      const defaultsFiles = await readdir(join(directory, "contract-letterhead"));
      expect((await read(join(directory, "contract-letterhead", defaultsFiles[0]))).decidedBy).toEqual({
        userId: "test-entra-reviewer", email: "reviewer@alpenkreuz.ch",
      });
      expect((await call("PUT", `/api/terms-drafts/${draft.id}/content`, input)).status).toBe(409);
      expect((await call("PUT", `/api/terms-drafts/${savedId}/content`, { ...input, premium: { depositPremiumTotal: 1 } })).status).toBe(400);
      const protectedField = await call("PUT", `/api/terms-drafts/${savedId}/content`, { ...input, contractFields: { quotedRol: ".1" } });
      expect(protectedField.status, JSON.stringify(protectedField.data)).toBe(400);
      expect(await readFile(originalFile, "utf8")).toBe(original);
      const released = { ...persisted, id: "test-released-contract", requestId: "test-released-request", status: "RELEASED" };
      await persistTermsDraft(released, null);
      expect((await call("PUT", `/api/terms-drafts/${released.id}/content`, input)).status).toBe(400);
    } finally {
      vi.unstubAllEnvs();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
