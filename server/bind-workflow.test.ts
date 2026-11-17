import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import { authorityMatrix, authenticatedBindUser, getUserRoles } from "./bind-authority.mjs";
import { authorityBreaches, bindSnapshot, decideBind, initialBindState, participationMetrics, requestBind, termsSnapshotHash } from "./bind-workflow.mjs";
import { BindRepository } from "./bind-repository.mjs";
import { materializeTermsDraft } from "./terms-workflow.mjs";
import { buildContractPreview } from "./contract-preview.mjs";
import { validateContract } from "./contract-validator.mjs";

const requester = { userId: "actual-underwriter-object", upn: authorityMatrix.profiles[0].upn,
  displayName: "Actual Entra Underwriter", roles: ["Underwriter"] };
const senior = { userId: "actual-senior-object", upn: authorityMatrix.approvers[0].upn,
  displayName: "Actual Entra Senior", roles: ["SeniorUnderwriter"] };
function principalRequest(roles: string[]) {
  return { headers: { "x-ms-client-principal": Buffer.from(JSON.stringify({ claims: [
    { typ: "oid", val: requester.userId }, { typ: "preferred_username", val: requester.upn },
    { typ: "name", val: requester.displayName }, ...roles.map(val => ({ typ: "roles", val })),
  ] })).toString("base64"), "x-atlas-demo-session": JSON.stringify({ roles: ["SeniorUnderwriter"] }) } };
}
async function fixture() {
  const read = async (name: string) => JSON.parse(await readFile(join("terms-drafting-seed", name), "utf8"));
  const request = await read("70_terms_drafting_request.json");
  const draft = materializeTermsDraft(request, await read("97_expected_terms_draft.json"), "sha256:fixture");
  const library = await read("71_clause_library.json");
  const house = library.clauses.find(item => item.clauseId === "CL-EXC-020");
  draft.clauses = [{ ...house, source: "replacement" }];
  delete draft.clauses[0].category;
  delete draft.clauses[0].mandatory;
  delete draft.clauses[0].standard;
  delete draft.clauses[0].status;
  draft.escalations = [];
  draft.ourProposedWrittenLinePct = 0.4;
  const pricing = { resultId: "pricing-confirmed-1", layers: draft.layers,
    programmeParticipation: { ourLinePct: 0.4, placementRole: "Lead", decidedBy: requester, decidedAt: "2026-11-17T04:00:00Z" },
    underwriterDecision: { layers: draft.layers.map(item => ({ layer: item.layer, quotedRol: item.agreedRateOnLine,
      quotedPremium: item.limit * item.agreedRateOnLine, decidedBy: requester.upn, decidedAt: "2026-11-17T04:00:00Z" })) } };
  const preview = buildContractPreview({ draft, library, organization: { name: "Test Re" } });
  const snapshot = bindSnapshot({ draft, pricing, preview, library });
  return { draft, pricing, library, snapshot, state: initialBindState(draft) };
}

