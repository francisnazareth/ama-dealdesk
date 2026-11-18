import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { handleSubmissionApi, persistTermsDraft } from "./submission-api.mjs";
import * as bindAuthority from "./bind-authority.mjs";
import { BindRepository } from "./bind-repository.mjs";
import { bindStateId } from "./bind-workflow.mjs";
import { materializeTechnicalPricingResult, recordLayerDecision } from "./pricing-workflow.mjs";
import { materializeTermsDraft } from "./terms-workflow.mjs";
import { collectBrokerWarnings } from "./broker-query-consolidation.mjs";
import { validateContract } from "./contract-validator.mjs";

const { authorityMatrix } = bindAuthority;
const underwriter = { userId: "actual-underwriter-object", upn: authorityMatrix.profiles[0].upn,
  displayName: "Actual Underwriter Name", roles: ["Underwriter"] };
const senior = { userId: "actual-senior-object", upn: authorityMatrix.approvers[0].upn,
  displayName: "Actual Senior Name", roles: ["SeniorUnderwriter"] };
const supervisor = { ...senior, roles: ["UnderWriter.Approve"] };
const entraSupervisor = { ...senior, roles: ["Underwriter.Approve"] };
const entraUnderwriter = { ...underwriter, roles: ["Underwriter.Write"] };

