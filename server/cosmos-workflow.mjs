import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { getReferenceRepository, SCENARIO_SOURCES } from "./treaty-reference-data.mjs";
import { validateContract } from "./contract-validator.mjs";
import { buildTechnicalPricingRequest } from "./reconstruction-workflow.mjs";
import { buildTermsDraftingRequest } from "./pricing-workflow.mjs";

const SYSTEM_FIELDS = new Set(["_rid", "_self", "_etag", "_attachments", "_ts"]);
const clean = (document) => Object.fromEntries(
  Object.entries(document).filter(([key]) => !SYSTEM_FIELDS.has(key)),
);
const normalizeUmr = (value) => String(value ?? "").replace(/\s/g, "").toUpperCase();
let runtimePromise;

export class WorkflowReferenceError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 409;
  }
}

function exactlyOne(matches, description) {
  if (matches.length !== 1) {
    throw new WorkflowReferenceError(`Expected one ${description}; found ${matches.length}.`);
  }
  return matches[0];
}

export class CosmosWorkflow {
  constructor(references) {
    this.references = references;
    this.container = references.container;
  }

  async programme({ umr, inceptionDate, treatyId }) {
    if (!treatyId && !normalizeUmr(umr)) {
      throw new WorkflowReferenceError("A confirmed UMR is required to select the programme's Cosmos history.");
    }
    const matches = [];
    for (const scenarioId of Object.keys(SCENARIO_SOURCES)) {
      const envelopes = await this.references.findBySourceType(scenarioId, "TreatyLineage");
      for (const { document: lineage } of envelopes) {
        for (const treaty of lineage.treaties ?? []) {
          if (treatyId ? treaty.treatyId !== treatyId : normalizeUmr(treaty.umr) !== normalizeUmr(umr)) continue;
          if (inceptionDate && treaty.inception !== inceptionDate) {
            throw new WorkflowReferenceError("The confirmed inception date does not match the Cosmos treaty lineage.");
          }
          matches.push({
            scenarioId, treatyLineageId: lineage.treatyLineageId,
            treatyId: treaty.treatyId, lineage, treaty,
          });
        }
      }
    }
    return exactlyOne(matches, "matching Cosmos programme (UMR and underwriting year)");
  }

  async source(context, id, docType) {
    const envelope = await this.references.readById(context.scenarioId, id);
    if (!envelope || (docType && envelope.document?.docType !== docType)) {
      throw new WorkflowReferenceError(`Missing ${docType ?? "reference"} ${id} in ${context.scenarioId}.`);
    }
    return structuredClone(envelope.document);
  }

  async template(context, docType) {
    const matches = (await this.references.findBySourceType(context.scenarioId, docType))
      .map((item) => item.document)
      .filter((document) => document.treatyId === context.treatyId);
    return exactlyOne(matches, `${docType} reference configuration for ${context.treatyId}`);
  }

  async document(context, id, docType, optional = false) {
    const matches = [];
    for (const partitionKey of new Set([context.treatyLineageId, context.treatyId])) {
      try {
        const { resource } = await this.container.item(id, partitionKey).read();
        if (resource && resource.docType === docType && resource.treatyId === context.treatyId) {
          matches.push(clean(resource));
        }
      } catch (error) {
        if (error.code !== 404 && error.statusCode !== 404) throw error;
      }
    }
    if (matches.length) return exactlyOne(matches, `${docType} runtime document ${id}`);
    if (optional) return null;
    throw new WorkflowReferenceError(`Missing live ${docType} ${id}; current submission inputs cannot be replaced by reference seeds.`);
  }

  async save(document, contractName) {
    validateContract(contractName, document);
    if (!document.id || !document.partitionKey) {
      throw new WorkflowReferenceError("Cosmos workflow documents require id and partitionKey.");
    }
    try {
      await this.container.items.create(document);
    } catch (error) {
      if (error.code !== 409 && error.statusCode !== 409) throw error;
      const { resource } = await this.container.item(document.id, document.partitionKey).read();
      if (!resource || !isDeepStrictEqual(clean(resource), document)) {
        throw new WorkflowReferenceError(`Refusing to overwrite immutable workflow document ${document.id}.`);
      }
    }
    return document;
  }

