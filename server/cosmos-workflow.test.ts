import { beforeAll, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { CosmosWorkflow, stageEnvelope } from "./cosmos-workflow.mjs";
import { collectReferenceData } from "./treaty-reference-data.mjs";
import { buildExposureReconstructionRequest } from "./intake-workflow.mjs";
import { validateContract } from "./contract-validator.mjs";

type Document = Record<string, unknown>;
let envelopes: Array<{ id: string; partitionKey: string; document: Document }>;
beforeAll(async () => { envelopes = (await collectReferenceData()).envelopes; });
const missing = () => Object.assign(new Error("Missing"), { code: 404 });

function fixture() {
  const runtime = new Map<string, Document>();
  const container = {
    item(id: string, partition: string) {
      return { async read() {
        const resource = runtime.get(`${partition}/${id}`);
        if (!resource) throw missing();
        return { resource: structuredClone(resource) };
      } };
    },
    items: { async create(document: Document) {
      const key = `${document.partitionKey}/${document.id}`;
      if (runtime.has(key)) throw Object.assign(new Error("Conflict"), { code: 409 });
      runtime.set(key, structuredClone(document));
    } },
  };
  const references = {
    container,
    async findBySourceType(scenario: string, type: string) {
      return envelopes.filter((item) => item.partitionKey === scenario && item.document.docType === type);
    },
    async findByOriginalPartition(scenario: string, partition: string, type: string) {
      return envelopes.filter((item) => item.partitionKey === scenario &&
        item.document.partitionKey === partition && item.document.docType === type);
    },
    async readById(scenario: string, id: string) {
      return envelopes.find((item) => item.partitionKey === scenario && item.id === id) ?? null;
    },
  };
  return { workflow: new CosmosWorkflow(references), runtime };
}

describe("Cosmos live workflow", () => {
  it.each([
    ["property-rmv", "TR-2027-RMV-001"],
    ["agri-agravis", "TR-2027-RMV-AGR-001"],
    ["agri-nordmarsch", "TR-2027-WSV-AGR-001"],
  ])("exposes house-standard metadata without rewriting the pinned %s library", async (scenarioId, treatyId) => {
    const { workflow, runtime } = fixture();
    const reference = envelopes.find(item => item.partitionKey === scenarioId && item.document.docType === "ClauseLibrary")!;
    const before = structuredClone(reference);
    const loaded = await workflow.clauseLibrary(treatyId, reference.id);
    expect(loaded.version).toBe("2026.4");
    expect(loaded.clauses.find(item => item.clauseId === "CL-EXC-021")).toMatchObject({
      isHouseStandard: false, houseStandardEquivalent: "CL-EXC-020",
    });
    expect(await workflow.clauseLibrary(treatyId, reference.id)).toEqual(loaded);
    expect(reference).toEqual(before);
    expect(runtime.size).toBe(0);
  });

  it("selects different programmes by exact confirmed UMR, not the cedent name", async () => {
    const { workflow } = fixture();
    expect(await workflow.programme({ umr: "B9999MRB2701234", inceptionDate: "2027-01-01" }))
      .toMatchObject({ scenarioId: "property-rmv", treatyId: "TR-2027-RMV-001" });
    expect(await workflow.programme({ umr: "B9999MRB2701301", inceptionDate: "2027-01-01" }))
      .toMatchObject({ scenarioId: "agri-agravis", treatyId: "TR-2027-RMV-AGR-001" });
    expect(await workflow.programme({ umr: "B9999MRB2701401", inceptionDate: "2027-01-01" }))
      .toMatchObject({ scenarioId: "agri-nordmarsch", treatyId: "TR-2027-WSV-AGR-001", treatyLineageId: "WSV-AGRI-CAT-XOL" });
    await expect(workflow.programme({ umr: "UNKNOWN" })).rejects.toThrow("found 0");
    await expect(workflow.programme({ umr: "B9999MRB2701301", inceptionDate: "2026-01-01" }))
      .rejects.toThrow("inception date");
    await expect(workflow.programme({})).rejects.toThrow("confirmed UMR");
  });

  it("loads shared governance references from Cosmos without replaying demo events", async () => {
    const { workflow } = fixture();
    const configuration = await workflow.governanceConfiguration();
    expect(configuration.register.version).toBe("2026.11b");
    expect(configuration.policies.docType).toBe("GovernancePolicies");
    expect(configuration.config.agentName).toBe("model-governance");
  });

  it("never substitutes a current seed when the uploaded runtime artifact is absent", async () => {
    const { workflow } = fixture();
    const context = await workflow.programme({ umr: "B9999MRB2701234" });
    await expect(workflow.document(context, "terms-TR-2027-RMV-001-intake-v1", "TreatyTerms"))
      .rejects.toThrow("cannot be replaced by reference seeds");
    await expect(workflow.source(context, "expected-pricing-TR-2027-RMV-001"))
      .rejects.toThrow("Missing");
  });

  it("saves schema-validated immutable domain documents and permits exact retries", async () => {
    const { workflow, runtime } = fixture();
    const context = await workflow.programme({ umr: "B9999MRB2701234" });
    const request = structuredClone(await workflow.template(context, "TechnicalPricingRequest"));
    await workflow.save(request, "technical-pricing-request");
    await workflow.save(request, "technical-pricing-request");
    expect(runtime.size).toBe(1);
    await expect(workflow.save({ ...request, correlationId: "changed" }, "technical-pricing-request"))
      .rejects.toThrow("overwrite");
    await expect(workflow.save({ id: "invalid" }, "technical-pricing-request")).rejects.toThrow("contract validation");
  });

  it("binds programme context into the canonical handoff hash", () => {
    const artifact = {
      artifactId: "artifact", schemaName: "canonical-exposure", schemaVersion: "1.0.0",
      uri: "https://storage.example/artifact.json", sha256: "a".repeat(64),
    };
    const request = buildExposureReconstructionRequest({
      submissionId: "SUB-LIVE", requestId: "REQ-LIVE",
      intakeResult: { intakeResultId: "INTAKE-LIVE", version: 1, overallConfidence: 1,
        normalizedArtifacts: Object.fromEntries(["treatyTerms", "exposure", "lossHistory", "catModelResults"].map((key) => [key, artifact])) },
      draft: {}, createdAt: "2026-11-09T15:00:00Z",
      referenceContext: { scenarioId: "agri-agravis", treatyLineageId: "RMV-AGRI-CAT-XOL", treatyId: "TR-2027-RMV-AGR-001" },
    });
    expect(request.treatyId).toBe("TR-2027-RMV-AGR-001");
    expect(request.referenceContext.scenarioId).toBe("agri-agravis");
    expect(validateContract("exposure-reconstruction-request", request)).toBe(request);
  });

  it.each(["technical-pricing", "terms-drafting"])("publishes deterministic %s work, not demo oracles", (nextAgent) => {
    const request = {
      requestId: "LIVE-REQ", submissionId: "SUB-LIVE", treatyId: "TR-2027-RMV-AGR-001",
      correlationId: "CORR-LIVE", createdAt: "2026-11-09T15:00:00Z",
    };
    const options = { nextAgent, blobUrl: "https://storage.example/live-request.json",
      blobSha256: createHash("sha256").update(JSON.stringify(request)).digest("hex") };
    const first = stageEnvelope(request, options);
    expect(first).toEqual(stageEnvelope(request, options));
    expect(first.payload.nextAgent).toBe(nextAgent);
    expect(first.payload.request.schemaName).toBe(`${nextAgent}-request`);
  });

  it("derives backfills from actual history instead of the old hardcoded year and amount", async () => {
    const { workflow, runtime } = fixture();
    const context = await workflow.programme({ umr: "B9999MRB2701234" });
    const example = JSON.parse(await readFile(join("contracts", "examples", "v1.1.0", "exposure-reconstruction-result.json"), "utf8"));
    const currentModel = structuredClone(await workflow.source(context, "catmodel-TR-2027-RMV-001-intake-v1", "CatModelResults"));
    currentModel.runs.find((run: { vendor: string }) => run.vendor === "Vendor B")
      .perilsModelled.push(" River and flash flood ");
    const currentLoss = structuredClone(await workflow.source(context, "losshistory-TR-2027-RMV-001-intake-v1", "LossHistory"));
    const exposure = structuredClone(await workflow.source(context, "exposure-TR-2027-RMV-001-intake-v1", "CanonicalExposureDataset"));
    exposure.keyAccounts = [{
      ungeocodedLocations: 38, topSites: [{ note: "Acquired business; survey outstanding" }],
    }];
    exposure.dataQuality.issues.push({ category: "unknown_hail_class" });
    currentLoss.events = currentLoss.events.filter((event: { accidentYear: number }) => event.accidentYear !== 2020);
    runtime.set(`${context.treatyLineageId}/${currentModel.id}`, currentModel);
    runtime.set(`${context.treatyLineageId}/${currentLoss.id}`, currentLoss);
    runtime.set(`${context.treatyLineageId}/${exposure.id}`, exposure);
    const result = {
      ...example, treatyId: context.treatyId, submissionId: "SUB-LIVE",
      summary: { ...example.summary, openEscalationCount: 0, currentTiv: 434000000000 },
      findings: [
        { ...example.findings[0], status: "ACCEPTED" },
        { ...example.findings[0], findingId: "MODEL-VERSION", rule: "R5", status: "ACCEPTED" },
      ],
      actions: [{ actionType: "IMPUTED", sourceRef: "losshistory-TR-2026-RMV-001-at-renewal" }],
      inputRefs: {
        ...example.inputRefs, lineage: context.lineage.id,
        current_model: currentModel.id, current_loss: currentLoss.id,
        current_exposure: exposure.id,
        prior_loss: "losshistory-TR-2026-RMV-001-at-renewal",
        current_terms: "terms-SUB-LIVE", prior_terms: "terms-TR-2026-RMV-001",
        prior_model: "catmodel-TR-2026-RMV-001-pricing",
      },
    };
    const request = await workflow.pricingRequest(result);
    expect(request.adjustmentsFromExposureReconstruction.openIssues).toEqual([
      "missing_location_data", "risk_survey_outstanding", "greenhouse_hail_class_missing",
    ]);
    expect(request.adjustmentsFromExposureReconstruction.vendorBFloodReplacement.apply).toBe(false);
    expect(request.partitionKey).toBe(context.treatyLineageId);
    expect(request.adjustmentsFromExposureReconstruction.vendorBTivGrossUp.modelledTiv).toBe(431800000000);
    const config = await workflow.source(context, "config-exposure-reconstruction", "AgentConfig");
    const prior = await workflow.source(context, "losshistory-TR-2026-RMV-001-at-renewal", "LossHistory");
    expect(request.adjustmentsFromExposureReconstruction.lossHistoryBackfills).toContainEqual({
      accidentYear: 2020, imputed: true, source: prior.id,
      restatedIndexed: Math.round(prior.events.find((event: { accidentYear: number }) => event.accidentYear === 2020).grossIncurredIndexed * config.indexing.lossIndexFactor2026to2027),
    });
    expect(request.escalationResolutions.filter((item: { rule: string }) => item.rule === "model_version_change"))
      .toSatisfy((items: unknown[]) => items.length > 0);
  });

  it("carries actual live clauses, approved parameters and unresolved source conditions into terms", async () => {
    const { workflow, runtime } = fixture();
    const context = await workflow.programme({ umr: "B9999MRB2701401" });
    const configuration = await workflow.template(context, "TermsDraftingRequest");
    const terms = structuredClone(await workflow.source(context, configuration.treatyTermsRef, "TreatyTerms"));
    terms.id = "live-terms";
    terms.schemaVersion = "1.8.0";
    terms.clauseRefs = configuration.slipClauseReferences;
    runtime.set(`${context.treatyLineageId}/${terms.id}`, terms);
    runtime.set(`${context.treatyLineageId}/pricing-live`, {
      id: "pricing-live", docType: "TechnicalPricingRequest",
      treatyId: context.treatyId,
      adjustmentsFromExposureReconstruction: {
        openIssues: ["missing_location_data", "risk_survey_outstanding", "greenhouse_hail_class_missing"],
      },
    });
    const result = JSON.parse(await readFile(join("sample-documents", "nordmarsch-inputs", "nordmarsch-seed-data", "95_expected_pricing_result.json"), "utf8"));
    Object.assign(result, {
      requestId: "pricing-live", resultId: "pricing-result-live", resultVersion: 1,
      underwritingYear: 2027, correlationId: "corr-nma-live",
      provenance: { agentVersion: "1.0.0" },
      inputRefs: { terms: { id: terms.id } },
      underwriterDecision: {
        status: "COMPLETE",
        layers: configuration.layerDecisions.map((item: Document) => ({
          ...item, action: item.underwriterAction,
        })),
      },
    });
    const request = await workflow.termsRequest(result, "SUB-NMA-LIVE");
    expect(request.slipClauseReferences).toContain("CL-EXC-021");
    expect(request.slipClauseParameters).toEqual(configuration.slipClauseParameters);
    expect(request.openIssues).toEqual([
      "missing_location_data", "risk_survey_outstanding", "greenhouse_hail_class_missing",
    ]);
  });
});