describe("trusted four-eyes bind controls", () => {
  it("reads only Easy Auth roles and identity, never client-supplied roles", () => {
    expect(getUserRoles(principalRequest(["Underwriter", "Underwriter"]))).toEqual(["Underwriter"]);
    expect(getUserRoles(principalRequest([]))).toEqual([]);
    expect(getUserRoles({ headers: { "x-atlas-demo-session": '{"roles":["SeniorUnderwriter"]}' } })).toEqual([]);
    expect(authenticatedBindUser(principalRequest(["Underwriter"]))).toEqual(requester);
    expect(() => getUserRoles({ headers: { "x-ms-client-principal": "not-base64-json" } })).toThrow("invalid");
    const request = principalRequest([]);
    request.headers["x-ms-client-principal"] = Buffer.from(JSON.stringify({ claims: [
      { typ: "http://schemas.microsoft.com/ws/2008/06/identity/claims/role", val: "SeniorUnderwriter" },
    ] })).toString("base64");
    expect(getUserRoles(request)).toEqual(["SeniorUnderwriter"]);
  });

  it.each(["UnderWriter.Approve", "Underwriter.Approve"])("maps supervisor claim %s only from Easy Auth, without granting authority from client profiles", claim => {
    expect(getUserRoles(principalRequest([claim, "SeniorUnderwriter"]))).toEqual(["SeniorUnderwriter"]);
    expect(authenticatedBindUser(principalRequest([claim])))
      .toEqual({ ...requester, roles: ["SeniorUnderwriter"] });
    expect(getUserRoles({ headers: { "x-atlas-demo-session": JSON.stringify({ roles: [claim] }) } })).toEqual([]);
    expect(getUserRoles(principalRequest(["Unknown.Approve"]))).toEqual(["Unknown.Approve"]);
  });

  it("maps the configured underwriting write claim without elevating read-only or client-supplied roles", () => {
    expect(getUserRoles(principalRequest(["Underwriter.Write", "Underwriter"]))).toEqual(["Underwriter"]);
    expect(authenticatedBindUser(principalRequest(["Underwriter.Write"]))).toEqual(requester);
    expect(getUserRoles(principalRequest(["Underwriter.Read"]))).toEqual(["Underwriter.Read"]);
    expect(getUserRoles({ headers: { "x-atlas-demo-session": '{"roles":["Underwriter.Write"]}' } })).toEqual([]);
  });

  it("computes line exposure and premium share from confirmed quotes", () => {
    const metrics = participationMetrics([
      { layer: "L1", limit: 100_000_000, technicalRateOnLine: 0.1 },
      { layer: "L2", limit: 95_000_000, technicalRateOnLine: 0.05 },
    ], [{ layer: "L1", quotedRol: 0.1, quotedPremium: 10_000_000 },
      { layer: "L2", quotedRol: 0.05, quotedPremium: 4_750_000 }], 0.4);
    expect(metrics.exposureEur).toBe(78_000_000);
    expect(metrics.premiumShareEur).toBe(5_900_000);
    expect(() => participationMetrics([], [], 0.4)).toThrow();
    expect(() => participationMetrics([{ layer: "L1", limit: 100, technicalRateOnLine: 0.1 }], [], 0.4)).toThrow("confirmed");
    expect(() => participationMetrics([{ layer: "L1", limit: 100, technicalRateOnLine: 0.1 }],
      [{ layer: "L1", quotedRol: 0.1, quotedPremium: 99 }], 0.4)).toThrow("premium");
  });

  it("checks exposure and unrounded adequacy but never treats clauses as authority breaches", () => {
    const metrics = { exposureEur: 78_000_000, layers: [
      { layer: "L1", quotedRol: 0.094999999, technicalRol: 0.1, adequacy: 0.94999999 },
      { layer: "L2", quotedRol: 0.095, technicalRol: 0.1, adequacy: 0.95 },
    ] };
    const breaches = authorityBreaches(metrics, authorityMatrix.authorities[0]);
    expect(breaches.map(item => item.type)).toEqual(["LINE_EXPOSURE", "PRICING_ADEQUACY"]);
    expect(breaches[0].message).toContain("78,000,000");
    expect(breaches[0].message).toContain("50,000,000");
    expect(breaches[1].layer).toBe("L1");
    expect(authorityBreaches({ exposureEur: 50_000_000, layers: [metrics.layers[1]] }, authorityMatrix.authorities[0])).toEqual([]);
  });

  it("binds within authority directly; otherwise assigns the configured approver and retries idempotently", async () => {
    const { state, snapshot } = await fixture();
    const matrix = { ...authorityMatrix, authorities: [{ role: "Underwriter", maxLinePerProgrammeEur: 1e12, minAdequacyRatio: 0.01 }] };
    expect(requestBind({ state, snapshot, user: requester, matrix }).state.status).toBe("BOUND");
    const pending = requestBind({ state, snapshot, user: requester });
    expect(pending.state.status).toBe("PENDING_FOUR_EYES");
    expect(pending.approval?.assignedApprover.upn).toBe(authorityMatrix.approvers[0].upn);
    expect(requestBind({ state: pending.state, snapshot, user: requester }).unchanged).toBe(true);
    expect(() => requestBind({ state, snapshot, user: senior })).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => validateContract("delegated-authority-matrix", authorityMatrix)).not.toThrow();
    expect(() => validateContract("treaty-bind-state", pending.state)).not.toThrow();
    expect(() => validateContract("bind-approval", pending.approval)).not.toThrow();
  });

  it("blocks Legal before delegated-authority evaluation", async () => {
    const { state, snapshot } = await fixture();
    snapshot.openLegalReferrals = [{ key: "legal-1", clauseId: "CL-EXC-021", rule: "non_standard_clause", status: "OPEN" }];
    expect(() => requestBind({ state, snapshot, user: requester })).toThrow("Open Legal referral: CL-EXC-021");
  });

  it("requires the assigned independent SeniorUnderwriter, a comment and an unchanged terms hash", async () => {
    const { state, snapshot } = await fixture();
    const pending = requestBind({ state, snapshot, user: requester });
    const decide = (user = senior, input = snapshot, comment = "Reviewed and approved.") => decideBind({
      state: pending.state, approval: pending.approval, snapshot: input, user, action: "APPROVE", comment,
    });
    expect(() => decide(requester)).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => decide({ ...senior, upn: requester.upn.toUpperCase() })).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => decide(senior, snapshot, " ")).toThrow(expect.objectContaining({ status: 400 }));
    const stale = structuredClone(snapshot);
    stale.draft.contractFields = { territory: "Changed after request" };
    expect(termsSnapshotHash(stale)).not.toBe(termsSnapshotHash(snapshot));
    expect(() => decide(senior, stale)).toThrow(expect.objectContaining({ status: 409 }));
    const approved = decide();
    expect(approved.state.status).toBe("BOUND");
    expect(approved.approval.decision.decidedBy).toEqual(senior);
    expect(approved.approval.requestedBy).toEqual(requester);
    expect(decideBind({ ...approved, snapshot, user: senior, action: "APPROVE", comment: "Reviewed and approved." }).unchanged).toBe(true);
    const rejected = decideBind({ state: pending.state, approval: pending.approval, snapshot, user: senior, action: "REJECT", comment: "Revise the price." });
    expect(rejected.state.status).toBe("UNDERWRITING");
    expect(rejected.approval.status).toBe("REJECTED");
  });

  it("persists approval and state together; rejects a concurrent stale write without losing the winner", async () => {
    const directory = await mkdtemp(join(tmpdir(), "atlas-bind-"));
    try {
      const { state, snapshot } = await fixture();
      const repository = new BindRepository({ directory });
      const pending = requestBind({ state, snapshot, user: requester });
      await repository.commit(pending.state, null, pending.approval, true);
      const loaded = await repository.readState(state.id, state.partitionKey);
      const approval = await repository.readApproval(pending.approval.id, state.partitionKey);
      const decision = decideBind({ state: loaded.document, approval, snapshot, user: senior, action: "APPROVE", comment: "Reviewed." });
      await repository.commit(decision.state, loaded.etag, decision.approval);
      await expect(repository.commit(pending.state, loaded.etag)).rejects.toMatchObject({ status: 409 });
      expect((await repository.readState(state.id, state.partitionKey)).document.status).toBe("BOUND");
      expect((await repository.readApproval(approval.id, state.partitionKey)).status).toBe("APPROVED");
      expect((await repository.pendingApprovals(senior.upn)).approvals).toEqual([]);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });

  it.each(["local", "blob"])("returns null for missing %s bind records even without a partition key", async provider => {
    const directory = await mkdtemp(join(tmpdir(), "atlas-bind-missing-"));
    try {
      const blobs = provider === "blob" ? { getBlobClient: () => ({ download: async () => {
        throw Object.assign(new Error("Missing blob"), { statusCode: 404 });
      } }) } : null;
      const repository = new BindRepository({ directory, blobs });
      for (const partitionKey of [undefined, "treaty"]) {
        await expect(repository.readState("bind-missing", partitionKey)).resolves.toBeNull();
        await expect(repository.readApproval("bind-missing-approval-1", partitionKey)).resolves.toBeNull();
      }
    } finally { await rm(directory, { recursive: true, force: true }); }
  });

  it("conditionally commits state and approval in one Cosmos partition and reports batch conflicts", async () => {
    const { state, snapshot } = await fixture();
    const pending = requestBind({ state, snapshot, user: requester });
    const batch = vi.fn().mockResolvedValue({ code: 200, result: [{ statusCode: 200 }, { statusCode: 201 }] });
    const repository = new BindRepository({ container: { items: { batch } } });
    await repository.commit(pending.state, "state-etag", pending.approval, true);
    expect(batch).toHaveBeenCalledWith([
      expect.objectContaining({ operationType: "Replace", id: state.id, ifMatch: "state-etag" }),
      expect.objectContaining({ operationType: "Create", resourceBody: pending.approval }),
    ], state.partitionKey);
    batch.mockResolvedValueOnce({ code: 207, result: [{ statusCode: 412 }, { statusCode: 424 }] });
    await expect(repository.commit(pending.state, "stale-etag", pending.approval)).rejects.toMatchObject({ status: 409 });
  });

  it("uses a single conditional Blob journal so a failed approval write cannot partially bind", async () => {
    const { state, snapshot } = await fixture();
    const pending = requestBind({ state, snapshot, user: requester });
    let journal: string | null = null;
    let etag = 0;
    const blobs = {
      getBlobClient: () => ({ download: async () => {
        if (!journal) throw Object.assign(new Error("Missing"), { statusCode: 404 });
        return { readableStreamBody: Readable.from([journal]), etag: String(etag) };
      } }),
      getBlockBlobClient: () => ({ uploadData: async (bytes: Buffer, options: { conditions: { ifNoneMatch?: string; ifMatch?: string } }) => {
        if ((options.conditions.ifNoneMatch && journal) || (options.conditions.ifMatch && options.conditions.ifMatch !== String(etag))) {
          throw Object.assign(new Error("Concurrent write"), { statusCode: 412 });
        }
        journal = bytes.toString("utf8");
        etag++;
      } }),
    };
    const repository = new BindRepository({ blobs });
    await repository.commit(pending.state, null, pending.approval, true);
    const saved = await repository.readState(state.id, state.partitionKey);
    const decision = decideBind({ state: saved.document, approval: pending.approval, snapshot, user: senior, action: "APPROVE", comment: "Independent review." });
    await repository.commit(decision.state, saved.etag, decision.approval);
    await expect(repository.commit(pending.state, saved.etag, pending.approval)).rejects.toMatchObject({ status: 409 });
    expect((await repository.readState(state.id, state.partitionKey)).document.status).toBe("BOUND");
    expect((await repository.readApproval(pending.approval.id, state.partitionKey)).status).toBe("APPROVED");
  });
});