  async reconstructionReviewSources(result) {
    const context = await this.programme({ treatyId: result.treatyId });
    const template = await this.template(context, "TechnicalPricingRequest");
    const [assumptions, currentTerms, priorTerms] = await Promise.all([
      this.source(context, template.pricingAssumptionsRef, "PricingAssumptions"),
      this.document(context, result.inputRefs.current_terms, "TreatyTerms"),
      this.source(context, result.inputRefs.prior_terms, "BoundTreatyTerms"),
    ]);
    return { assumptions, currentTerms, priorTerms };
  }

  async pricingRequest(result) {
    const context = await this.programme({ treatyId: result.treatyId });
    const template = await this.template(context, "TechnicalPricingRequest");
    const [catModel, currentLoss, priorLoss, config, exposure] = await Promise.all([
      this.document(context, result.inputRefs.current_model, "CatModelResults"),
      this.document(context, result.inputRefs.current_loss, "LossHistory"),
      this.source(context, result.inputRefs.prior_loss, "LossHistory"),
      this.source(context, "config-exposure-reconstruction", "AgentConfig"),
      this.document(context, result.inputRefs.current_exposure, "CanonicalExposureDataset"),
    ]);
    const vendorB = exactlyOne(catModel.runs.filter((run) => run.vendor === "Vendor B"), "Vendor B model run");
    const request = buildTechnicalPricingRequest(result);
    request.partitionKey = context.treatyLineageId;
    request.pricingAssumptionsRef = template.pricingAssumptionsRef;
    request.escalationResolutions = request.escalationResolutions.map((resolution) => ({
      ...resolution, rule: resolution.rule === "R5" ? "model_version_change" : resolution.rule,
      underwriterAction: { ACCEPTED: "ACCEPT", OVERRIDDEN: "OVERRIDE" }[resolution.underwriterAction] ?? resolution.underwriterAction,
    }));
    const factor = config.indexing?.lossIndexFactor2026to2027;
    if (result.actions.some((action) => action.actionType === "IMPUTED") &&
        (typeof factor !== "number" || factor <= 0)) {
      throw new WorkflowReferenceError("An approved loss-index factor is required for history backfills.");
    }
    const currentYears = new Set(currentLoss.events.map((event) => event.accidentYear));
    const backfills = [];
    if (result.actions.some((action) => action.actionType === "IMPUTED")) {
      for (const event of priorLoss.events.filter((event) => !currentYears.has(event.accidentYear))) {
        backfills.push({
          accidentYear: event.accidentYear,
          restatedIndexed: Math.round(event.grossIncurredIndexed * factor),
          imputed: true, source: priorLoss.id,
        });
      }
    }
    request.adjustmentsFromExposureReconstruction = {
      vendorBFloodReplacement: {
        apply: !vendorB.perilsModelled.some((peril) =>
          ["flood", "river and flash flood"].includes(peril.trim().toLowerCase())),
        reason: "Derived from the submitted model's peril coverage and approved pricing assumptions.",
      },
      vendorBTivGrossUp: {
        apply: vendorB.tivModelled < result.summary.currentTiv,
        modelledTiv: vendorB.tivModelled, scheduleTiv: result.summary.currentTiv,
      },
      lossHistoryBackfills: backfills,
      openIssues: [
        ...((exposure.keyAccounts ?? []).some((account) => account.ungeocodedLocations > 0) ? ["missing_location_data"] : []),
        ...((exposure.keyAccounts ?? []).some((account) =>
          account.topSites.some((site) => /survey outstanding|awaiting (?:risk )?survey/i.test(site.note ?? ""))) ? ["risk_survey_outstanding"] : []),
        ...(exposure.dataQuality.issues.some((issue) => issue.category === "unknown_hail_class") ? ["greenhouse_hail_class_missing"] : []),
      ],
    };
    validateContract("technical-pricing-request", request);
    return request;
  }

