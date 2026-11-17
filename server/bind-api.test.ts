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
    const authorityCheck = vi.spyOn(bindAuthority, "delegatedAuthority");
    const read = async (directory: string, name: string) => JSON.parse(await readFile(join(directory, name), "utf8"));
    const save = async document => writeFile(join(directory, `${document.id}.json`), JSON.stringify(document));
    async function call(method: string, url: string, user = underwriter, body?: unknown, authenticated = true) {
      const request = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
        method, url, headers: {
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
          agreedToTechnicalRatio: quote.adequacy };
      });
      draft.premium.depositPremiumTotal = draft.layers.reduce((sum, item) => sum + item.depositPremium, 0);
      await save(pricingRequest);
      await save(pricing);
      await save(request);
      await persistTermsDraft(draft, null);
      return { draft, pricing, request };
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
      const { draft } = await fixture("pending");
      const principal = await call("GET", "/api/auth/principal");
      expect(principal.data).toMatchObject(underwriter);
      expect((await call("GET", "/api/auth/principal", supervisor)).data).toMatchObject(senior);
      expect((await call("GET", "/api/auth/principal", entraSupervisor)).data).toMatchObject(senior);
      expect((await call("POST", `/api/terms-drafts/${draft.id}/bind`, underwriter, {}, false)).status).toBe(401);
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
      const pending = await call("POST", `/api/terms-drafts/${replacement.data.id}/bind`, underwriter, { termsHash: clean.data.termsHash });
      expect((await call("GET", "/api/bind-approvals", supervisor)).status).toBe(200);
      expect((await call("GET", "/api/bind-approvals", entraSupervisor)).status).toBe(200);
      expect(pending.status, JSON.stringify(pending.data)).toBe(200);
      expect(pending.data.state.status).toBe("PENDING_FOUR_EYES");
      expect(pending.data.approval.assignedApprover.upn).toBe(authorityMatrix.approvers[0].upn);
      const approval = pending.data.approval;
      const decision = { partitionKey: approval.partitionKey, action: "APPROVE", comment: "Independent review complete." };
      expect((await call("GET", "/api/bind-approvals", underwriter)).status).toBe(403);
      expect((await call("GET", "/api/bind-approvals", senior)).data.approvals.map(item => item.id)).toContain(approval.id);
      expect((await call("POST", `/api/bind-approvals/${approval.id}`, underwriter, decision)).status).toBe(403);
      expect((await call("POST", `/api/bind-approvals/${approval.id}`, entraUnderwriter, decision)).status).toBe(403);
      expect((await call("POST", `/api/bind-approvals/${approval.id}`, { ...underwriter, roles: ["SeniorUnderwriter"] }, decision)).status).toBe(403);
      expect((await call("POST", `/api/bind-approvals/${approval.id}`, senior, { ...decision, comment: " " })).status).toBe(400);
      const repeated = await call("POST", `/api/terms-drafts/${replacement.data.id}/bind`, underwriter, { termsHash: clean.data.termsHash });
      expect(repeated.data.approval.id).toBe(approval.id);
      const approved = await call("POST", `/api/bind-approvals/${approval.id}`, entraSupervisor, decision);
      expect(approved.status, JSON.stringify(approved.data)).toBe(200);
      expect(approved.data.state.status).toBe("BOUND");
      expect((await call("POST", `/api/bind-approvals/${approval.id}`, senior, decision)).status).toBe(200);
      const repository = new BindRepository({ directory });
      const bound = (await repository.readState(bindStateId(draft.requestId), draft.partitionKey)).document;
      expect(bound.auditEvents.filter(item => item.type === "TreatyBound")).toHaveLength(1);
      for (const type of ["FourEyesApproved", "TreatyBound"]) {
        expect(bound.auditEvents.find(item => item.type === type).payload).toMatchObject({ requestedBy: underwriter, approver: senior });
      }
      expect(bound.auditEvents.map(item => item.type)).toEqual(expect.arrayContaining(["ClauseReplacedWithStandard", "ReferralResolved"]));
      const preview = await call("GET", `/api/terms-drafts/${draft.id}/preview`);
      expect(preview.data).toMatchObject({ approved: true, fourEyesApproved: true, binding: { status: "BOUND" } });
      expect(preview.data.reviews.filter(item => item.open)).toEqual([]);
      const edit = { clauses: replacement.data.clauses, subjectivities: replacement.data.subjectivities,
        contractFields: { programmeName: "Changed after request" }, reason: "Refresh terms." };
      expect((await call("PUT", `/api/terms-drafts/${replacement.data.id}/content`, underwriter, edit)).status).toBe(403);
      expect((await call("POST", `/api/terms-drafts/${replacement.data.id}/reset-demo`, senior, {})).status).toBe(403);
      expect((await call("POST", `/api/terms-drafts/${replacement.data.id}/reset-demo`, underwriter, {})).data.state.status).toBe("UNDERWRITING");
      const resetContext = await call("GET", `/api/terms-drafts/${draft.id}/bind`);
      const again = await call("POST", `/api/terms-drafts/${draft.id}/bind`, underwriter, { termsHash: resetContext.data.termsHash });
      const current = (await repository.readState(bindStateId(draft.requestId), draft.partitionKey)).document.currentDraft;
      expect((await call("PUT", `/api/terms-drafts/${current.id}/content`, senior, edit)).status).toBe(403);
      const changed = await call("PUT", `/api/terms-drafts/${current.id}/content`, underwriter, { ...edit, clauses: current.clauses, subjectivities: current.subjectivities });
      expect(changed.status, JSON.stringify(changed.data)).toBe(200);
      const stale = await call("POST", `/api/bind-approvals/${again.data.approval.id}`, senior, decision);
      expect(stale.status, JSON.stringify(stale.data)).toBe(409);
      expect((await repository.readApproval(again.data.approval.id, draft.partitionKey)).status).toBe("VOID");
      const updatedContext = await call("GET", `/api/terms-drafts/${draft.id}/bind`);
      const finalRequest = await call("POST", `/api/terms-drafts/${changed.data.id}/bind`, underwriter, { termsHash: updatedContext.data.termsHash });
      const rejected = await call("POST", `/api/bind-approvals/${finalRequest.data.approval.id}`, senior, { ...decision, action: "REJECT", comment: "Revise the price." });
      expect(rejected.status, JSON.stringify(rejected.data)).toBe(200);
      expect(rejected.data.state).toMatchObject({ status: "UNDERWRITING", decision: { comment: "Revise the price.", decidedBy: senior } });
      const historical = await call("GET", `/api/bind-approvals/${approval.id}?partitionKey=${encodeURIComponent(approval.partitionKey)}`, senior);
      expect(historical.data.preview.binding.decision.comment).toBe(decision.comment);
      expect(historical.data.preview.binding.status).toBe("UNDERWRITING");
      const within = await fixture("within", 0.05, true);
      const standard = await call("POST", `/api/terms-drafts/${within.draft.id}/replace-house-standard`, underwriter, { clauseId: "CL-EXC-021" });
      const withinContext = await call("GET", `/api/terms-drafts/${within.draft.id}/bind`);
      expect(withinContext.data.breaches).toEqual([]);
      const direct = await call("POST", `/api/terms-drafts/${standard.data.id}/bind`, underwriter, { termsHash: withinContext.data.termsHash });
      expect(direct.status, JSON.stringify(direct.data)).toBe(200);
      expect(direct.data.state.status).toBe("BOUND");
      expect(direct.data.approval).toBeNull();
      expect(() => validateContract("treaty-bind-state", bound)).not.toThrow();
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
      expect(incompleteState.status).toBe("UNDERWRITING");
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
    } finally { authorityCheck.mockRestore(); vi.unstubAllEnvs(); await rm(directory, { recursive: true, force: true }); }
  }, 15_000);
});
