import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import { authorityMatrix, authenticatedBindUser, configuredApprover, getUserRoles } from "./bind-authority.mjs";
import { authorityBreaches, bindSnapshot, decideBind, initialBindState, participationMetrics, requestBind, termsSnapshotHash,
  quoteAction, recordFirmOrder, writeLine } from "./bind-workflow.mjs";
import { BindRepository } from "./bind-repository.mjs";
import { materializeTermsDraft } from "./terms-workflow.mjs";
import { buildContractPreview } from "./contract-preview.mjs";
import { validateContract } from "./contract-validator.mjs";
import { createOutlookBrokerDraft } from "./broker-query.mjs";

const requester = { userId: "actual-underwriter-object", upn: authorityMatrix.profiles[0].upn,
  displayName: "Actual Entra Underwriter", roles: ["Underwriter"] };
const senior = { userId: "actual-senior-object", upn: authorityMatrix.approvers[0].upn,
  displayName: "Actual Entra Senior", roles: ["SeniorUnderwriter"] };

it("routes quote approval to the first configured independent senior, without a single-user restriction", () => {
  const second = { ...authorityMatrix.approvers[0], upn: "second-reviewer@example.test", displayName: "Second reviewer" };
  const configuration = { ...authorityMatrix, approvers: [authorityMatrix.approvers[0], second] };
  expect(configuredApprover(configuration, senior)).toBe(second);
  expect(() => configuredApprover({ ...configuration, approvers: [authorityMatrix.approvers[0]] }, senior)).toThrow("different SeniorUnderwriter");
});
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
    for (const claim of [{ typ: "idtyp", val: "app" }, { typ: "xms_mirid", val: "/subscriptions/test/resourceGroups/test" }]) {
      const serviceRequest = principalRequest(["Underwriter"]);
      const decoded = JSON.parse(Buffer.from(serviceRequest.headers["x-ms-client-principal"], "base64").toString("utf8"));
      decoded.claims.push(claim);
      serviceRequest.headers["x-ms-client-principal"] = Buffer.from(JSON.stringify(decoded)).toString("base64");
      expect(() => authenticatedBindUser(serviceRequest)).toThrow(expect.objectContaining({ status: 403 }));
    }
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

  it.each([
    ["ACCEPT_BROKER_TERMS", .3, ["LINE_EXPOSURE", "PRICING_ADEQUACY"]],
    ["COUNTER_OFFER", .3175, ["LINE_EXPOSURE"]],
  ])("routes %s to the configured senior with exactly the applicable breaches", async (decision, quotedRol, expected) => {
    const { state, snapshot } = await fixture();
    snapshot.metrics = participationMetrics([{ layer: "Primary layer", limit: 195_000_000, technicalRateOnLine: .3175 }],
      [{ layer: "Primary layer", quotedRol }], .4);
    const pending = requestBind({ state, snapshot, user: requester });
    expect(pending.state.status).toBe("PENDING_FOUR_EYES");
    expect(snapshot.metrics.exposureEur).toBe(78_000_000);
    expect(pending.approval.breaches.map(item => item.type)).toEqual(expected);
    expect(pending.approval.assignedApprover).toMatchObject(authorityMatrix.approvers[0]);
    expect(pending.approval.assignedApprover.displayName).toBe("Kian Lambert");
    expect(decideBind({ state: pending.state, approval: pending.approval, snapshot, user: senior,
      action: "APPROVE", comment: `Reviewed ${decision}.` }).state.status).toBe("QUOTE_APPROVED");
  });

  it("approves a quote within authority without binding; otherwise assigns the configured approver", async () => {
    const { state, snapshot } = await fixture();
    const matrix = { ...authorityMatrix, authorities: [{ role: "Underwriter", maxLinePerProgrammeEur: 1e12, minAdequacyRatio: 0.01 }] };
    expect(requestBind({ state, snapshot, user: requester, matrix }).state.status).toBe("QUOTE_APPROVED");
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
    expect(approved.state.status).toBe("QUOTE_APPROVED");
    expect(approved.state.boundSnapshot).toBeNull();
    expect(approved.state.approvedTermsHash).toBe(termsSnapshotHash(snapshot));
    expect(approved.approval.decision.decidedBy).toEqual(senior);
    expect(approved.approval.requestedBy).toEqual(requester);
    expect(decideBind({ ...approved, snapshot, user: senior, action: "APPROVE", comment: "Reviewed and approved." }).unchanged).toBe(true);
    const rejected = decideBind({ state: pending.state, approval: pending.approval, snapshot, user: senior, action: "REJECT", comment: "Revise the price." });
    expect(rejected.state.status).toBe("DRAFT");
    expect(rejected.state.decision.comment).toBe("Revise the price.");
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
      expect((await repository.readState(state.id, state.partitionKey)).document.status).toBe("QUOTE_APPROVED");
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
    expect((await repository.readState(state.id, state.partitionKey)).document.status).toBe("QUOTE_APPROVED");
    expect((await repository.readApproval(pending.approval.id, state.partitionKey)).status).toBe("APPROVED");
  });

  it.each(["unchanged", "changed-above", "changed-within"])("binds or requires re-approval for %s firm-order terms", async mode => {
    const { state, snapshot } = await fixture();
    const requested = requestBind({ state, snapshot, user: requester });
    const approved = decideBind({ state: requested.state, approval: requested.approval, snapshot,
      user: senior, action: "APPROVE", comment: "Independent quote approval." }).state;
    const released = { ...approved, status: "QUOTE_RELEASED", quoteRelease: {
      releasedBy: requester, releasedAt: "2026-11-17T10:00:00Z", termsHash: approved.approvedTermsHash,
      channel: "outlook-draft", messageId: "message-1", webLink: "https://outlook.office.com/mail/drafts/id/message-1",
    } };
    const input = { termsHash: approved.approvedTermsHash, date: "2026-11-17", brokerReference: "BROKER-42",
      ourLinePct: mode === "changed-within" ? .01 : snapshot.metrics.ourLinePct,
      layers: snapshot.metrics.layers.map(layer => ({ layer: layer.layer, quotedRol: mode === "changed-within"
        ? layer.technicalRol * 1.1000013 : mode === "changed-above" ? layer.quotedRol * .99 : layer.quotedRol })) };
    const firm = recordFirmOrder({ state: released, snapshot, input, user: requester });
    expect(firm.status).toBe("FIRM_ORDER_RECEIVED");
    for (const layer of firm.firmOrder.snapshot.metrics.layers) {
      expect(layer.quotedRol).toBe(input.layers.find(item => item.layer === layer.layer).quotedRol);
      expect(layer.quotedPremium).toBeCloseTo(layer.limit * layer.quotedRol, 2);
      expect(firm.firmOrder.snapshot.preview.layers.find(item => item.layer === layer.layer).quotedRol).toBe(layer.quotedRol);
    }
    expect(() => writeLine({ state: firm, snapshot, user: senior, termsHash: firm.firmOrder.termsHash }))
      .toThrow(expect.objectContaining({ status: 403 }));
    expect(() => writeLine({ state: firm, snapshot, user: { ...requester, roles: ["Underwriter", "SeniorUnderwriter"] },
      termsHash: firm.firmOrder.termsHash })).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => writeLine({ state: firm, snapshot, user: requester, termsHash: "sha256:stale" }))
      .toThrow(expect.objectContaining({ status: 409 }));
    const next = writeLine({ state: firm, snapshot, user: requester, termsHash: firm.firmOrder.termsHash });
    if (mode === "changed-above") {
      expect(next).toMatchObject({ status: "FIRM_ORDER_RECEIVED", reapprovalRequired: true, boundBy: null });
      const again = requestBind({ state: next, snapshot: firm.firmOrder.snapshot, user: requester });
      expect(again.state.status).toBe("PENDING_FOUR_EYES");
      const reapproved = decideBind({ state: again.state, approval: again.approval, snapshot: firm.firmOrder.snapshot,
        user: senior, action: "APPROVE", comment: "Re-approved changed order." });
      expect(writeLine({ state: reapproved.state, snapshot, user: requester, termsHash: firm.firmOrder.termsHash }).status).toBe("BOUND");
    } else {
      expect(next).toMatchObject({ status: "BOUND", boundBy: requester, decision: { decidedBy: senior } });
      expect(() => validateContract("treaty-bind-state", next)).not.toThrow();
      if (mode === "unchanged") expect(firm.firmOrder.termsHash).toBe(approved.approvedTermsHash);
    }
  });

  it("computes each contract action on the server and gives Legal precedence", async () => {
    const { state, snapshot } = await fixture();
    const base = { state, referrals: [], breaches: [], assignedApprover: authorityMatrix.approvers[0],
      readinessError: null, canRequest: true, termsHash: termsSnapshotHash(snapshot) };
    for (const [status, label] of [["DRAFT", "Send quote to broker"], ["QUOTE_APPROVED", "Send quote to broker"],
      ["QUOTE_RELEASED", "Record firm order"], ["FIRM_ORDER_RECEIVED", "Bind (write line)"], ["BOUND", "Bound"]]) {
      expect(quoteAction({ ...base, state: { ...state, status } }).label).toBe(label);
    }
    const breaches = [{ type: "LINE_EXPOSURE", actual: 78_000_000, limit: 50_000_000, message: "Above authority" }];
    expect(quoteAction({ ...base, breaches })).toMatchObject({ label: "Send quote for approval",
      reason: expect.stringContaining("78,000,000") });
    expect(quoteAction({ ...base, state: { ...state, status: "PENDING_FOUR_EYES" } })).toMatchObject({
      disabled: true, label: expect.stringContaining(authorityMatrix.approvers[0].displayName),
    });
    expect(quoteAction({ ...base, referrals: [{ clauseId: "CL-EXC-021" }] })).toMatchObject({
      label: "Open Legal referral: CL-EXC-021", disabled: true,
    });
  });

  it("migrates a legacy senior-bound demo record to quote approval once and preserves its history", async () => {
    const directory = await mkdtemp(join(tmpdir(), "atlas-quote-migration-"));
    try {
      const { state, snapshot } = await fixture();
      const legacy = { ...state, schemaVersion: "1.12.0", status: "BOUND", boundSnapshot: snapshot,
        requestedBy: requester, requestedAt: "2026-11-17T09:00:00Z",
        decision: { action: "APPROVE", decidedBy: senior, decidedAt: "2026-11-17T10:00:00Z", comment: "Legacy review." } };
      for (const key of ["approvedSnapshot", "approvedTermsHash", "quoteRelease", "firmOrder", "outlookDraft", "boundBy", "boundAt", "reapprovalRequired"]) delete legacy[key];
      await mkdir(join(directory, "binding"));
      await writeFile(join(directory, "binding", `${state.id}.json`), JSON.stringify({ state: legacy, approvals: {} }));
      const repository = new BindRepository({ directory });
      const migrated = await repository.readState(state.id, state.partitionKey);
      expect(migrated.document).toMatchObject({ status: "QUOTE_APPROVED", boundBy: null, boundSnapshot: null,
        approvedTermsHash: termsSnapshotHash(snapshot), decision: { decidedBy: senior } });
      expect(migrated.document.auditEvents.map(event => event.type)).toEqual(["QuoteLifecycleMigrated"]);
      expect((await repository.readState(state.id, state.partitionKey)).document.revision).toBe(migrated.document.revision);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });

  it.each([false, true])("creates only a delegated Outlook draft and handles oversized PDF=%s", async oversized => {
    const request = principalRequest(["Underwriter"]);
    request.headers["x-ms-token-aad-access-token"] = "delegated-user-token";
    const bytes = Buffer.alloc(oversized ? 3 * 1024 * 1024 + 1 : 16, 32);
    bytes.write("%PDF-1.7");
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      id: "quote-message", webLink: "https://outlook.office.com/mail/drafts/id/quote-message",
    }), { status: 201 }));
    const result = await createOutlookBrokerDraft(request, {
      to: "broker@example.test", cc: "", subject: "Approved quote", body: "Approved financial terms.",
    }, { attachment: { name: "contract.pdf", contentBytes: bytes.toString("base64") } },
    { environment: { NODE_ENV: "production" }, fetcher });
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe("https://graph.microsoft.com/v1.0/me/messages");
    expect(options).toMatchObject({ method: "POST", headers: { Authorization: "Bearer delegated-user-token" } });
    const message = JSON.parse(String(options?.body));
    if (oversized) {
      expect(message.attachments).toBeUndefined();
      expect(result.attachmentNote).toContain("exceeds 3 MB");
    } else {
      expect(message.attachments).toEqual([expect.objectContaining({ name: "contract.pdf", contentType: "application/pdf",
        contentBytes: bytes.toString("base64") })]);
    }
  });
});