describe("four-eyes HTTP workflow", () => {
  it("enforces Legal separation, trusted roles, independent decisions, hashes, governance and durable idempotency", async () => {
    const directory = await mkdtemp(join(tmpdir(), "atlas-bind-http-"));
    vi.stubEnv("DATA_PROVIDER", "json");
    vi.stubEnv("DATA_RUNS_DIR", directory);
    vi.stubEnv("STORAGE_BLOB_ENDPOINT", "");
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("WEBSITE_INSTANCE_ID", "quote-lifecycle-test");
    vi.stubEnv("ATLAS_GRAPH_DRAFTS", "true");
    const graph = vi.fn(async () => new Response(JSON.stringify({
      id: "quote-message-1", webLink: "https://outlook.office.com/mail/drafts/id/quote-message-1",
    }), { status: 201, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", graph);
    const authorityCheck = vi.spyOn(bindAuthority, "delegatedAuthority");
    const read = async (directory: string, name: string) => JSON.parse(await readFile(join(directory, name), "utf8"));
    const save = async document => writeFile(join(directory, `${document.id}.json`), JSON.stringify(document));
    async function call(method: string, url: string, user = underwriter, body?: unknown, authenticated = true) {
      const request = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
        method, url, headers: {
          "x-ms-token-aad-access-token": "delegated-test-token",
          "x-atlas-demo-session": '{"userId":"usr-manager","email":"fake@alpenkreuz.ch","roles":["SeniorUnderwriter"]}',
          ...(authenticated ? { "x-ms-client-principal": Buffer.from(JSON.stringify({ claims: [
            { typ: "oid", val: user.userId }, { typ: "preferred_username", val: user.upn },
            { typ: "name", val: user.displayName }, ...user.roles.map(val => ({ typ: "roles", val })),
          ] })).toString("base64") } : {}),
        },
      });
      let status = 0;
      let data;
      const response = { writeHead(code: number) { status = code; }, end(text: string) { data = JSON.parse(text); } };
      expect(await handleSubmissionApi(request, response, new URL(url, "http://localhost").pathname)).toBe(true);
      return { status, data };
    }
    async function fixture(suffix: string, line = 0.4, adequate = false) {
      const request = await read("terms-drafting-seed", "70_terms_drafting_request.json");
      request.requestId = request.id = `tdr-bind-http-${suffix}`;
      request.submissionId = `SUB-bind-${suffix}`;
      request.ourProposedWrittenLinePct = line;
      const pricingRequest = await read("technical-pricing-seed", "50_technical_pricing_request.json");
      pricingRequest.requestId = pricingRequest.id = `tpr-bind-http-${suffix}`;
      pricingRequest.submissionId = request.submissionId;
      let pricing = materializeTechnicalPricingResult(pricingRequest,
        await read("technical-pricing-seed", "95_expected_pricing_result.json"));
      for (const decision of request.layerDecisions) {
        const layer = pricing.layers.find(item => item.layer === decision.layer);
        const rate = adequate ? layer.technicalRateOnLine : decision.agreedRateOnLine;
        pricing = recordLayerDecision({ result: pricing, layerName: layer.layer, actor: { ...underwriter, email: underwriter.upn },
          decision: { quotedRol: rate, decision: "COUNTER_OFFER", reason: "Human reviewed quote.",
            programmeParticipation: { ourLinePct: line, placementRole: "Follow" } } }).updated;
        decision.agreedRateOnLine = rate;
      }
      request.technicalPricingResultId = pricing.resultId;
      pricing.termsDraftingRequestRef = `terms-drafting/${request.treatyId}/${request.id}.json`;
      const draft = materializeTermsDraft(request, await read("terms-drafting-seed", "97_expected_terms_draft.json"), "sha256:bind-http");
      draft.id = `td-bind-http-${suffix}-v1`;
      draft.layers = draft.layers.map(item => {
        const quote = pricing.underwriterDecision.layers.find(decision => decision.layer === item.layer);
        return { ...item, agreedRateOnLine: quote.quotedRol, depositPremium: quote.quotedPremium,
          agreedToTechnicalRatio: quote.adequacy, underwriterAction: quote.decision, reason: quote.reason };
      });
      draft.premium.depositPremiumTotal = draft.layers.reduce((sum, item) => sum + item.depositPremium, 0);
      await save(pricingRequest);
      await save(pricing);
      await save(request);
      await persistTermsDraft(draft, null);
      return { draft, pricing, request };
    }
    async function reconfirmAfterReset(pricing, acceptFirstLayer = false) {
      let current = await call("GET", `/api/technical-pricing/${pricing.requestId}`);
      expect(current.status, JSON.stringify(current.data)).toBe(200);
      expect(current.data.underwriterDecision).toBeNull();
      expect(current.data.termsDraftingRequestRef).toBeUndefined();
      expect(current.data.resultId).not.toBe(pricing.resultId);
      for (const decision of pricing.underwriterDecision.layers) {
        const accept = acceptFirstLayer && decision.layer === pricing.layers[0].layer;
        const quotedRol = accept ? pricing.layers[0].proposedRateOnLine : decision.quotedRol;
        current = await call("POST", `/api/technical-pricing/${current.data.resultId}/layers/${encodeURIComponent(decision.layer)}/decision`,
          underwriter, { quotedRol, decision: accept ? "ACCEPT_BROKER_TERMS" : decision.decision,
            reason: accept ? "Accept broker's rate - relationship / market conditions." : decision.reason,
            programmeParticipation: { ourLinePct: pricing.programmeParticipation.ourLinePct,
              placementRole: pricing.programmeParticipation.placementRole } });
        expect(current.status, JSON.stringify(current.data)).toBe(200);
      }
      return current.data;
    }
    try {
      const pricingRequest = await read("technical-pricing-seed", "50_technical_pricing_request.json");
      pricingRequest.requestId = pricingRequest.id = "tpr-bind-http-pricing-authority";
      pricingRequest.submissionId = "SUB-bind-pricing-authority";
      const pricing = materializeTechnicalPricingResult(pricingRequest,
        await read("technical-pricing-seed", "95_expected_pricing_result.json"));
      await save(pricingRequest);
      await save(pricing);
      const participationInput = { ourLinePct: .31, placementRole: "Lead" };
      const participationUrl = `/api/technical-pricing/${pricing.resultId}/participation`;
      const layer = pricing.layers[0];
      const decisionUrl = (resultId: string) => `/api/technical-pricing/${resultId}/layers/${encodeURIComponent(layer.layer)}/decision`;
      const quote = { quotedRol: layer.technicalRateOnLine, decision: "COUNTER_OFFER", reason: "Human reviewed quote." };
      expect((await call("POST", decisionUrl(pricing.resultId), underwriter,
        { ...quote, reason: " ", programmeParticipation: participationInput })).status).toBe(400);
      for (const unauthorized of [supervisor, entraSupervisor, { ...underwriter, roles: ["Underwriter.Read"] },
        { ...underwriter, roles: [] }]) {
        expect((await call("PUT", participationUrl, unauthorized, participationInput)).status).toBe(403);
        expect((await call("POST", decisionUrl(pricing.resultId), unauthorized, quote)).status).toBe(403);
      }
      const participation = await call("PUT", participationUrl, entraUnderwriter, participationInput);
      expect(participation.status, JSON.stringify(participation.data)).toBe(200);
      expect(participation.data.programmeParticipation).toMatchObject({ ...participationInput, decidedBy: underwriter });
      const quoted = await call("POST", decisionUrl(participation.data.resultId), entraUnderwriter, quote);
      expect(quoted.status, JSON.stringify(quoted.data)).toBe(200);
      expect(quoted.data.underwriterDecision.layers).toEqual([expect.objectContaining({
        layer: layer.layer, quotedRol: quote.quotedRol, decidedBy: underwriter.upn,
      })]);
      expect((await call("GET", "/api/auth/principal", entraUnderwriter)).data).toMatchObject(underwriter);
      const { draft, pricing: pendingPricing } = await fixture("pending");
      const principal = await call("GET", "/api/auth/principal");
      expect(principal.data).toMatchObject(underwriter);
      expect(principal.data.quoteAuthority).toMatchObject({ currency: "EUR", minAdequacyRatio: .95,
        maxLinePerProgrammeEur: 50_000_000, assignedApprover: authorityMatrix.approvers[0] });
      expect((await call("GET", "/api/auth/principal", supervisor)).data).toMatchObject(senior);
      expect((await call("GET", "/api/auth/principal", entraSupervisor)).data).toMatchObject(senior);
      expect((await call("POST", `/api/terms-drafts/${draft.id}/bind`, underwriter, {}, false)).status).toBe(401);
      authorityCheck.mockClear();
      const context = await call("GET", `/api/terms-drafts/${draft.id}/bind`);
      expect(context.status, JSON.stringify(context.data)).toBe(200);
      expect(context.data.metrics.exposureEur).toBe(draft.layers.reduce((sum, item) => sum + item.limit * 0.4, 0));
      expect(context.data.referrals).toEqual(expect.arrayContaining([expect.objectContaining({ clauseId: "CL-EXC-021" })]));
      expect(context.data.breaches).toEqual([]);
      expect(authorityCheck).not.toHaveBeenCalled();
      expect((await call("POST", `/api/terms-drafts/${draft.id}/bind`, underwriter, { termsHash: context.data.termsHash })).data.error).toContain("Open Legal referral");
      expect(authorityCheck).not.toHaveBeenCalled();
      const legalKey = context.data.referrals.find(item => item.clauseId === "CL-EXC-021").key;
      expect((await call("POST", `/api/terms-drafts/${draft.id}/escalations/${encodeURIComponent(legalKey)}`,
        supervisor, { action: "APPROVE", reason: "Not Legal authority." })).status).toBe(403);
      const replacement = await call("POST", `/api/terms-drafts/${draft.id}/replace-house-standard`, underwriter, { clauseId: "CL-EXC-021" });
      expect(replacement.status, JSON.stringify(replacement.data)).toBe(200);
      expect(replacement.data.clauses.some(item => item.clauseId === "CL-EXC-021")).toBe(false);
      expect(replacement.data.referralResolutions[0]).toMatchObject({
        fromClauseId: "CL-EXC-021", toClauseId: "CL-EXC-020", status: "RESOLVED_BY_STANDARD_CLAUSE", resolvedBy: underwriter,
      });
      expect(collectBrokerWarnings([], null, null, replacement.data)).toEqual(expect.arrayContaining([
        expect.objectContaining({ category: "ask_broker", text: expect.stringContaining("CL-EXC-020") }),
      ]));
      const clean = await call("GET", `/api/terms-drafts/${draft.id}/bind`);
      expect(clean.data.referrals).toEqual([]);
      expect(authorityCheck).toHaveBeenCalledOnce();
      expect(clean.data.breaches.map(item => item.type)).toEqual(expect.arrayContaining(["LINE_EXPOSURE", "PRICING_ADEQUACY"]));
      expect((await call("POST", `/api/terms-drafts/${replacement.data.id}/quote-release`, underwriter,
        { termsHash: clean.data.termsHash, to: "broker@example.test", subject: "Not approved", body: "Cannot release yet." })).status).toBe(409);
      expect(graph).not.toHaveBeenCalled();
      const pending = await call("POST", `/api/terms-drafts/${replacement.data.id}/quote-approval`, underwriter, { termsHash: clean.data.termsHash });
      expect((await call("GET", "/api/bind-approvals", supervisor)).status).toBe(200);
      expect((await call("GET", "/api/bind-approvals", entraSupervisor)).status).toBe(200);
      expect(pending.status, JSON.stringify(pending.data)).toBe(200);
      expect(pending.data.state.status).toBe("PENDING_FOUR_EYES");
      expect(pending.data.approval.assignedApprover.upn).toBe(authorityMatrix.approvers[0].upn);
      expect(pending.data.approval.snapshot.draft.layers[0]).toMatchObject({
        underwriterAction: "COUNTER_OFFER", reason: "Human reviewed quote.",
      });
      const approval = pending.data.approval;
      const decision = { partitionKey: approval.partitionKey, action: "APPROVE", comment: "Independent review complete." };
      expect((await call("GET", "/api/bind-approvals", underwriter)).status).toBe(403);
      expect((await call("GET", "/api/bind-approvals", senior)).data.approvals.map(item => item.id)).toContain(approval.id);
      expect((await call("POST", `/api/bind-approvals/${approval.id}`, underwriter, decision)).status).toBe(403);
      expect((await call("POST", `/api/bind-approvals/${approval.id}`, entraUnderwriter, decision)).status).toBe(403);
      expect((await call("POST", `/api/bind-approvals/${approval.id}`, { ...underwriter, roles: ["SeniorUnderwriter"] }, decision)).status).toBe(403);
      expect((await call("POST", `/api/bind-approvals/${approval.id}`, senior, { ...decision, comment: " " })).status).toBe(400);
      const repeated = await call("POST", `/api/terms-drafts/${replacement.data.id}/quote-approval`, underwriter, { termsHash: clean.data.termsHash });
      expect(repeated.data.approval.id).toBe(approval.id);
      const approved = await call("POST", `/api/bind-approvals/${approval.id}`, entraSupervisor, decision);
      expect(approved.status, JSON.stringify(approved.data)).toBe(200);
      expect(approved.data.state.status).toBe("QUOTE_APPROVED");
      expect((await call("POST", `/api/bind-approvals/${approval.id}`, senior, decision)).status).toBe(200);
      const repository = new BindRepository({ directory });
      const beforeRelease = (await repository.readState(bindStateId(draft.requestId), draft.partitionKey)).document;
      expect(beforeRelease.boundBy).toBeNull();
      expect(beforeRelease.auditEvents.filter(item => item.type === "TreatyBound")).toHaveLength(0);
      const quotePreview = await call("POST", `/api/terms-drafts/${replacement.data.id}/quote-preview`, underwriter,
        { termsHash: clean.data.termsHash });
      expect(quotePreview.status, JSON.stringify(quotePreview.data)).toBe(200);
      expect(quotePreview.data.body).toContain("CL-EXC-021 replaced by CL-EXC-020");
      expect(quotePreview.data.body).toContain("Quote valid until:");
      expect(quotePreview.data.body).toContain("Firm order required by:");
      const quoteInput = { to: "broker@example.test", cc: "", subject: quotePreview.data.subject,
        body: quotePreview.data.body, termsHash: clean.data.termsHash };
      expect((await call("POST", `/api/terms-drafts/${replacement.data.id}/quote-release`, senior, quoteInput)).status).toBe(403);
      expect((await call("POST", `/api/terms-drafts/${replacement.data.id}/quote-release`, underwriter,
        { ...quoteInput, termsHash: "sha256:stale" })).status).toBe(409);
      expect((await call("POST", `/api/terms-drafts/${replacement.data.id}/bind`, senior, { termsHash: clean.data.termsHash })).status).toBe(403);
      expect((await call("POST", `/api/terms-drafts/${replacement.data.id}/bind`, { ...underwriter,
        roles: ["Underwriter", "SeniorUnderwriter"] }, { termsHash: clean.data.termsHash })).status).toBe(403);
      expect((await call("POST", `/api/terms-drafts/${replacement.data.id}/bind`, underwriter, { termsHash: clean.data.termsHash })).status).toBe(409);
      const drafts = await Promise.all([1, 2].map(() => call("POST",
        `/api/terms-drafts/${replacement.data.id}/quote-release`, underwriter, quoteInput)));
      expect(drafts.map(item => item.status), JSON.stringify(drafts)).toContain(201);
      expect(drafts.every(item => [200, 201, 409].includes(item.status))).toBe(true);
      expect(graph).toHaveBeenCalledOnce();
      const graphCall = graph.mock.calls[0];
      expect(graphCall[0]).toBe("https://graph.microsoft.com/v1.0/me/messages");
      expect(graphCall[1].method).toBe("POST");
      expect(graphCall[1].headers.Authorization).toBe("Bearer delegated-test-token");
      const released = await call("POST", `/api/terms-drafts/${replacement.data.id}/quote-release`, underwriter, quoteInput);
      expect(released.data.state.status).toBe("QUOTE_RELEASED");
      expect(released.data.draft.id).toBe("quote-message-1");
      expect(graph).toHaveBeenCalledOnce();
      const firmInput = { termsHash: clean.data.termsHash, date: "2026-11-17", brokerReference: "BROKER-42",
        ourLinePct: beforeRelease.approvedSnapshot.metrics.ourLinePct,
        layers: beforeRelease.approvedSnapshot.metrics.layers.map(item => ({ layer: item.layer, quotedRol: item.quotedRol })) };
      const firm = await call("POST", `/api/terms-drafts/${replacement.data.id}/firm-order`, underwriter, firmInput);
      expect(firm.status, JSON.stringify(firm.data)).toBe(200);
      expect(firm.data.state).toMatchObject({ status: "FIRM_ORDER_RECEIVED", firmOrder: { termsHash: clean.data.termsHash } });
      expect((await call("POST", `/api/terms-drafts/${replacement.data.id}/bind`, underwriter, { termsHash: "sha256:stale" })).status).toBe(409);
      const written = await call("POST", `/api/terms-drafts/${replacement.data.id}/bind`, underwriter, { termsHash: clean.data.termsHash });
      expect(written.status, JSON.stringify(written.data)).toBe(200);
      expect(written.data.state).toMatchObject({ status: "BOUND", boundBy: underwriter });
      const bound = (await repository.readState(bindStateId(draft.requestId), draft.partitionKey)).document;
      expect(bound.auditEvents.filter(item => item.type === "TreatyBound")).toHaveLength(1);
      for (const type of ["FourEyesApproved", "TreatyBound"]) {
        expect(bound.auditEvents.find(item => item.type === type).payload).toMatchObject({ requestedBy: underwriter, approver: senior });
      }
      for (const type of ["FourEyesRequested", "FourEyesApproved", "QuoteReleased", "FirmOrderRecorded", "TreatyBound"]) {
        expect(bound.auditEvents.find(item => item.type === type)).toMatchObject({
          payload: { userUpn: type === "FourEyesApproved" ? senior.upn : underwriter.upn,
            role: type === "FourEyesApproved" ? "SeniorUnderwriter" : "Underwriter",
            time: expect.any(String), termsHash: clean.data.termsHash },
        });
      }
      for (const type of ["FourEyesRequested", "FourEyesApproved", "QuoteReleased"]) {
        expect(bound.auditEvents.find(item => item.type === type).payload.valueIds.length).toBeGreaterThan(0);
      }
      expect(bound.auditEvents.find(item => item.type === "QuoteReleased").payload).toMatchObject({
        channel: "outlook-draft", messageId: "quote-message-1",
      });
      expect(bound.auditEvents.map(item => item.type)).toEqual(expect.arrayContaining(["ClauseReplacedWithStandard", "ReferralResolved"]));
      const preview = await call("GET", `/api/terms-drafts/${draft.id}/preview`);
      expect(preview.data).toMatchObject({ approved: true, fourEyesApproved: true, binding: { status: "BOUND" } });
      expect(preview.data.reviews.filter(item => item.open)).toEqual([]);
      const edit = { clauses: replacement.data.clauses, subjectivities: replacement.data.subjectivities,
        contractFields: { programmeName: "Changed after request" }, reason: "Refresh terms." };
      expect((await call("PUT", `/api/terms-drafts/${replacement.data.id}/content`, underwriter, edit)).status).toBe(403);
      expect((await call("POST", `/api/terms-drafts/${replacement.data.id}/reset-demo`, senior, {})).status).toBe(403);
      expect((await call("POST", `/api/terms-drafts/${replacement.data.id}/reset-demo`, underwriter, {})).data.state.status).toBe("DRAFT");
      const rehearsedPricing = await reconfirmAfterReset(pendingPricing);
      expect(rehearsedPricing.termsDraftingRequestRef).not.toBe(pendingPricing.termsDraftingRequestRef);
      const resetContext = await call("GET", `/api/terms-drafts/${draft.id}/bind`);
      expect(resetContext.data.referrals).toEqual(expect.arrayContaining([expect.objectContaining({ clauseId: "CL-EXC-021" })]));
      const resetDraft = (await repository.readState(bindStateId(draft.requestId), draft.partitionKey)).document.currentDraft;
      const restored = await call("POST", `/api/terms-drafts/${resetDraft.id}/replace-house-standard`, underwriter, { clauseId: "CL-EXC-021" });
      expect(restored.status, JSON.stringify(restored.data)).toBe(200);
      const restoredContext = await call("GET", `/api/terms-drafts/${draft.id}/bind`);
      const again = await call("POST", `/api/terms-drafts/${draft.id}/quote-approval`, underwriter, { termsHash: restoredContext.data.termsHash });
      const current = (await repository.readState(bindStateId(draft.requestId), draft.partitionKey)).document.currentDraft;
      expect((await call("PUT", `/api/terms-drafts/${current.id}/content`, senior, edit)).status).toBe(403);
      const changed = await call("PUT", `/api/terms-drafts/${current.id}/content`, underwriter, { ...edit, clauses: current.clauses, subjectivities: current.subjectivities });
      expect(changed.status, JSON.stringify(changed.data)).toBe(200);
      const stale = await call("POST", `/api/bind-approvals/${again.data.approval.id}`, senior, decision);
      expect(stale.status, JSON.stringify(stale.data)).toBe(409);
      expect((await repository.readApproval(again.data.approval.id, draft.partitionKey)).status).toBe("VOID");
      const updatedContext = await call("GET", `/api/terms-drafts/${draft.id}/bind`);
      const finalRequest = await call("POST", `/api/terms-drafts/${changed.data.id}/quote-approval`, underwriter, { termsHash: updatedContext.data.termsHash });
      const rejected = await call("POST", `/api/bind-approvals/${finalRequest.data.approval.id}`, senior, { ...decision, action: "REJECT", comment: "Revise the price." });
      expect(rejected.status, JSON.stringify(rejected.data)).toBe(200);
      expect(rejected.data.state).toMatchObject({ status: "DRAFT", decision: { comment: "Revise the price.", decidedBy: senior } });
      const historical = await call("GET", `/api/bind-approvals/${approval.id}?partitionKey=${encodeURIComponent(approval.partitionKey)}`, senior);
      expect(historical.data.preview.binding.decision.comment).toBe(decision.comment);
      expect(historical.data.preview.binding.status).toBe("DRAFT");
      const within = await fixture("within", 0.05, true);
      const standard = await call("POST", `/api/terms-drafts/${within.draft.id}/replace-house-standard`, underwriter, { clauseId: "CL-EXC-021" });
      const withinContext = await call("GET", `/api/terms-drafts/${within.draft.id}/bind`);
      expect(withinContext.data.breaches).toEqual([]);
      const direct = await call("POST", `/api/terms-drafts/${standard.data.id}/quote-preview`, underwriter, { termsHash: withinContext.data.termsHash });
      expect(direct.status, JSON.stringify(direct.data)).toBe(200);
      expect(direct.data.state.status).toBe("QUOTE_APPROVED");
      expect(direct.data.state.currentApprovalId).toBeNull();
      const withinRelease = await call("POST", `/api/terms-drafts/${standard.data.id}/quote-release`, underwriter, {
        to: "broker@example.test", cc: "", termsHash: direct.data.termsHash, subject: direct.data.subject, body: direct.data.body,
      });
      expect(withinRelease.status, JSON.stringify(withinRelease.data)).toBe(201);
      expect(withinRelease.data.state.status).toBe("QUOTE_RELEASED");
      expect(() => validateContract("treaty-bind-state", bound)).not.toThrow();
      const amended = await fixture("amended", .4, true);
      const amendedStandard = await call("POST", `/api/terms-drafts/${amended.draft.id}/replace-house-standard`,
        underwriter, { clauseId: "CL-EXC-021" });
      const amendedId = amendedStandard.data.id;
      const amendedContext = await call("GET", `/api/terms-drafts/${amendedId}/bind`);
      const amendedRequest = await call("POST", `/api/terms-drafts/${amendedId}/quote-approval`,
        underwriter, { termsHash: amendedContext.data.termsHash });
      expect(amendedRequest.status, JSON.stringify(amendedRequest.data)).toBe(200);
      const amendedApproval = amendedRequest.data.approval;
      expect((await call("POST", `/api/bind-approvals/${amendedApproval.id}`, senior,
        { partitionKey: amendedApproval.partitionKey, action: "APPROVE", comment: "Approve original quote." })).status).toBe(200);
      expect((await call("POST", `/api/terms-drafts/${amendedId}/quote-copy`, underwriter,
        { ...quoteInput, termsHash: amendedContext.data.termsHash })).data.state.status).toBe("QUOTE_RELEASED");
      const amendedOrder = await call("POST", `/api/terms-drafts/${amendedId}/firm-order`, underwriter, {
        ...firmInput, termsHash: amendedContext.data.termsHash, ourLinePct: .41,
        layers: amended.pricing.underwriterDecision.layers.map(item => ({ layer: item.layer, quotedRol: item.quotedRol })),
      });
      expect(amendedOrder.status, JSON.stringify(amendedOrder.data)).toBe(200);
      const amendedHash = amendedOrder.data.state.firmOrder.termsHash;
      const needsApproval = await call("POST", `/api/terms-drafts/${amendedId}/bind`, underwriter, { termsHash: amendedHash });
      expect(needsApproval.status, JSON.stringify(needsApproval.data)).toBe(409);
      expect(needsApproval.data.error).toBe("Terms changed since approval \u2013 re-approval required");
      const reapprovalContext = await call("GET", `/api/terms-drafts/${amendedId}/bind`);
      expect(reapprovalContext.data.precheck).toMatchObject({ action: "approval", label: "Send for re-approval" });
      const amendedState = (await repository.readState(bindStateId(amended.draft.requestId), amended.draft.partitionKey)).document;
      expect(amendedState.auditEvents.find(item => item.type === "ReapprovalRequired").payload).toMatchObject({
        termsHash: amendedHash, userUpn: underwriter.upn, role: "Underwriter",
      });
      const reapproval = await call("POST", `/api/terms-drafts/${amendedId}/quote-approval`, underwriter, { termsHash: amendedHash });
      expect(reapproval.status, JSON.stringify(reapproval.data)).toBe(200);
      expect(reapproval.data.state.status).toBe("PENDING_FOUR_EYES");
      const reapproved = await call("POST", `/api/bind-approvals/${reapproval.data.approval.id}`, senior,
        { partitionKey: amended.draft.partitionKey, action: "APPROVE", comment: "Approve the final 41% line." });
      expect(reapproved.status, JSON.stringify(reapproved.data)).toBe(200);
      expect(reapproved.data.state.status).toBe("FIRM_ORDER_RECEIVED");
      expect((await call("POST", `/api/terms-drafts/${amendedId}/bind`, underwriter,
        { termsHash: amendedHash })).data.state).toMatchObject({ status: "BOUND", boundBy: underwriter });
      const resetPending = await call("POST", `/api/terms-drafts/${amendedId}/reset-demo`, underwriter, {});
      expect(resetPending.data.state.status).toBe("DRAFT");
      await reconfirmAfterReset(amended.pricing);
      const pendingResetDraft = (await repository.readState(bindStateId(amended.draft.requestId), amended.draft.partitionKey)).document.currentDraft;
      const pendingResetStandard = await call("POST", `/api/terms-drafts/${pendingResetDraft.id}/replace-house-standard`,
        underwriter, { clauseId: "CL-EXC-021" });
      const pendingResetContext = await call("GET", `/api/terms-drafts/${pendingResetStandard.data.id}/bind`);
      const toVoid = await call("POST", `/api/terms-drafts/${pendingResetStandard.data.id}/quote-approval`, underwriter,
        { termsHash: pendingResetContext.data.termsHash });
      expect(toVoid.data.state.status).toBe("PENDING_FOUR_EYES");
      expect((await call("POST", `/api/terms-drafts/${pendingResetStandard.data.id}/reset-demo`, underwriter, {})).data.state.status).toBe("DRAFT");
      expect((await call("GET", `/api/technical-pricing/${amended.pricing.requestId}`)).data.underwriterDecision).toBeNull();
      expect(await repository.readApproval(toVoid.data.approval.id, amended.draft.partitionKey))
        .toMatchObject({ status: "VOID", voidReason: "DEMO_RESET" });
      const acceptedPricing = await reconfirmAfterReset(amended.pricing, true);
      const acceptedRequestId = acceptedPricing.termsDraftingRequestRef.split("/").at(-1).replace(/\.json$/, "");
      const acceptedTerms = await call("GET", `/api/terms-drafts/${acceptedRequestId}`);
      expect(acceptedTerms.status, JSON.stringify(acceptedTerms.data)).toBe(200);
      expect(acceptedTerms.data.layers[0]).toMatchObject({
        underwriterAction: "ACCEPT_BROKER_TERMS", agreedRateOnLine: amended.pricing.layers[0].proposedRateOnLine,
        reason: "Accept broker's rate - relationship / market conditions.",
      });
      const acceptedStandard = await call("POST", `/api/terms-drafts/${acceptedTerms.data.id}/replace-house-standard`,
        underwriter, { clauseId: "CL-EXC-021" });
      expect(acceptedStandard.status, JSON.stringify(acceptedStandard.data)).toBe(200);
      const acceptedContext = await call("GET", `/api/terms-drafts/${acceptedStandard.data.id}/bind`);
      expect(acceptedContext.data.breaches.map(item => item.type)).toEqual(["LINE_EXPOSURE", "PRICING_ADEQUACY"]);
      const acceptedRequest = await call("POST", `/api/terms-drafts/${acceptedStandard.data.id}/quote-approval`,
        underwriter, { termsHash: acceptedContext.data.termsHash });
      expect(acceptedRequest.status, JSON.stringify(acceptedRequest.data)).toBe(200);
      expect(acceptedRequest.data.approval.assignedApprover.upn).toBe(authorityMatrix.approvers[0].upn);
      expect(acceptedRequest.data.approval.snapshot.draft.layers[0].underwriterAction).toBe("ACCEPT_BROKER_TERMS");
      const acceptedApproval = await call("POST", `/api/bind-approvals/${acceptedRequest.data.approval.id}`, senior,
        { partitionKey: amended.draft.partitionKey, action: "APPROVE", comment: "Independent review of the accepted broker rate." });
      expect(acceptedApproval.status, JSON.stringify(acceptedApproval.data)).toBe(200);
      const acceptedQuote = await call("POST", `/api/terms-drafts/${acceptedStandard.data.id}/quote-preview`,
        underwriter, { termsHash: acceptedContext.data.termsHash });
      const acceptedRelease = await call("POST", `/api/terms-drafts/${acceptedStandard.data.id}/quote-release`, underwriter, {
        to: "broker@example.test", cc: "", termsHash: acceptedContext.data.termsHash,
        subject: acceptedQuote.data.subject, body: acceptedQuote.data.body,
      });
      expect(acceptedRelease.status, JSON.stringify(acceptedRelease.data)).toBe(201);
      expect(acceptedRelease.data.state.status).toBe("QUOTE_RELEASED");
      const legacy = await fixture("legacy", .35, true);
      delete legacy.pricing.programmeParticipation;
      for (const event of legacy.pricing.auditEvents) delete event.details.programmeParticipation;
      await save(legacy.pricing);
      const lockedChange = await call("PUT", `/api/technical-pricing/${legacy.pricing.resultId}/participation`,
        underwriter, { ourLinePct: .4, placementRole: "Lead" });
      expect(lockedChange.status).toBe(409);
      const confirmed = await call("PUT", `/api/technical-pricing/${legacy.pricing.resultId}/participation`,
        underwriter, { ourLinePct: .35, placementRole: "Lead" });
      expect(confirmed.status, JSON.stringify(confirmed.data)).toBe(200);
      expect(confirmed.data.programmeParticipation.decidedBy).toEqual(underwriter);
      expect((await call("GET", `/api/terms-drafts/${legacy.draft.id}/bind`)).data.participationRequired).toBe(false);
      const prompt = await fixture("unapproved-prompt");
      prompt.draft.provenance.llm.promptVersion = "unapproved-prompt";
      await save(prompt.draft);
      const promptStandard = await call("POST", `/api/terms-drafts/${prompt.draft.id}/replace-house-standard`, underwriter, { clauseId: "CL-EXC-021" });
      const promptContext = await call("GET", `/api/terms-drafts/${prompt.draft.id}/bind`);
      const blockedPrompt = await call("POST", `/api/terms-drafts/${promptStandard.data.id}/bind`, underwriter, { termsHash: promptContext.data.termsHash });
      expect(blockedPrompt.status, JSON.stringify(blockedPrompt.data)).toBe(409);
      expect(blockedPrompt.data.error).toContain("GOV-002");
      const held = await fixture("governance-hold", .05, true);
      const heldStandard = await call("POST", `/api/terms-drafts/${held.draft.id}/replace-house-standard`, underwriter, { clauseId: "CL-EXC-021" });
      const heldContext = await call("GET", `/api/terms-drafts/${held.draft.id}/bind`);
      held.pricing.engineVersion = held.pricing.provenance.engineVersion = "unapproved-pricing-engine";
      await save(held.pricing);
      expect((await call("GET", `/api/technical-pricing/${held.pricing.resultId}`)).status).toBe(200);
      const heldBind = await call("POST", `/api/terms-drafts/${heldStandard.data.id}/bind`, underwriter, { termsHash: heldContext.data.termsHash });
      expect(heldBind.status, JSON.stringify(heldBind.data)).toBe(409);
      expect(heldBind.data.error).toContain("GREEN");
      const incomplete = await fixture("missing-quote");
      incomplete.pricing.underwriterDecision.layers = incomplete.pricing.underwriterDecision.layers
        .filter(item => item.layer !== incomplete.pricing.layers[0].layer);
      incomplete.pricing.underwriterDecision.status = "IN_PROGRESS";
      await save(incomplete.pricing);
      authorityCheck.mockClear();
      const blockedContext = await call("GET", `/api/terms-drafts/${incomplete.draft.id}/bind`);
      const pricingError = `A confirmed quoted rate, limit and technical rate are required for ${incomplete.pricing.layers[0].layer}.`;
      expect(blockedContext.status, JSON.stringify(blockedContext.data)).toBe(200);
      expect(blockedContext.data).toMatchObject({
        metrics: null, termsHash: null, readinessError: pricingError, breaches: [], canRequest: true,
        referrals: expect.arrayContaining([expect.objectContaining({ clauseId: "CL-EXC-021" })]),
      });
      expect(authorityCheck).not.toHaveBeenCalled();
      expect((await call("POST", `/api/terms-drafts/${incomplete.draft.id}/replace-house-standard`,
        entraSupervisor, { clauseId: "CL-EXC-021" })).status).toBe(403);
      const incompleteStandard = await call("POST", `/api/terms-drafts/${incomplete.draft.id}/replace-house-standard`,
        entraUnderwriter, { clauseId: "CL-EXC-021" });
      expect(incompleteStandard.status, JSON.stringify(incompleteStandard.data)).toBe(200);
      expect(incompleteStandard.data.referralResolutions[0]).toMatchObject({
        fromClauseId: "CL-EXC-021", toClauseId: "CL-EXC-020", resolvedBy: underwriter,
        status: "RESOLVED_BY_STANDARD_CLAUSE",
      });
      const stillBlocked = await call("GET", `/api/terms-drafts/${incompleteStandard.data.id}/bind`);
      expect(stillBlocked.data).toMatchObject({ referrals: [], readinessError: pricingError, metrics: null, termsHash: null });
      const blockedBind = await call("POST", `/api/terms-drafts/${incompleteStandard.data.id}/bind`,
        entraUnderwriter, { termsHash: "sha256:client-cannot-bypass-pricing" });
      expect(blockedBind.status).toBe(409);
      expect(blockedBind.data.error).toBe(pricingError);
      const incompleteState = (await repository.readState(bindStateId(incomplete.draft.requestId), incomplete.draft.partitionKey)).document;
      expect(incompleteState.status).toBe("DRAFT");
      expect(incompleteState.auditEvents.map(item => item.type)).toEqual(["ClauseReplacedWithStandard", "ReferralResolved"]);
      const mismatched = await fixture("mismatched-pricing");
      mismatched.draft.ourProposedWrittenLinePct = .2;
      await save(mismatched.draft);
      const mismatchedContext = await call("GET", `/api/terms-drafts/${mismatched.draft.id}/bind`);
      expect(mismatchedContext.status, JSON.stringify(mismatchedContext.data)).toBe(200);
      expect(mismatchedContext.data).toMatchObject({
        metrics: null, termsHash: null,
        readinessError: "Save the programme line with the pricing decisions and regenerate matching terms before binding.",
        referrals: expect.arrayContaining([expect.objectContaining({ clauseId: "CL-EXC-021" })]),
      });
      const currency = await fixture("currency");
      const nonEurTerms = await read("exposure-reconstruction-data-seed", "21_current_2027_treaty_terms_from_slip.json");
      nonEurTerms.id = "terms-bind-http-chf";
      nonEurTerms.currency = "CHF";
      await save(nonEurTerms);
      currency.draft.provenance.inputRefs.treatyTerms.id = nonEurTerms.id;
      await save(currency.draft);
      const currencyContext = await call("GET", `/api/terms-drafts/${currency.draft.id}/bind`);
      expect(currencyContext.status).toBe(200);
      expect(currencyContext.data.readinessError).toContain("no currency conversion");
      expect(currencyContext.data.metrics).toBeNull();
      expect(currencyContext.data.termsHash).toBeNull();
      expect((await call("POST", `/api/terms-drafts/${currency.draft.id}/bind`, underwriter, {})).status).toBe(409);
      const trailUrl = `/api/treaties/${draft.treatyId}/decision-trail`;
      expect((await call("GET", trailUrl, underwriter, undefined, false)).status).toBe(401);
      const trail = await call("GET", trailUrl);
      expect(trail.status, JSON.stringify(trail.data)).toBe(200);
      expect(trail.data.verification).toMatchObject({ verified: true });
      expect(trail.data.events).toEqual(expect.arrayContaining([
        expect.objectContaining({ action: "DemoReset", actor: expect.objectContaining({ userId: underwriter.userId, upn: underwriter.upn }) }),
        expect.objectContaining({ action: "FourEyesApproved", actor: expect.objectContaining({ userId: senior.userId, roles: ["SeniorUnderwriter"] }) }),
        expect.objectContaining({ action: "PricingDecisionRecorded", actor: expect.objectContaining({ userId: underwriter.userId }) }),
      ]));
      expect(new Set(trail.data.events.map(item => item.runId)).has("SUB-bind-pending")).toBe(true);
      expect(new Set(trail.data.events.map(item => item.runId)).has("SUB-bind-amended")).toBe(true);
      const capturedDecision = trail.data.events.find(item => item.action === "PricingDecisionRecorded" &&
        item.actor.userId === underwriter.userId);
      expect(capturedDecision.valueIds.length).toBeGreaterThan(0);
      const capturedValue = await call("GET", `/api/treaties/${draft.treatyId}/provenance/${capturedDecision.valueIds[0]}`);
      expect(capturedValue.status, JSON.stringify(capturedValue.data)).toBe(200);
      for (const action of ["FourEyesRequested", "FourEyesApproved", "FourEyesRejected", "QuoteReleased"]) {
        const recorded = trail.data.events.find(item => item.action === action);
        expect(recorded.valueIds.length, action).toBeGreaterThan(0);
        const linked = await call("GET", `/api/treaties/${draft.treatyId}/provenance/${recorded.valueIds[0]}`);
        expect(linked.status, `${action}: ${JSON.stringify(linked.data)}`).toBe(200);
        expect(linked.data.valueId).toBe(recorded.valueIds[0]);
      }
      const exported = await call("GET", `${trailUrl}/export?format=json&runId=not-a-run`);
      expect(exported.data.events).toEqual(trail.data.events);
      expect((await call("DELETE", trailUrl)).status).toBe(405);
    } finally { authorityCheck.mockRestore(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); await rm(directory, { recursive: true, force: true }); }
  }, 180_000);
});