  async termsRequest(result, submissionId) {
    const context = await this.programme({ treatyId: result.treatyId });
    const configuration = await this.template(context, "TermsDraftingRequest");
    const terms = await this.document(context, result.inputRefs.terms.id, "TreatyTerms");
    const pricingRequest = await this.document(context, result.requestId, "TechnicalPricingRequest");
    const library = await this.source(context, configuration.clauseLibraryRef, "ClauseLibrary");
    const slipClauseParameters = structuredClone(terms.slipClauseParameters ?? {});
    for (const clause of library.clauses.filter((item) => terms.clauseRefs?.includes(item.clauseId))) {
      if (!clause.parameters) continue;
      const parameters = slipClauseParameters[clause.clauseId] ??= {};
      for (const [name, definition] of Object.entries(clause.parameters)) {
        if (parameters[name] !== undefined) continue;
        const peril = name.endsWith("_hours") ? name.slice(0, -"_hours".length) : null;
        const value = peril ? terms.hoursClauses[peril] : definition.standard;
        if (value === undefined) {
          throw new WorkflowReferenceError(`Missing approved parameter ${clause.clauseId}.${name}.`);
        }
        parameters[name] = value;
      }
    }
    // Only version references come from the reference request; live slip content is never copied from a demo.
    const request = buildTermsDraftingRequest(result, undefined, {
      submissionId,
      treatyLineageId: context.treatyLineageId,
      clauseLibraryRef: configuration.clauseLibraryRef,
      draftingRulesRef: configuration.draftingRulesRef,
      slipClauseReferences: terms.clauseRefs ?? [],
      slipClauseParameters,
      openIssues: pricingRequest.adjustmentsFromExposureReconstruction.openIssues,
    });
    request.partitionKey = context.treatyLineageId;
    validateContract("terms-drafting-request", request);
    return request;
  }

  async clauseLibrary(treatyId, referenceId) {
    return normalizeClauseLibrary(await this.source(await this.programme({ treatyId }), referenceId, "ClauseLibrary"));
  }

  async governanceConfiguration() {
    const configs = await Promise.all(Object.keys(SCENARIO_SOURCES).map(async (scenarioId) => {
      const types = ["GovernancePolicies", "ApprovedRegister", "AgentConfig"];
      const documents = await Promise.all(types.map(async (type) =>
        (await this.references.findByOriginalPartition(scenarioId, "config", type))
          .map((item) => item.document)));
      return {
        policies: exactlyOne(documents[0], `${scenarioId} governance policies`),
        register: exactlyOne(documents[1], `${scenarioId} approved register`),
        config: exactlyOne(documents[2].filter((item) => item.agentName === "model-governance"), `${scenarioId} governance config`),
      };
    }));
    for (const item of configs.slice(1)) {
      if (!isDeepStrictEqual(item.policies, configs[0].policies) ||
          !isDeepStrictEqual(item.config, configs[0].config)) {
        throw new WorkflowReferenceError("Programme governance policies differ; a shared live policy must be explicitly configured.");
      }
    }
    const registers = configs.map((item) => item.register)
      .sort((a, b) => a.version.localeCompare(b.version, "en", { numeric: true }));
    const register = registers.at(-1);
    for (const old of registers.slice(0, -1)) {
      for (const [key, values] of Object.entries(old).filter(([, value]) => Array.isArray(value))) {
        if (!values.every((value) => register[key]?.some((candidate) => isDeepStrictEqual(candidate, value)))) {
          throw new WorkflowReferenceError(`Latest approved register does not preserve ${key}; explicit governance migration is required.`);
        }
      }
    }
    return { ...configs[0], register };
  }
}

export function getCosmosWorkflow() {
  runtimePromise ??= getReferenceRepository().then((references) => new CosmosWorkflow(references));
  return runtimePromise;
}

export function stageEnvelope(request, { nextAgent, blobUrl, blobSha256 }) {
  const stage = nextAgent === "technical-pricing" ? "technical-pricing" : "terms-drafting";
  if (!["technical-pricing", "terms-drafting"].includes(nextAgent)) {
    throw new WorkflowReferenceError("Unsupported live workflow stage.");
  }
  const digest = createHash("sha256").update(request.requestId).digest("hex").slice(0, 24);
  const envelope = {
    schemaName: "agent-message-envelope", schemaVersion: "1.0.0",
    messageId: `${stage}-${digest}`, messageType: `${stage.replaceAll("-", ".")}.requested`,
    correlationId: request.correlationId, causationId: request.requestId,
    idempotencyKey: `${stage}:${digest}`, sentAt: request.createdAt,
    sender: { agentName: "treaty-orchestrator", agentVersion: "1.0.0" },
    payload: {
      submissionId: request.submissionId, treatyId: request.treatyId,
      nextAgent, request: {
        artifactId: request.requestId, schemaName: `${stage}-request`, schemaVersion: "1.0.0",
        uri: blobUrl, sha256: blobSha256,
      },
    },
  };
  validateContract("agent-message-envelope", envelope);
  return envelope;
}
import { normalizeClauseLibrary } from "./clause-library.mjs";
