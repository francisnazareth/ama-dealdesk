import { createHash, randomUUID } from "node:crypto";
import { handleDriveApi, publishDriveMail } from "./drive-events.mjs";
import { createEmailIntake, EmailIntakeError, roleForFile, authorizeIntake } from "./email-intake.mjs";
import { createIntakePoll } from "./intake-poll.mjs";
import { createBrokerQueryApi, createOutlookBrokerDraft, graphDraftAvailability, principal, BrokerQueryError } from "./broker-query.mjs";
import { getSearchService, validateSearchInput, SearchError } from "./search-service.mjs";
import { createSearchWorkflow } from "./search-workflow.mjs";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { DefaultAzureCredential, ManagedIdentityCredential } from "@azure/identity";
import { ServiceBusClient } from "@azure/service-bus";
import { BlobServiceClient } from "@azure/storage-blob";
import Busboy from "busboy";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import yauzl from "yauzl";
import {
  buildExposureReconstructionRequest,
  expectedIdempotencyKey,
  intakeStateFromSubmission,
  orchestrationStartedEvent,
  assertCanStartUnderwriting,
  StartUnderwritingConflict,
  REQUIRED_NORMALIZED_ARTIFACTS,
} from "./intake-workflow.mjs";
import { createIntakeResult } from "./intake-status.mjs";
import {
  blockingIssueCategories,
  contractVersions,
  validateContract,
} from "./contract-validator.mjs";
import {
  normalizeReconstructionResult,
  reviewReconstructionFindings,
  confirmExposureBasis,
  buildTechnicalPricingRequest,
} from "./reconstruction-workflow.mjs";
import {
  buildTermsDraftingRequest,
  materializeTechnicalPricingResult,
  recordLayerDecision,
  recordProgrammeParticipation,
  resetPricingDecisions,
  termsDraftingAuditEvent,
} from "./pricing-workflow.mjs";
import {
  editTermsDraft,
  materializeTermsDraft,
  resolveTermsEscalation,
  replaceWithHouseStandard,
  resetTermsForDemo,
} from "./terms-workflow.mjs";
import {
  GovernanceWorker,
  InProcessEventBus,
  calculatePortfolioMetrics,
  createAuditEvent,
  hashCanonicalJson,
  loadAuditEvents,
  loadGovernanceSeeds,
  scheduleDailyPortfolioMonitoring,
} from "./governance-workflow.mjs";
import { getCosmosWorkflow, stageEnvelope, WorkflowReferenceError } from "./cosmos-workflow.mjs";
import {
  BiAdjustmentError,
  biAdjustmentRequestId,
  biAdjustmentReview,
  saveBiAdjustmentRequest,
} from "./pricing-bi-adjustment.mjs";
import {
  IntakeProvenanceError,
  linkIntakeProvenance,
  reconcileIntakeProvenance,
} from "./intake-provenance.mjs";
import { homeExceptions, homeSubmission } from "./home-dashboard.mjs";
import underwriters from "../src/underwriters.json" with { type: "json" };
import organization from "../appsettings/organization.json" with { type: "json" };
import { buildContractPreview } from "./contract-preview.mjs";
import { normalizeClauseLibrary } from "./clause-library.mjs";
import { loadContractLetterhead, saveContractLetterhead } from "./contract-letterhead.mjs";
import { DecisionAttributionError, reconcileDecisionAttribution } from "./decision-attribution.mjs";
import { PricingProvenanceError, reconcilePricingProvenance } from "./pricing-provenance.mjs";
import { loadInputVisualisationReferences, readExtractedSlip, InputVisualisationError } from "./input-visualisation-source.mjs";
import {
  authorityMatrix, authenticatedBindUser, BindError, canResetDemo, configuredApprover,
  delegatedAuthority, normalizeUpn, requireBindRole,
} from "./bind-authority.mjs";
import {
  authorityBreaches, bindSnapshot, bindStateId, decideBind, initialBindState,
  legalReferrals, participationMetrics, requestBind, termsSnapshotHash, firmOrderSnapshot,
  quoteAction, recordFirmOrder, writeLine,
  hasFourEyesApproval,
} from "./bind-workflow.mjs";
import { BindRepository } from "./bind-repository.mjs";
import { quoteDates, quoteMessage } from "./quote-template.mjs";
import { getNow } from "./clock.mjs";
import { ReviewStore, ReviewError } from "./review-store.mjs";
import { captureReviewArtifact, createReviewApi, linkSubmissionReview, registerReviewRun, reviewCaptureId } from "./review-service.mjs";
import { captureArtifactValues, capturedActor, normalizeTrailEvent } from "./value-provenance.mjs";
import { createBrokerContextApi } from "./broker-context-api.mjs";
import { BrokerContextCache } from "./broker-context-cache.mjs";
import { createMarketNewsApi } from "./market-news-api.mjs";
import { MarketNewsCache } from "./market-news-cache.mjs";

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 200 * 1024 * 1024;
const MAX_ARCHIVE_FILES = 10;
const MAX_COMPRESSION_RATIO = 100;
const MAX_JSON_BYTES = 1024 * 1024;
const SUPPORTED_EXTENSIONS = new Set([".pdf", ".docx", ".xlsx", ".xls", ".csv", ".zip"]);
const DOCUMENT_TYPE_MAP = {
  broker_slip: "broker_slip",
  slip: "broker_slip",
  submission_form: "broker_slip",
  exposure_schedule: "exposure_schedule",
  loss_triangles: "loss_triangles",
  loss_run: "loss_triangles",
  cat_model_outputs: "cat_model_outputs",
  supporting: "supporting",
  risk_survey: "supporting",
  risk_survey_report: "supporting",
  site_geocodes: "supporting",
  hail_resistance: "supporting",
  loss_confirmation: "supporting",
  financial_statement: "supporting",
  wording: "supporting",
  correspondence: "supporting",
  other: "unassigned",
};
const MANUAL_DOCUMENT_TYPES = new Set([
  "broker_slip",
  "exposure_schedule",
  "loss_triangles",
  "cat_model_outputs",
  "supporting",
]);

let backend;
const submissionSubscribers = new Map();
let governanceRuntimePromise;
const trustedAuditIdentities = new WeakMap();

async function reviewStore() {
  return new ReviewStore({
    container: process.env.DATA_PROVIDER === "cosmos" ? (await getCosmosWorkflow()).container : null,
    blobs: process.env.DATA_PROVIDER === "cosmos" || !process.env.STORAGE_BLOB_ENDPOINT ? null : getBackend().results,
    directory: process.env.DATA_RUNS_DIR ?? join("data", "runs"),
  });
}

const reviewDocumentTypes = {
  terms: "TreatyTerms", treatyTerms: "TreatyTerms", current_terms: "TreatyTerms",
  priorTerms: "BoundTreatyTerms", prior_terms: "BoundTreatyTerms",
  catModel: "CatModelResults", priorCatModel: "CatModelResults", current_model: "CatModelResults", prior_model: "CatModelResults",
  lossHistory: "LossHistory", current_loss: "LossHistory", prior_loss: "LossHistory",
  current_exposure: "CanonicalExposureDataset", prior_exposure: "CanonicalExposureDataset",
  clauseLibrary: "ClauseLibrary", draftingRules: "DraftingRules", assumptions: "PricingAssumptions",
};

async function readReviewDocument(id, docType, treatyId, programme) {
  if (!id || !docType) return null;
  if (process.env.DATA_PROVIDER !== "cosmos") {
    return await findLocalDocument(id, docType) ?? await findLocalSeedDocument(id, docType);
  }
  const workflow = await getCosmosWorkflow();
  const context = programme ?? await workflow.programme({ treatyId });
  const runtime = await workflow.document(context, id, docType, true);
  if (runtime) return runtime;
  const reference = await workflow.references.readById(context.scenarioId, id);
  return reference?.document?.docType === docType ? reference.document : null;
}

async function stageReviewContext(artifact) {
  const programme = process.env.DATA_PROVIDER === "cosmos"
    ? await (await getCosmosWorkflow()).programme({ treatyId: artifact.treatyId }) : null;
  const results = process.env.STORAGE_BLOB_ENDPOINT ? getBackend().results : null;
  const requestType = artifact.docType === "TechnicalPricingResult" ? "TechnicalPricingRequest"
    : artifact.docType === "TermsDraft" ? "TermsDraftingRequest" : "ExposureReconstructionRequest";
  const sourceRequest = results
    ? requestType === "TechnicalPricingRequest" ? await findTechnicalPricingRequest(results, artifact.requestId)
      : requestType === "TermsDraftingRequest" ? await findTermsDraftingRequest(results, artifact.requestId)
        : await readReviewDocument(artifact.requestId, requestType, artifact.treatyId, programme)
    : await findLocalDocument(artifact.requestId, requestType);
  const submissionId = artifact.submissionId ?? sourceRequest?.submissionId ?? null;
  const runId = submissionId ?? artifact.requestId;
  const sources = {};
  const references = { ...artifact.inputRefs, ...artifact.provenance?.inputRefs,
    ...(artifact.provenance?.clauseLibraryId ? { clauseLibrary: artifact.provenance.clauseLibraryId } : {}),
    ...(artifact.provenance?.draftingRulesId ? { draftingRules: artifact.provenance.draftingRulesId } : {}) };
  for (const [name, reference] of Object.entries(references)) {
    const source = await readReviewDocument(typeof reference === "string" ? reference : reference?.id,
      reviewDocumentTypes[name], artifact.treatyId, programme);
    if (source) sources[name] = source;
  }
  if (results && submissionId) {
    const readSource = (id, type) => readReviewDocument(id, type, artifact.treatyId, programme);
    let upstream = sourceRequest;
    if (artifact.docType === "TermsDraft" && upstream?.technicalPricingResultId) {
      const pricing = await readSource(upstream.technicalPricingResultId, "TechnicalPricingResult");
      upstream = pricing ? await readSource(pricing.requestId, "TechnicalPricingRequest") : null;
    }
    if (upstream?.exposureReconstructionResultId) {
      const reconstruction = await readSource(upstream.exposureReconstructionResultId, "ExposureReconstructionResult");
      upstream = reconstruction ? await readSource(reconstruction.requestId, "ExposureReconstructionRequest") : null;
    }
    const snapshot = upstream?.intakeResultId
      ? await (await reviewStore()).read(submissionId, `intake-snapshot-${upstream.intakeResultId}`) : null;
    const kinds = { TreatyTerms: ["treatyTerms", "treatyTermsRef"],
      CanonicalExposureDataset: ["exposure", "exposureRef"], CatModelResults: ["catModelResults", "catModelResultsRef"],
      LossHistory: ["lossHistory", "lossHistoryRef"] };
    for (const [name, source] of Object.entries(sources)) {
      const kind = kinds[source.docType];
      if (!kind || source.id !== upstream?.[kind[1]] || !snapshot?.body.normalizedArtifacts?.[kind[0]]) continue;
      const original = await normalizedReviewSource(results, submissionId, snapshot.body.normalizedArtifacts[kind[0]]);
      const file = original.sourceRefs?.[0] ?? original.sourceFiles?.[0];
      sources[name] = { ...source, ...(file ? { sourceRef: file } : {}),
        ...(source.records ? { records: source.records.map(row => {
          const evidence = original.records?.find(candidate => candidate.recordId === row.recordId)?.sourceRef;
          const sourceFile = original.sourceFiles?.find(candidate => candidate.fileId === evidence?.fileId);
          return evidence ? { ...row, sourceRef: { ...sourceFile, ...evidence } } : row;
        }) } : {}),
        ...(source.layers ? { layers: source.layers.map(layer => {
          const evidence = original.layers?.find(candidate => candidate.name === layer.name)?.sourceRefs;
          return evidence ? { ...layer, sourceRefs: evidence } : layer;
        }) } : {}),
      };
    }
  }
  const files = submissionId && results ? await listSubmissionFiles(getBackend().submissions, submissionId) : [];
  return { artifact, treatyId: artifact.treatyId, submissionId, runId, sources, files };
}

async function captureStageReview(artifact, { legacy = false, identity = null, eventIds = [] } = {}) {
  const store = await reviewStore();
  const saved = await store.read(artifact.treatyId, reviewCaptureId(artifact));
  if (saved?.body.runId) {
    await linkSubmissionReview(store, artifact.treatyId, saved.body.submissionId);
    return { artifact, treatyId: artifact.treatyId, runId: saved.body.runId,
      submissionId: saved.body.submissionId, values: [] };
  }
  const context = { ...await stageReviewContext(artifact), identity, eventIds };
  await linkSubmissionReview(store, context.treatyId, context.submissionId);
  const values = await captureReviewArtifact(store, context, { legacy });
  return { ...context, values };
}

async function normalizedReviewSource(results, submissionId, reference) {
  if (!reference?.uri) return null;
  const prefix = `${results.url}/`;
  if (!reference.uri.startsWith(prefix)) throw new ReviewError(409, "The captured source is outside the configured results container.");
  const name = decodeURIComponent(reference.uri.slice(prefix.length));
  if (!name.startsWith(`submission-intake/${submissionId}/`) || name.includes("..")) {
    throw new ReviewError(409, "The captured source does not belong to this submission.");
  }
  const bytes = await results.getBlobClient(name).downloadToBuffer();
  if (createHash("sha256").update(bytes).digest("hex") !== reference.sha256?.replace(/^sha256:/, "")) {
    throw new ReviewError(409, "The captured source failed content hash verification.");
  }
  return JSON.parse(bytes.toString("utf8"));
}

async function captureIntakeReview(draft, intake, files, treatyId = draft.submissionId) {
  const store = await reviewStore();
  const snapshotId = `intake-snapshot-${intake.intakeResultId}`;
  const captured = await store.read(draft.submissionId, snapshotId);
  if (captured) {
    await captureReviewArtifact(store, { artifact: captured.body.artifact, treatyId, runId: draft.submissionId,
      submissionId: draft.submissionId, files, sources: captured.body.sources });
    return;
  }
  const results = getBackend().results;
  const sources = {};
  for (const name of ["treatyTerms", "exposure"]) {
    const source = await normalizedReviewSource(results, draft.submissionId, draft.normalizedArtifacts?.[name]);
    if (source) sources[name] = source;
  }
  const snapshot = { ...intake, treatyDetails: draft.treatyDetails ?? {}, fieldExtractions: draft.fieldExtractions ?? {},
    fieldChanges: draft.fieldChanges ?? {}, processing: draft.intakeProvenance,
    layers: sources.treatyTerms?.layers ?? [], ...(sources.exposure?.totals?.tivTotal !== undefined
      ? { tiv: sources.exposure.totals.tivTotal } : {}) };
  const evidenceSources = Object.fromEntries(Object.entries(sources).map(([name, document]) => [name, {
    id: draft.normalizedArtifacts[name].artifactId,
    ...(document.sourceRef ? { sourceRef: document.sourceRef } : {}),
    ...(document.sourceRefs ? { sourceRefs: document.sourceRefs } : {}),
    ...(document.sourceFiles ? { sourceFiles: document.sourceFiles } : {}),
  }]));
  await store.create(draft.submissionId, snapshotId, "ReviewIntakeSnapshot", {
    artifact: snapshot, sources: evidenceSources, normalizedArtifacts: draft.normalizedArtifacts,
  });
  await captureReviewArtifact(store, { artifact: snapshot, treatyId, runId: draft.submissionId,
    submissionId: draft.submissionId, files, sources: evidenceSources });
}

async function collectReviewArtifacts(treatyId) {
  const artifacts = new Map();
  const accept = document => {
    if (document?.treatyId === treatyId && ["ExposureReconstructionResult", "TechnicalPricingResult", "TermsDraft"].includes(document.docType)) {
      artifacts.set(document.resultId ?? document.id, document);
    }
  };
  if (process.env.STORAGE_BLOB_ENDPOINT) {
    const results = getBackend().results;
    for (const prefix of [`exposure-reconstruction/${treatyId}/results/`, `technical-pricing/${treatyId}/results/`, `terms-drafting/${treatyId}/drafts/`]) {
      for await (const blob of results.listBlobsFlat({ prefix })) {
        if (blob.name.endsWith(".json")) accept(await downloadJson(results, blob.name));
      }
    }
  } else {
    const directory = resolve(process.env.DATA_RUNS_DIR ?? join("data", "runs"));
    let names = [];
    try { names = await readdir(directory); } catch (error) { if (error.code !== "ENOENT") throw error; }
    for (const name of names.filter(name => name.endsWith(".json"))) accept(JSON.parse(await readFile(join(directory, name), "utf8")));
  }
  return [...artifacts.values()];
}

async function loadReviewContext(referenceId) {
  const results = process.env.STORAGE_BLOB_ENDPOINT ? getBackend().results : null;
  const [reconstruction, pricing, terms] = await Promise.all(results
    ? [findReconstructionResult(results, referenceId), findTechnicalPricingResult(results, referenceId), loadTermsDraft(referenceId, results)]
    : [findLocalReconstructionResult(referenceId), findLocalDocument(referenceId, "TechnicalPricingResult"), loadTermsDraft(referenceId, null)]);
  const current = [reconstruction, pricing, terms].filter(Boolean);
  let treatyId = current[0]?.treatyId ?? (await (await reviewStore()).read(referenceId, "treaty-link"))?.body.treatyId ?? referenceId;
  const draft = results && referenceId.startsWith("SUB-")
    ? await tryDownloadJson(getBackend().submissions, draftBlobName(referenceId)) : null;
  if (!current.length && draft?.treatyDetailsConfirmed && process.env.DATA_PROVIDER === "cosmos") {
    treatyId = (await (await getCosmosWorkflow()).programme(draft.treatyDetails)).treatyId;
  }
  const submissions = new Set(draft ? [draft.submissionId] : []);
  const store = await reviewStore();
  const existing = await store.trail(treatyId);
  if (!existing.verification.verified) return { treatyId };
  const capturedIds = new Set(existing.events.map(event => event.eventId));
  const artifacts = new Map([...await collectReviewArtifacts(treatyId), ...current].map(document => [document.resultId ?? document.id, document]));
  for (const artifact of artifacts.values()) {
    const context = await captureStageReview(artifact, { legacy: true });
    if (context.submissionId) submissions.add(context.submissionId);
    if (artifact.docType === "TermsDraft") {
      const state = await (await bindRepository(results)).readState(bindStateId(artifact.requestId), artifact.partitionKey);
      for (const event of state?.document.auditEvents ?? []) {
        await appendGovernanceReview(event, { runId: context.runId, legacy: true, capturedIds });
      }
    }
  }
  for (const submissionId of submissions) {
    if (results) {
      const submission = submissionId === draft?.submissionId ? draft
        : await tryDownloadJson(getBackend().submissions, draftBlobName(submissionId));
      const intake = await readLatestIntakeResult(results, submissionId);
      if (submission && intake) await captureIntakeReview(submission, intake,
        await listSubmissionFiles(getBackend().submissions, submissionId), treatyId);
      for await (const blob of results.listBlobsFlat({ prefix: `${submissionId}/audit/` })) {
        if (!blob.name.endsWith(".json")) continue;
        const event = await downloadJson(results, blob.name);
        const id = `legacy-submission:${event.eventId}`;
        if (capturedIds.has(id) || capturedIds.has(`governance:${event.eventId}`) ||
            capturedIds.has(`submission:${submissionId}:governance:${event.eventId}`)) continue;
        const record = normalizeTrailEvent(event, { runId: submissionId, legacy: true });
        record.eventId = id;
        await store.append(treatyId, record);
        capturedIds.add(id);
      }
    }
    await linkSubmissionReview(store, treatyId, submissionId);
  }
  const { worker } = await getGovernanceRuntime();
  const engine = await worker.load(treatyId);
  for (const event of engine.events) await appendGovernanceReview(event, { legacy: true, capturedIds });
  if (!artifacts.size && !draft && !(await store.trail(treatyId)).events.length) throw new ReviewError(404, "The treaty review record was not found.");
  return { treatyId };
}

function authorizeReview(request) {
  const identity = authenticatedBindUser(request);
  if (!identity.roles.some(role => ["Underwriter", "SeniorUnderwriter", "Underwriter.Read", "ModelRiskOfficer", "Legal", "GroupLegal"].includes(role))) {
    throw new ReviewError(403, "An underwriting, Legal or Model Risk role is required to review treaty evidence.");
  }
  return identity;
}

const handleReviewApi = createReviewApi({ getStore: reviewStore, loadContext: loadReviewContext, authorize: authorizeReview });

async function appendGovernanceReview(event, { runId, legacy = false, capturedIds } = {}) {
  if (legacy && capturedIds?.has(`governance:${event.eventId}`)) return;
  const { worker } = await getGovernanceRuntime();
  const findings = worker.state(event.treatyId).findings.filter(finding => finding.eventId === event.eventId);
  const governance = findings.map(finding => ({ rule: finding.policyId, result: finding.severity, message: finding.message }));
  const identity = trustedAuditIdentities.get(event.actor) ?? event.payload?.authenticatedActor ?? event.payload?.actor;
  const record = normalizeTrailEvent(event, { identity, legacy, governance, valueIds: event.payload?.valueIds ?? [],
    runId: runId ?? event.payload?.runId ?? event.payload?.submissionId ?? event.treatyId });
  record.eventId = `governance:${event.eventId}`;
  const store = await reviewStore();
  if (legacy && !capturedIds && (await store.trail(event.treatyId)).events.some(saved => saved.eventId === record.eventId)) return;
  await registerReviewRun(store, event.treatyId, record.runId, record.runId.startsWith("SUB-") ? record.runId : null);
  const saved = await store.append(event.treatyId, record);
  capturedIds?.add(record.eventId);
  return saved;
}

const GOVERNANCE_USER_IDS = {
  ...Object.fromEntries(authorityMatrix.profiles.map(item => [item.profileId, item.governanceUserId])),
  "usr-manager": "uw.markus.brunner",
  "usr-model-risk": "mrm.lukas.huber",
};

async function getGovernanceRuntime() {
  if (!governanceRuntimePromise) {
    governanceRuntimePromise = (async () => {
      const seedDirectory = resolve(
        process.env.MODEL_GOVERNANCE_SEED_DIR ?? "model-governance-seed",
      );
      const runsDirectory = resolve(
        process.env.DATA_RUNS_DIR ?? join("data", "runs"),
      );
      const { register, policies, config } = process.env.DATA_PROVIDER === "cosmos"
        ? await (await getCosmosWorkflow()).governanceConfiguration()
        : await loadGovernanceSeeds(seedDirectory);
      const bus = new InProcessEventBus({ runsDirectory });
      const worker = new GovernanceWorker({
        bus,
        register,
        policies,
        runsDirectory,
      });
      scheduleDailyPortfolioMonitoring({
        worker,
        config,
        runsDirectory,
      });
      if (process.env.DATA_PROVIDER !== "cosmos") try {
        const fixture = await loadAuditEvents(
          join(seedDirectory, "87_event_stream.jsonl"),
        );
        for (const event of fixture) await worker.process(event);
        for (const treatyId of worker.engines.keys()) {
          bus.sequences.set(
            treatyId,
            worker.state(treatyId).checkpoint.lastSeq,
          );
        }
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
      return { bus, worker, register, policies, config };
    })();
  }
  return governanceRuntimePromise;
}

function governanceActor(actor) {
  const result = {
    type: "user",
    userId: GOVERNANCE_USER_IDS[actor.userId] ?? actor.userId,
  };
  const identity = trustedAuditIdentities.get(actor) ?? (actor.upn && actor.roles ? actor : null);
  if (identity) trustedAuditIdentities.set(result, identity);
  return result;
}

async function publishGovernanceEvent(event) {
  const { bus } = await getGovernanceRuntime();
  const published = await bus.publish(event);
  await appendGovernanceReview(published);
  return published;
}

async function reconcileSavedPricingProvenance(treatyId) {
  const { worker } = await getGovernanceRuntime();
  await worker.load(treatyId);
  if (worker.state(treatyId).status === "RED") {
    await reconcilePricingProvenance({
      worker, publish: publishGovernanceEvent,
      readResult: reference => {
        const version = /-v([1-9]\d*)$/.exec(reference)?.[1];
        return process.env.STORAGE_BLOB_ENDPOINT
          ? version
            ? tryDownloadJson(getBackend().results, `technical-pricing/${treatyId}/results/${version}-${reference}.json`)
            : findTechnicalPricingResult(getBackend().results, reference)
          : findLocalDocument(reference, "TechnicalPricingResult");
      },
    }, treatyId);
  }
}

async function assertGovernanceCanProceed(treatyId, request) {
  const { worker } = await getGovernanceRuntime();
  await worker.load(treatyId);
  await reconcileSavedPricingProvenance(treatyId);
  if (process.env.DATA_PROVIDER === "cosmos" && process.env.STORAGE_BLOB_ENDPOINT) {
    await reconcileIntakeProvenance({
      worker,
      publish: publishGovernanceEvent,
      readIntake: (submissionId, version) =>
        tryDownloadJson(getBackend().results, intakeResultBlobName(submissionId, version)),
    }, treatyId);
  }
  if (request && worker.state(treatyId).status === "RED" &&
      process.env.DATA_PROVIDER === "cosmos" && process.env.STORAGE_BLOB_ENDPOINT) {
    await reconcileDecisionAttribution({
      worker, publish: publishGovernanceEvent,
      actor: governanceActor(parseActor(request)), identity: principal(request),
      readResult: reference => {
        const version = /-review-v([1-9]\d*)$/.exec(reference)?.[1];
        return version
          ? tryDownloadJson(getBackend().results, `exposure-reconstruction/${treatyId}/results/${version}-${reference}.json`)
          : findReconstructionResult(getBackend().results, reference);
      },
    }, treatyId);
  }
  const state = worker.state(treatyId);
  if (state.status === "RED") {
    const error = new ApiError(
      409,
      `Treaty is on governance HOLD: ${[...new Set(state.openFindings
        .map((finding) => finding.message))]
        .join("; ")}`,
    );
    error.governance = state;
    throw error;
  }
  return state;
}

async function ensureGovernedResult({
  treatyId,
  correlationId,
  eventId,
  type,
  actor,
  agent,
  payload,
  versions,
  catModels,
  llm,
  document,
  reference,
}) {
  const review = document?.docType && ["ExposureReconstructionResult", "TechnicalPricingResult", "TermsDraft"].includes(document.docType)
    ? await captureStageReview(document) : null;
  const { worker } = await getGovernanceRuntime();
  await worker.load(treatyId);
  const documentHash = hashCanonicalJson(document);
  if (
    worker.state(treatyId).checkpoint.processedEventIds.includes(eventId) ||
    worker.engines.get(treatyId)?.outputs[reference] === documentHash
  ) {
    return;
  }
  await publishGovernanceEvent(
    createAuditEvent({
      eventId,
      treatyId,
      correlationId,
      type,
      actor,
      agent,
      payload: review ? { ...payload, runId: review.runId } : payload,
      versions,
      catModels,
      llm,
      outputs: [{ ref: reference, hash: documentHash }],
    }),
  );
}

export function validateSerializedSession(serialized) {
  try {
    const session = JSON.parse(serialized);
    if (
      typeof session.userId !== "string" ||
      typeof session.email !== "string" ||
      (!session.email.toLowerCase().endsWith(`@${organization.emailDomain.toLowerCase()}`) &&
        !underwriters.some(user => user.id === session.userId &&
          user.email.toLowerCase() === session.email.toLowerCase()))
    ) {
      return null;
    }
    return { userId: session.userId, email: session.email.toLowerCase() };
  } catch {
    return null;
  }
}

export function subscribeToSubmissionEvents(submissionId, socket) {
  validateId(submissionId, "Submission ID");
  const subscribers = submissionSubscribers.get(submissionId) ?? new Set();
  subscribers.add(socket);
  submissionSubscribers.set(submissionId, subscribers);
  return () => {
    subscribers.delete(socket);
    if (subscribers.size === 0) submissionSubscribers.delete(submissionId);
  };
}

export function publishSubmissionEvent(submissionId, event) {
  const message = JSON.stringify({
    id: randomUUID(),
    type: "submission.activity",
    submissionId,
    timestamp: new Date().toISOString(),
    ...event,
  });
  for (const socket of submissionSubscribers.get(submissionId) ?? []) {
    if (socket.readyState === 1) socket.send(message);
  }
}

function requiredSetting(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required application setting ${name}.`);
  return value;
}

function createCredential() {
  return process.env.WEBSITE_INSTANCE_ID
    ? new ManagedIdentityCredential()
    : new DefaultAzureCredential();
}

function getBackend() {
  if (backend) return backend;
  const credential = createCredential();
  const blobService = new BlobServiceClient(
    requiredSetting("STORAGE_BLOB_ENDPOINT"),
    credential,
  );
  const serviceBus = new ServiceBusClient(
    requiredSetting("SERVICE_BUS_NAMESPACE_FQDN"),
    credential,
  );
  backend = {
    submissions: blobService.getContainerClient(
      process.env.SUBMISSIONS_CONTAINER_NAME ?? "submissions",
    ),
    results: blobService.getContainerClient(
      process.env.INTAKE_RESULTS_CONTAINER_NAME ?? "intake-results",
    ),
    sender: serviceBus.createSender(
      process.env.SERVICE_BUS_INPUT_QUEUE_NAME ?? "submission-intake",
    ),
    orchestrationSender: serviceBus.createSender(
      process.env.SERVICE_BUS_ORCHESTRATION_QUEUE_NAME ?? "agent-results",
    ),
  };
  return backend;
}

async function publishLiveStage(stageRequest, nextAgent, blobName) {
  const { results, orchestrationSender } = getBackend();
  const workflow = await getCosmosWorkflow();
  const contractName = nextAgent === "technical-pricing"
    ? "technical-pricing-request" : "terms-drafting-request";
  await workflow.save(stageRequest, contractName);
  const event = stageEnvelope(stageRequest, {
    nextAgent,
    blobUrl: results.getBlockBlobClient(blobName).url,
    blobSha256: createHash("sha256").update(JSON.stringify(stageRequest)).digest("hex"),
  });
  await assertNoBlockedWorkflow(results, stageRequest.submissionId, event.messageId);
  await orchestrationSender.sendMessages({
    body: Buffer.from(JSON.stringify(event), "utf8"),
    contentType: "application/json",
    correlationId: event.correlationId,
    messageId: event.messageId,
    sessionId: stageRequest.submissionId,
    subject: event.messageType,
  });
  const state = await tryDownloadJson(
    results, `orchestration/${stageRequest.submissionId}/${event.messageId}.json`,
  );
  if (state?.state === "failed") {
    throw new ApiError(503, state.reason ?? "The workflow worker failed. Refresh to retry the saved request.");
  }
  return event.messageId;
}

export async function assertNoBlockedWorkflow(results, submissionId, messageId, { checkFailed = false } = {}) {
  const prefix = `orchestration/${submissionId}/`;
  const paths = messageId ? [`${prefix}${messageId}.json`] : [];
  if (!messageId) {
    for await (const blob of results.listBlobsFlat({ prefix })) {
      if (blob.name.endsWith(".json")) paths.push(blob.name);
    }
  }
  for (const path of paths) {
    const state = await tryDownloadJson(results, path);
    if (state?.state === "blocked") {
      throw new WorkflowReferenceError(state.reason ?? "The workflow is blocked pending source data review.");
    }
    if (checkFailed && state?.state === "failed") {
      throw new ApiError(503, state.reason ?? "The workflow worker failed. Refresh to retry the saved request.");
    }
  }
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(value));
}

function parseActor(request) {
  const identity = principal(request);
  if (identity?.userId && identity.email) {
    const profile = authorityMatrix.profiles.find(item => normalizeUpn(item.upn) === normalizeUpn(identity.email));
    const actor = { userId: profile?.profileId ?? identity.userId, email: identity.email };
    trustedAuditIdentities.set(actor, authenticatedBindUser(request));
    return actor;
  }
  if (request.method && !["GET", "HEAD"].includes(request.method)) {
    throw new ApiError(401, "An authenticated Entra identity is required for changes. Demo profiles cannot authorize decisions.");
  }
  const serialized = request.headers["x-atlas-demo-session"];
  if (typeof serialized !== "string") {
    throw new ApiError(401, "An authenticated Atlas session is required.");
  }
  const actor = validateSerializedSession(serialized);
  if (!actor) throw new ApiError(401, "The Atlas session is invalid.");
  return actor;
}

function termsActor(actor) {
  return {
    ...actor,
    role:
      actor.userId === "usr-manager"
        ? "SeniorUnderwriter"
        : "TreatyUnderwriter",
  };
}

function validateId(value, label) {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(value)) {
    throw new ApiError(400, `${label} is invalid.`);
  }
  return value;
}

function draftBlobName(submissionId) {
  return `${submissionId}/draft.json`;
}

function fileMetadataBlobName(submissionId, fileId) {
  return `${submissionId}/files/${fileId}.json`;
}

function intakeResultBlobName(submissionId, version) {
  return `${submissionId}/intake-results/v${String(version).padStart(6, "0")}.json`;
}

function latestIntakeResultBlobName(submissionId) {
  return `${submissionId}/intake-results/latest.json`;
}

function auditEventBlobName(submissionId, event) {
  return `${submissionId}/audit/${event.occurredAt}-${event.eventId}.json`;
}

export function safeFileName(value) {
  const normalized = value
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.-]+/, "");
  if (!normalized) throw new ApiError(400, "The file name is invalid.");
  return normalized.slice(0, 180);
}

function extensionOf(fileName) {
  const match = /\.[^.]+$/.exec(fileName);
  return match?.[0].toLowerCase() ?? "";
}

function contentTypeFor(fileName) {
  return {
    ".csv": "text/csv",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".pdf": "application/pdf",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }[extensionOf(fileName)] ?? "application/octet-stream";
}

function archiveEntryPath(value) {
  const normalized = value.replaceAll("\\", "/").normalize("NFKC");
  if (
    normalized.startsWith("/") ||
    /^[A-Za-z]:\//.test(normalized) ||
    normalized.split("/").some((part) => part === "..")
  ) {
    throw new ApiError(400, `Archive entry ${value} contains an unsafe path.`);
  }
  if (extensionOf(normalized) === ".zip") {
    throw new ApiError(400, `Nested archive ${value} is not supported.`);
  }
  return normalized;
}
export function validateArchiveEntryName(value) {
  const normalized = archiveEntryPath(value);
  const fileName = safeFileName(normalized.split("/").filter(Boolean).join("-"));
  if (!SUPPORTED_EXTENSIONS.has(extensionOf(fileName))) {
    throw new ApiError(415, `Archive entry ${value} is not a supported document type.`);
  }
  return fileName;
}

function openZip(filePath) {
  return new Promise((resolvePromise, reject) => {
    yauzl.open(
      filePath,
      { lazyEntries: true, decodeStrings: true, validateEntrySizes: true },
      (error, zipFile) => {
        if (error || !zipFile) reject(error ?? new Error("Unable to open ZIP archive."));
        else resolvePromise(zipFile);
      },
    );
  });
}

function openZipEntry(zipFile, entry) {
  return new Promise((resolvePromise, reject) => {
    zipFile.openReadStream(entry, (error, stream) => {
      if (error || !stream) reject(error ?? new Error("Unable to read ZIP entry."));
      else resolvePromise(stream);
    });
  });
}

export async function extractZipToTemp(content, { ignoreInlineImages = false } = {}) {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), "atlas-submission-"));
  const archivePath = join(temporaryDirectory, "bundle.zip");
  const expandedRoot = resolve(temporaryDirectory, "expanded");
  try {
    await mkdir(expandedRoot);
    await writeFile(archivePath, content);
    const zipFile = await openZip(archivePath);
    const extractedPaths = [];
    const extractedNames = new Set();
    let totalExpandedBytes = 0;
    await new Promise((resolvePromise, reject) => {
      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        zipFile.close();
        reject(error);
      };
      zipFile.on("error", fail);
      zipFile.on("end", () => {
        if (settled) return;
        settled = true;
        resolvePromise();
      });
      zipFile.on("entry", (entry) => {
        void (async () => {
          if (entry.fileName.endsWith("/")) {
            zipFile.readEntry();
            return;
          }
          if ((entry.generalPurposeBitFlag & 0x1) !== 0) {
            throw new ApiError(400, `Encrypted archive entry ${entry.fileName} is not supported.`);
          }
          const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000;
          if (unixMode === 0o120000) {
            throw new ApiError(400, `Symbolic link ${entry.fileName} is not supported.`);
          }
          if (ignoreInlineImages && /\.(png|jpe?g|gif|webp|svg|ico)$/i.test(entry.fileName)) {
            archiveEntryPath(entry.fileName);
            zipFile.readEntry();
            return;
          }
          if (extractedPaths.length >= MAX_ARCHIVE_FILES) {
            throw new ApiError(400, `The archive contains more than ${MAX_ARCHIVE_FILES} files.`);
          }
          if (entry.uncompressedSize === 0) {
            throw new ApiError(400, `Archive entry ${entry.fileName} is empty.`);
          }
          totalExpandedBytes += entry.uncompressedSize;
          if (totalExpandedBytes > MAX_EXPANDED_BYTES) {
            throw new ApiError(413, "The expanded archive exceeds the 200 MB limit.");
          }
          const ratio =
            entry.compressedSize === 0
              ? entry.uncompressedSize
              : entry.uncompressedSize / entry.compressedSize;
          if (ratio > MAX_COMPRESSION_RATIO) {
            throw new ApiError(400, `Archive entry ${entry.fileName} has a suspicious compression ratio.`);
          }
          const fileName = validateArchiveEntryName(entry.fileName);
          const normalizedFileName = fileName.toLowerCase();
          if (extractedNames.has(normalizedFileName)) {
            throw new ApiError(400, `Archive entry ${entry.fileName} duplicates another normalized file name.`);
          }
          extractedNames.add(normalizedFileName);
          const targetPath = resolve(expandedRoot, fileName);
          if (!targetPath.startsWith(`${expandedRoot}${sep}`)) {
            throw new ApiError(400, `Archive entry ${entry.fileName} escapes the temporary directory.`);
          }
          await mkdir(dirname(targetPath), { recursive: true });
          const stream = await openZipEntry(zipFile, entry);
          const { createWriteStream } = await import("node:fs");
          await pipeline(stream, createWriteStream(targetPath, { flags: "wx" }));
          extractedPaths.push({ fileName, path: targetPath });
          zipFile.readEntry();
        })().catch(fail);
      });
      zipFile.readEntry();
    });
    if (extractedPaths.length === 0) {
      throw new ApiError(400, "The ZIP archive does not contain any supported files.");
    }
    return Promise.all(
      extractedPaths.map(async ({ fileName, path }) => {
        const fileContent = await readFile(path);
        return {
          fileName,
          content: fileContent,
          contentType: contentTypeFor(fileName),
          sha256: createHash("sha256").update(fileContent).digest("hex"),
          size: fileContent.length,
        };
      }),
    );
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

export function createSubmissionId() {
  const date = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `SUB-${date}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

async function uploadJson(container, name, value, options = {}) {
  const body = JSON.stringify(value);
  return container.getBlockBlobClient(name).upload(body, Buffer.byteLength(body), {
    blobHTTPHeaders: { blobContentType: "application/json; charset=utf-8" },
    conditions: options.conditions,
    abortSignal: options.abortSignal,
  });
}

async function streamToText(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

async function downloadJson(container, name, options = {}) {
  const download = await container.getBlobClient(name).download(0, undefined, options);
  return JSON.parse(await streamToText(download.readableStreamBody));
}

async function updatePipelineDraft(submissionId, update) {
  const { submissions } = getBackend();
  const name = draftBlobName(submissionId);
  for (let attempt = 0; attempt < 5; attempt++) {
    const download = await submissions.getBlobClient(name).download();
    if (!download.etag) throw new ApiError(502, "Draft storage did not provide a concurrency token.");
    const draft = update(JSON.parse(await streamToText(download.readableStreamBody)));
    try {
      await uploadJson(submissions, name, draft, { conditions: { ifMatch: download.etag } });
      return;
    } catch (error) {
      if (error.statusCode !== 412 || attempt === 4) throw error;
    }
  }
}

async function readJsonBody(request, maximum = MAX_JSON_BYTES) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > maximum) throw new ApiError(413, "Request body is too large.");
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ApiError(400, "Request body must be valid JSON.");
  }
}

function parseMultipart(request) {
  return new Promise((resolve, reject) => {
    let parser;
    try {
      parser = Busboy({
        headers: request.headers,
        limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 4 },
      });
    } catch (error) {
      reject(new ApiError(400, error instanceof Error ? error.message : "Invalid multipart upload."));
      return;
    }
    let documentType;
    let uploadedFile;
    let parseError;
    parser.on("field", (name, value) => {
      if (name === "documentType") documentType = value;
    });
    parser.on("file", (_name, stream, info) => {
      const chunks = [];
      let size = 0;
      const hash = createHash("sha256");
      stream.on("data", (chunk) => {
        size += chunk.length;
        hash.update(chunk);
        chunks.push(chunk);
      });
      stream.on("limit", () => {
        parseError = new ApiError(413, `${info.filename} exceeds the 50 MB limit.`);
      });
      stream.on("end", () => {
        if (!parseError) {
          uploadedFile = {
            content: Buffer.concat(chunks),
            contentType: info.mimeType || "application/octet-stream",
            fileName: safeFileName(info.filename),
            sha256: hash.digest("hex"),
            size,
          };
        }
      });
    });
    parser.on("error", reject);
    parser.on("close", () => {
      if (parseError) reject(parseError);
      else if (!uploadedFile) reject(new ApiError(400, "A file is required."));
      else resolve({ ...uploadedFile, documentType });
    });
    request.pipe(parser);
  });
}

async function getFileMetadata(submissions, submissionId, fileId) {
  try {
    return await downloadJson(
      submissions,
      fileMetadataBlobName(submissionId, fileId),
    );
  } catch (error) {
    if (error?.statusCode === 404) throw new ApiError(404, "File was not found.");
    throw error;
  }
}

async function saveFileMetadata(submissions, metadata, options = {}) {
  metadata.updatedAt = new Date().toISOString();
  await uploadJson(
    submissions,
    fileMetadataBlobName(metadata.submissionId, metadata.fileId),
    metadata,
    options,
  );
}

async function sendIntakeRequest(metadata, batchId) {
  const { sender, submissions, results } = getBackend();
  const draft = await downloadJson(submissions, draftBlobName(metadata.submissionId));
  await uploadJson(results, `submission-intake/${metadata.submissionId}/${batchId}/context.json`, {
    ...draft.treatyDetails, sender: draft.sender, source: draft.source,
    replaceAll: Boolean(metadata.processingFiles),
    normalizedArtifacts: draft.normalizedArtifacts,
  });
  await updatePipelineDraft(metadata.submissionId, current => {
    current.briefStatus = "processing";
    current.searchStatus = "indexing";
    current.activeIntakeBatchId = batchId;
    return current;
  });
  const body = {
    message_type: "submission.intake.request",
    contract_version: "1.0",
    batch_id: batchId,
    treaty_id: metadata.submissionId,
    correlation_id: `${metadata.submissionId}:${batchId}`,
    files: (metadata.processingFiles ?? [metadata]).map((file) => ({
      blob_url: file.blobUrl,
      file_name: file.fileName,
      content_type: file.contentType,
      sha256: file.sha256,
    })),
  };
  await sender.sendMessages({
    body: Buffer.from(JSON.stringify(body), "utf8"),
    contentType: "application/json",
    correlationId: body.correlation_id,
    messageId: `${metadata.submissionId}:${batchId}:intake`,
    sessionId: metadata.submissionId,
    subject: body.message_type,
  });
}

function analysisBlobName(submissionId, batchId) {
  return `submission-intake/${submissionId}/${batchId}/analysis.json`;
}

async function readAnalysis(submissionId, batchId) {
  const { results } = getBackend();
  const blob = results.getBlobClient(analysisBlobName(submissionId, batchId));
  if (!(await blob.exists())) return null;
  return downloadJson(results, analysisBlobName(submissionId, batchId));
}

function applyNormalizedAnalysis(draft, analysis) {
  draft.normalizedArtifacts = analysis.normalized_artifacts ?? analysis.normalizedArtifacts ?? {};
  draft.normalizedArtifactSummaries = analysis.normalized_artifact_summaries ?? analysis.normalizedArtifactSummaries ?? {};
  draft.schemaValidationErrors = analysis.schema_validation_errors ?? analysis.schemaValidationErrors ?? [];
  draft.intakeProvenance = {
    agentName: analysis.agent_name,
    agentVersion: analysis.agent_version,
    modelDeployment: analysis.model_deployment,
    modelVersion: analysis.model_version ?? null,
    promptVersion: analysis.prompt_version ?? null,
  };
}

const hasNormalizedArtifacts = artifacts => REQUIRED_NORMALIZED_ARTIFACTS.every(name => artifacts?.[name]);

async function restoreNormalizedArtifacts(draft, files) {
  const batchId = draft.activeIntakeBatchId;
  if (!batchId || !files.length || files.some(file =>
    file.analysisBatchId !== batchId || !["ready", "needs_review"].includes(file.state))) return false;
  const analysis = await readAnalysis(draft.submissionId, batchId);
  if (!analysis || !hasNormalizedArtifacts(analysis.normalized_artifacts ?? analysis.normalizedArtifacts)) return false;
  applyNormalizedAnalysis(draft, analysis);
  return true;
}

async function readDocumentExtractions(submissionId, batchId) {
  const { results } = getBackend();
  const extractions = new Map();
  let count = 0;
  for await (const blob of results.listBlobsFlat({
    prefix: `submission-intake/${submissionId}/${batchId}/extractions/`,
  })) {
    const extraction = await downloadJson(results, blob.name);
    if (typeof extraction?.file_name !== "string" ||
      !["azure_document_intelligence", "spreadsheet_cached_values", "openxml_document"].includes(extraction.extraction_method)) {
      throw new ApiError(502, "The intake worker published invalid extraction metadata.");
    }
    const previous = extractions.get(extraction.file_name);
    if (previous && previous.extraction_method !== extraction.extraction_method) {
      throw new ApiError(502, "The intake worker published ambiguous document extraction methods.");
    }
    extractions.set(extraction.file_name, extraction);
    count += 1;
  }
  return { extractions, count };
}

function extractionMessage(fileName) {
  if ([".csv", ".xls", ".xlsx"].includes(extensionOf(fileName))) return `Reading spreadsheet values from ${fileName}`;
  if (extensionOf(fileName) === ".docx") return `Reading Word content locally from ${fileName}`;
  return `Extracting contents from ${fileName} with Document Intelligence`;
}

function extractionCompleteMessage(method) {
  if (method === "spreadsheet_cached_values") return "Reading spreadsheet values";
  if (method === "openxml_document") return "Native Word extraction complete";
  return "Document Intelligence extraction complete";
}

function documentExtractionMethod(extractions, fileName) {
  // Older batches may not have per-document extraction artifacts.
  return extractions.get(fileName)?.extraction_method ??
    ([".csv", ".xls", ".xlsx"].includes(extensionOf(fileName))
      ? "spreadsheet_cached_values" : "azure_document_intelligence");
}

async function publishExtractionProgress(submissionId, batchId, files) {
  const { extractions, count } = await readDocumentExtractions(submissionId, batchId);
  if (count < Math.max(files.length, 1) || files.some(file => !extractions.has(file.fileName))) return false;
  for (const file of files) {
    const method = documentExtractionMethod(extractions, file.fileName);
    const provenance = {
      agentName: "Atlas Submission Intake Agent", agentVersion: "intake-2.0",
      modelDeployment: process.env.FOUNDRY_MODEL_DEPLOYMENT_NAME, fileHash: file.sha256,
      extractionMethod: method,
    };
    publishSubmissionEvent(submissionId, {
      stage: "contents_extracted", status: "complete", fileId: file.fileId, fileName: file.fileName,
      message: extractionCompleteMessage(method),
      ...provenance,
    });
    publishSubmissionEvent(submissionId, {
      stage: "analysing", status: "active", fileId: file.fileId, fileName: file.fileName,
      message: "Analysing extracted content with Azure OpenAI", ...provenance,
    });
  }
  return true;
}

async function waitForAnalysis(
  submissionId,
  batchId,
  files = [],
  timeoutMilliseconds = 180000,
) {
  const deadline = Date.now() + timeoutMilliseconds;
  let extractionObserved = false;
  while (Date.now() < deadline) {
    const analysis = await readAnalysis(submissionId, batchId);
    if (analysis) return analysis;
    if (!extractionObserved) {
      extractionObserved = await publishExtractionProgress(submissionId, batchId, files);
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new ApiError(504, "The intake agent did not complete classification before the request timed out.");
}

export function normalizeDocumentType(agentType) {
  return DOCUMENT_TYPE_MAP[agentType] ?? "unassigned";
}

function issueSeverity(issue) {
  const severity = typeof issue === "object" ? issue.severity : "warning";
  return ["critical", "warning", "info"].includes(severity)
    ? severity
    : severity === "error"
      ? "critical"
      : "warning";
}

function issueMessage(issue) {
  return typeof issue === "string" ? issue : issue?.message;
}

export function statusFromAnalysis(analysis, fileName) {
  const allDocuments = analysis.documents ?? [];
  const documents = fileName
    ? allDocuments.filter((document) => document.file_name === fileName)
    : allDocuments;
  const crossDocumentIssues = (analysis.cross_document_checks ?? [])
    .filter(
      (check) =>
        check.status !== "pass" &&
        (!fileName || check.affected_files?.includes(fileName)),
    )
    .map((check) => ({
      severity: check.status === "critical" ? "critical" : "warning",
      message: check.message,
      evidenceRefs: check.evidence_refs ?? [],
    }));
  const allIssues = [
    ...documents.flatMap((document) =>
      (document.issues ?? [])
        .map((issue) => ({
          severity: issueSeverity(issue),
          message: issueMessage(issue),
          evidenceRefs:
            typeof issue === "object" ? issue.evidence_refs ?? [] : [],
        }))
        .filter((issue) => issue.message),
    ),
    ...documents.flatMap((document) =>
      (document.missing_fields ?? []).map(
        (field) => ({
          severity: "warning",
          message: `${document.file_name ?? "Document"}: missing or unclear ${field}`,
          evidenceRefs: document.evidence_refs ?? [],
        }),
      ),
    ),
    ...crossDocumentIssues,
  ];
  const issues = Array.from(
    new Map(allIssues.map((issue) => [issue.message, issue])).values(),
  ).sort(
    (left, right) =>
      ["critical", "warning", "info"].indexOf(left.severity) -
      ["critical", "warning", "info"].indexOf(right.severity),
  );
  const facts = documents
    .flatMap((document) =>
      document.facts?.length
        ? document.facts
        : document.summary
          ? [document.summary]
          : [],
    )
    .slice(0, 4);
  const fieldExtractions = {};
  const extracted = documents.reduce((values, document) => {
    for (const [field, value] of Object.entries(document.extracted ?? {})) {
      if (value !== null && value !== "" && values[field] === undefined) {
        const normalizedValue =
          field === "lineOfBusiness" && value === "Property"
            ? "Property Cat"
            : value;
        values[field] = normalizedValue;
        const provenance = document.field_provenance?.[field];
        fieldExtractions[field] = {
          sourceFile: document.file_name ?? fileName ?? "",
          sourceLocator:
            provenance?.source_locator ??
            "",
          extractedText: provenance?.extracted_text ?? "",
          confidenceCaptured: typeof provenance?.confidence === "number",
          confidence: Number(
            provenance?.confidence ??
              document.confidence ??
              analysis.confidence ??
              0,
          ),
          conflict: Boolean(provenance?.conflict),
          originalValue: String(normalizedValue),
          state: "ai",
        };
      }
    }
    return values;
  }, {});
  return {
    state: issues.some((issue) => issue.severity !== "info")
      ? "needs_review"
      : "ready",
    facts,
    issues,
    extracted: Object.keys(extracted).length > 0 ? extracted : undefined,
    fieldExtractions:
      Object.keys(fieldExtractions).length > 0
        ? fieldExtractions
        : undefined,
  };
}

export function assertManualAssignmentAllowed(confidence, documentType) {
  if (!MANUAL_DOCUMENT_TYPES.has(documentType)) {
    throw new ApiError(400, "Choose a valid document type.");
  }
  if (typeof confidence !== "number") {
    throw new ApiError(409, "AI classification is still in progress.");
  }
  if (confidence >= 0.7) {
    throw new ApiError(
      409,
      "Manual assignment is available only when AI confidence is below 70%.",
    );
  }
}

async function listSubmissionFiles(submissions, submissionId) {
  const files = [];
  for await (const blob of submissions.listBlobsFlat({
    prefix: `${submissionId}/files/`,
  })) {
    if (blob.name.endsWith(".json")) {
      const metadata = await downloadJson(submissions, blob.name);
      if (metadata.includeInManifest !== false) files.push(metadata);
    }
  }
  return files;
}

async function readLatestIntakeResult(results, submissionId) {
  try {
    const pointer = await downloadJson(
      results,
      latestIntakeResultBlobName(submissionId),
    );
    return downloadJson(results, pointer.blobName);
  } catch (error) {
    if (error?.statusCode === 404) return null;
    throw error;
  }
}

async function appendAuditEvent(
  results,
  submissionId,
  eventType,
  actor,
  details = {},
) {
  const event = {
    eventId: randomUUID(),
    submissionId,
    eventType,
    occurredAt: new Date().toISOString(),
    actor: actor
      ? { type: "user", ...(trustedAuditIdentities.get(actor) ?? { userId: actor.userId, email: actor.email }) }
      : { userId: "system", email: null },
    details,
  };
  await uploadJson(
    results,
    auditEventBlobName(submissionId, event),
    event,
    { conditions: { ifNoneMatch: "*" } },
  );
  await publishGovernanceEvent(
    createAuditEvent({
      eventId: event.eventId,
      treatyId: submissionId,
      correlationId:
        details.correlationId ?? `${submissionId}:submission-lifecycle`,
      type: eventType,
      actor: actor
        ? governanceActor(actor)
        : { type: "system", name: "atlas-api" },
      payload: details,
      timestamp: event.occurredAt,
    }),
  );
  return event;
}

async function persistNextIntakeResult({
  submissions,
  results,
  draft,
  files,
  actor,
  trigger,
}) {
  const previous = await readLatestIntakeResult(
    results,
    draft.submissionId,
  );
  if (!hasNormalizedArtifacts(draft.normalizedArtifacts)
    && ["draft_reopened", "treaty_details_edited", "treaty_details_confirmed"].includes(trigger)) {
    await restoreNormalizedArtifacts(draft, files);
  }
  const version = (previous?.version ?? 0) + 1;
  const intakeResult = createIntakeResult({
    submissionId: draft.submissionId,
    version,
    state: intakeStateFromSubmission({ draft, files }),
    previousIntakeResultId: previous?.intakeResultId,
    blockingIssueCategories: blockingIssueCategories(),
  });
  validateContract("intake-result", intakeResult);
  const blobName = intakeResultBlobName(draft.submissionId, version);
  await uploadJson(results, blobName, intakeResult, {
    conditions: { ifNoneMatch: "*" },
  });
  await uploadJson(results, latestIntakeResultBlobName(draft.submissionId), {
    intakeResultId: intakeResult.intakeResultId,
    version,
    blobName,
    sha256: intakeResult.sha256,
  });
  draft.intakeResultId = intakeResult.intakeResultId;
  draft.intakeResultVersion = version;
  draft.intakeStatus = intakeResult.status;
  draft.intakeStatusReasons = intakeResult.statusReasons;
  draft.updatedAt = intakeResult.createdAt;
  await uploadJson(
    submissions,
    draftBlobName(draft.submissionId),
    draft,
  );
  await captureIntakeReview(draft, intakeResult, files);
  await appendAuditEvent(
    results,
    draft.submissionId,
    "intake_result_created",
    actor,
    {
      trigger,
      intakeResultId: intakeResult.intakeResultId,
      version,
      status: intakeResult.status,
      sha256: intakeResult.sha256,
    },
  );
  await publishGovernanceEvent(
    createAuditEvent({
      treatyId: draft.submissionId,
      correlationId: `${draft.submissionId}:intake:${version}`,
      type: "IntakeCompleted",
      actor: {
        type: "agent",
        agent: "submission-intake",
        version: "1.4.0",
        autonomyLevel: "L4",
      },
      agent: "submission-intake",
      payload: {
        intakeResultId: intakeResult.intakeResultId,
        status: intakeResult.status,
        confidence: {
          overall: intakeResult.overallConfidence,
          byComponent: draft.normalizedArtifactSummaries
            ? Object.fromEntries(
                Object.entries(draft.normalizedArtifactSummaries).map(
                  ([key, value]) => [key, value.confidence ?? 1],
                ),
              )
            : {},
        },
      },
      outputs: [
        {
          ref: intakeResult.intakeResultId,
          hash: `sha256:${intakeResult.sha256}`,
        },
      ],
    }),
  );
  return intakeResult;
}

function isUnderwriterActor(actor) {
  return typeof actor?.userId === "string" &&
    (underwriters.some(user => user.id === actor.userId) || actor.userId.startsWith("usr-atlas-"));
}

function canAccessSubmission(draft, actor) {
  return draft.createdBy?.userId === actor.userId ||
    (isUnderwriterActor(actor) && isUnderwriterActor(draft.createdBy));
}

export function assertDraftAccess(draft, actor) {
  if (
    draft.status !== "draft" ||
    !canAccessSubmission(draft, actor)
  ) {
    throw new ApiError(404, "Draft was not found.");
  }
}

function assertFileAccess(metadata, actor) {
  if (!canAccessSubmission(metadata, actor)) {
    throw new ApiError(404, "File was not found.");
  }
}

export function toSavedFile(metadata) {
  const state = ["ready", "needs_review", "failed"].includes(metadata.state)
    ? metadata.state
    : "processing";
  return {
    fileId: metadata.fileId,
    fileName: metadata.fileName,
    size: metadata.size,
    contentType: metadata.contentType,
    sha256: metadata.sha256,
    documentType: metadata.documentType ?? "unassigned",
    state,
    confidence: metadata.confidence,
    facts: metadata.facts ?? [],
    issues: metadata.issues ?? [],
    error: metadata.error,
    provenance: metadata.provenance,
  };
}

function normalizeTreatyDetails(details = {}) {
  return {
    ...details,
    lineOfBusiness:
      details.lineOfBusiness === "Property"
        ? "Property Cat"
        : details.lineOfBusiness,
  };
}

async function handleListDrafts(request, response) {
  const actor = parseActor(request);
  const { submissions } = getBackend();
  const drafts = [];
  for await (const blob of submissions.listBlobsFlat()) {
    if (!blob.name.endsWith("/draft.json")) continue;
    const draft = await downloadJson(submissions, blob.name);
    if (
      draft.status !== "draft" ||
      !canAccessSubmission(draft, actor)
    ) {
      continue;
    }
    const files = await listSubmissionFiles(submissions, draft.submissionId);
    const hasDetails = Object.values(draft.treatyDetails ?? {}).some(
      (value) => typeof value === "string" && value.trim().length > 0,
    );
    if (!draft.savedAt && files.length === 0 && !hasDetails) continue;
    drafts.push({
      submissionId: draft.submissionId,
      source: draft.source ?? "upload", sender: draft.sender,
      receivedAt: draft.receivedAt ?? draft.createdAt, intakeTimeline: draft.intakeTimeline ?? [],
      status: "draft",
      treatyDetails: normalizeTreatyDetails(draft.treatyDetails),
      fileCount: files.length,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
    });
  }
  drafts.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  sendJson(response, 200, { drafts });
}

async function handleHomeDashboard(request, response) {
  const actor = parseActor(request);
  const { submissions, results } = getBackend();
  const names = [];
  for await (const blob of submissions.listBlobsFlat({ prefix: "SUB-" })) {
    if (blob.name.endsWith("/draft.json")) names.push(blob.name);
  }
  const rows = [];
  const summaries = [];
  const readStage = async (agent, submissionId, docType) => {
    const pointer = await tryDownloadJson(results, `${agent}/${submissionId}/latest.json`);
    if (!pointer) return { document: null, updatedAt: null };
    const document = pointer.docType === docType
      ? pointer : typeof pointer.blobName === "string" ? await downloadJson(results, pointer.blobName) : null;
    if (document?.docType !== docType) throw new Error(`Invalid ${agent} dashboard pointer for ${submissionId}.`);
    return { document, updatedAt: pointer.updatedAt };
  };
  // Bound parallel reads; dashboard reads never dispatch agents or create approvals.
  for (let offset = 0; offset < names.length; offset += 8) {
    await Promise.all(names.slice(offset, offset + 8).map(async name => {
      const draft = await downloadJson(submissions, name);
      if (!canAccessSubmission(draft, actor)) return;
      const [files, intake, exposure, pricing, terms] = await Promise.all([
        listSubmissionFiles(submissions, draft.submissionId),
        readLatestIntakeResult(results, draft.submissionId),
        readStage("exposure-reconstruction", draft.submissionId, "ExposureReconstructionResult"),
        readStage("technical-pricing", draft.submissionId, "TechnicalPricingResult"),
        readStage("terms-drafting", draft.submissionId, "TermsDraft"),
      ]);
      if (!draft.savedAt && files.length === 0 && !Object.values(draft.treatyDetails ?? {}).some(Boolean)) return;
      let termsDocument = terms.document;
      if (termsDocument) {
        const requestRef = pricing.document?.termsDraftingRequestRef ??
          `terms-drafting/${termsDocument.treatyId}/${termsDocument.requestId}.json`;
        const source = await downloadJson(results, requestRef);
        if (source.submissionId !== draft.submissionId) throw new Error("Dashboard terms source belongs to another submission.");
        if (termsDocument.requestId !== source.requestId) termsDocument = null;
      }
      const treatyId = exposure.document?.treatyId ?? pricing.document?.treatyId ?? termsDocument?.treatyId;
      let governance = null;
      if (treatyId) {
        const { worker } = await getGovernanceRuntime();
        await worker.load(treatyId);
        governance = worker.state(treatyId);
      }
      rows.push(homeSubmission({
        draft, files, intake, exposure: exposure.document, pricing: pricing.document,
        terms: termsDocument, governance,
        updatedAt: [exposure.updatedAt, pricing.updatedAt, terms.updatedAt],
      }));
      if (draft.status === "draft") summaries.push({
        submissionId: draft.submissionId, status: "draft",
        source: draft.source ?? "upload", sender: draft.sender,
        receivedAt: draft.receivedAt ?? draft.createdAt, intakeTimeline: draft.intakeTimeline ?? [],
        treatyDetails: normalizeTreatyDetails(draft.treatyDetails), fileCount: files.length,
        createdAt: draft.createdAt, updatedAt: draft.updatedAt,
      });
    }));
  }
  sendJson(response, 200, { submissions: rows, drafts: summaries,
    exceptions: homeExceptions(rows, { ...actor, displayName: principal(request)?.displayName }) });
}

async function handleGetDraft(request, response, submissionId) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  const { submissions, results } = getBackend();
  let draft;
  try {
    draft = await downloadJson(submissions, draftBlobName(submissionId));
  } catch (error) {
    if (error?.statusCode === 404) throw new ApiError(404, "Draft was not found.");
    throw error;
  }
  assertDraftAccess(draft, actor);
  const files = await listSubmissionFiles(submissions, submissionId);
  const latest = await readLatestIntakeResult(results, submissionId);
  const restored = latest?.status === "INTAKE_COMPLETE"
    && !hasNormalizedArtifacts(latest.normalizedArtifacts)
    && await restoreNormalizedArtifacts(draft, files);
  const intakeResult = await ensureDraftIntakeResult(
    restored ? null : latest,
    () => persistNextIntakeResult({
      submissions,
      results,
      draft,
      files,
      actor,
      trigger: "draft_reopened",
    }),
  );
  const brief = await loadSubmissionBrief(submissionId);
  sendJson(response, 200, {
    submissionId,
    status: "draft",
    source: draft.source ?? "upload", sender: draft.sender,
    receivedAt: draft.receivedAt ?? draft.createdAt, intakeTimeline: draft.intakeTimeline ?? [],
    treatyDetails: normalizeTreatyDetails(draft.treatyDetails),
    fileCount: files.length,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
    files: files.map(toSavedFile),
    submissionBrief: brief.status === "briefReady" ? {
      status: brief.status, submissionId: brief.submissionId,
      parties: brief.parties, programme: brief.programme, umr: brief.umr,
      currency: brief.currency, dates: brief.dates, layers: brief.layers, totals: brief.totals,
    } : { status: brief.status },
    missingDocuments: draft.missingDocuments ?? [],
    fieldExtractions: draft.fieldExtractions ?? {},
    treatyDetailsConfirmed: Boolean(draft.treatyDetailsConfirmed),
    detailsConfirmed: draft.detailsConfirmed ?? null,
    intakeResult,
    exposureReconstructionRequest: draft.exposureReconstructionRequest ?? null,
  });
}

export async function ensureDraftIntakeResult(intakeResult, createIntakeResult) {
  return intakeResult ?? createIntakeResult();
}

export async function deleteBlobsByPrefix(container, prefix, { preserveAudit = false } = {}) {
  const blobNames = [];
  for await (const blob of container.listBlobsFlat({ prefix })) {
    if (!preserveAudit || (!blob.name.includes("/audit/") && !blob.name.includes("/intake-results/"))) blobNames.push(blob.name);
  }
  await Promise.all(
    blobNames.map((blobName) =>
      container.deleteBlob(blobName, { deleteSnapshots: "include" }),
    ),
  );
  return blobNames.length;
}

export function assertSubmissionDeletionAllowed(draft) {
  const publishing = Object.values(draft.startOperations ?? {}).some(
    (operation) => operation?.state === "publishing",
  );
  if (publishing) {
    throw new ApiError(
      409,
      "Underwriting is currently starting. Try deleting this submission again shortly.",
    );
  }
}

export async function deleteSubmissionArtifacts(
  { submissions, results },
  submissionId,
) {
  const resultPrefixes = [
    `submission-intake/${submissionId}/`,
    `${submissionId}/`,
    `exposure-reconstruction/${submissionId}/`,
    `reconstruction/${submissionId}/`,
    `technical-pricing/${submissionId}/`,
    `pricing/${submissionId}/`,
    `terms-drafting/${submissionId}/`,
    `terms/${submissionId}/`,
  ];
  await Promise.all(
    resultPrefixes.map((prefix) => deleteBlobsByPrefix(results, prefix, { preserveAudit: true })),
  );
  await deleteBlobsByPrefix(submissions, `${submissionId}/`);
  await deleteBlobsByPrefix(submissions, `.intake/jobs/${submissionId}/`);
}

async function handleDeleteDraft(request, response, submissionId) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  const { submissions, results } = getBackend();
  let draft;
  try {
    draft = await downloadJson(submissions, draftBlobName(submissionId));
  } catch (error) {
    if (error?.statusCode === 404) {
      throw new ApiError(404, "Draft was not found.");
    }
    throw error;
  }
  assertDraftAccess(draft, actor);
  assertSubmissionDeletionAllowed(draft);
  await loadReviewContext(submissionId);
  await appendAuditEvent(results, submissionId, "SubmissionDeleted", actor, { reason: "Submission removed; review history retained." });
  await deleteSubmissionArtifacts({ submissions, results }, submissionId);
  response.writeHead(204);
  response.end();
}

async function handleCreate(request, response) {
  const actor = parseActor(request);
  const { submissions, results } = getBackend();
  const submissionId = createSubmissionId();
  const now = new Date().toISOString();
  const draft = {
    submissionId,
    status: "draft",
    createdBy: actor,
    createdAt: now,
    updatedAt: now,
    treatyDetails: {},
    treatyDetailsConfirmed: false,
  };
  await uploadJson(
    submissions,
    draftBlobName(submissionId),
    draft,
    { conditions: { ifNoneMatch: "*" } },
  );
  const intakeResult = await persistNextIntakeResult({
    submissions,
    results,
    draft,
    files: [],
    actor,
    trigger: "submission_created",
  });
  sendJson(response, 201, { submissionId, intakeResult });
}

async function handleUpload(request, response, submissionId) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  const { submissions, results } = getBackend();
  let draft;
  try {
    draft = await downloadJson(submissions, draftBlobName(submissionId));
  } catch (error) {
    if (error?.statusCode !== 404) throw error;
    throw new ApiError(404, "Submission was not found.");
  }
  assertDraftAccess(draft, actor);
  const file = await parseMultipart(request);
  publishSubmissionEvent(submissionId, {
    stage: "uploading",
    status: "complete",
    fileName: file.fileName,
    message: `Uploaded ${file.fileName}`,
  });
  const extension = extensionOf(file.fileName);
  if (!SUPPORTED_EXTENSIONS.has(extension)) {
    throw new ApiError(415, `${file.fileName} is not a supported file type.`);
  }
  const fileId = randomUUID();
  const blobName = `${submissionId}/source/${fileId}-${file.fileName}`;
  const blob = submissions.getBlockBlobClient(blobName);
  if (extension === ".zip") {
    publishSubmissionEvent(submissionId, {
      stage: "extracting_archive",
      status: "active",
      fileName: file.fileName,
      message: `Extracting ZIP bundle ${file.fileName}`,
    });
  }
  const expandedFiles =
    extension === ".zip" ? await extractZipToTemp(file.content) : [];
  if (expandedFiles.length > 0) {
    publishSubmissionEvent(submissionId, {
      stage: "extracting_archive",
      status: "complete",
      fileName: file.fileName,
      message: `Extracted ${expandedFiles.length} documents from ${file.fileName}`,
    });
    publishSubmissionEvent(submissionId, {
      stage: "parsing_documents",
      status: "active",
      fileName: file.fileName,
      message: "Validating and indexing extracted documents",
    });
  }
  await blob.uploadData(file.content, {
    blobHTTPHeaders: { blobContentType: file.contentType },
    metadata: {
      fileid: fileId,
      submissionid: submissionId,
      sha256: file.sha256,
      uploadedby: actor.userId,
    },
  });
  const extractedFileDescriptors = [];
  for (const [index, expandedFile] of expandedFiles.entries()) {
    const expandedFileId = randomUUID();
    const expandedBlobName =
      `${submissionId}/source/${fileId}/expanded/` +
      `${String(index + 1).padStart(2, "0")}-${expandedFileId}-${expandedFile.fileName}`;
    const expandedBlob = submissions.getBlockBlobClient(expandedBlobName);
    await expandedBlob.uploadData(expandedFile.content, {
      blobHTTPHeaders: { blobContentType: expandedFile.contentType },
      metadata: {
        archivefileid: fileId,
        fileid: expandedFileId,
        submissionid: submissionId,
        sha256: expandedFile.sha256,
        uploadedby: actor.userId,
      },
    });
    const expandedMetadata = {
      submissionId,
      fileId: expandedFileId,
      fileName: expandedFile.fileName,
      size: expandedFile.size,
      contentType: expandedFile.contentType,
      sha256: expandedFile.sha256,
      blobName: expandedBlobName,
      blobUrl: expandedBlob.url,
      documentType: null,
      state: "uploaded",
      archiveFileId: fileId,
      createdBy: actor,
      createdAt: new Date().toISOString(),
    };
    await saveFileMetadata(submissions, expandedMetadata);
    publishSubmissionEvent(submissionId, {
      stage: "parsing_documents",
      status: "complete",
      fileId: expandedFileId,
      fileName: expandedFile.fileName,
      message: `Prepared ${expandedFile.fileName} for document extraction`,
    });
    extractedFileDescriptors.push({
      fileId: expandedFileId,
      fileName: expandedFile.fileName,
      size: expandedFile.size,
      contentType: expandedFile.contentType,
      sha256: expandedFile.sha256,
      blobUrl: expandedBlob.url,
    });
  }
  await saveFileMetadata(submissions, {
    submissionId,
    fileId,
    fileName: file.fileName,
    size: file.size,
    contentType: file.contentType,
    sha256: file.sha256,
    blobName,
    blobUrl: blob.url,
    includeInManifest: expandedFiles.length === 0,
    processingFiles:
      expandedFiles.length > 0 ? extractedFileDescriptors : undefined,
    state: expandedFiles.length > 0 ? "expanded_archive" : "uploaded",
    documentType: file.documentType || null,
    createdBy: actor,
    createdAt: new Date().toISOString(),
  });
  draft.treatyDetailsConfirmed = false;
  delete draft.detailsConfirmed;
  draft.normalizedArtifacts = {};
  draft.normalizedArtifactSummaries = {};
  draft.schemaValidationErrors = [];
  draft.exposureReconstructionRequest = null;
  await persistNextIntakeResult({
    submissions,
    results,
    draft,
    files: await listSubmissionFiles(submissions, submissionId),
    actor,
    trigger: "file_added",
  });
  sendJson(response, 201, {
    fileId,
    extractedFiles:
      extractedFileDescriptors.length > 0
        ? extractedFileDescriptors
        : undefined,
  });
}

async function handleClassify(request, response, submissionId, fileId) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  validateId(fileId, "File ID");
  const { submissions } = getBackend();
  const metadata = await getFileMetadata(submissions, submissionId, fileId);
  assertFileAccess(metadata, actor);
  const analysisBatchId = metadata.analysisBatchId ?? fileId;
  let analysis = await readAnalysis(submissionId, analysisBatchId);
  if (!analysis) {
    if (metadata.state !== "processing") {
      metadata.state = "processing";
      await saveFileMetadata(submissions, metadata);
      metadata.analysisBatchId = fileId;
      await sendIntakeRequest(metadata, fileId);
      publishSubmissionEvent(submissionId, {
        stage: "extracting_contents",
        status: "active",
        fileId,
        fileName: metadata.fileName,
        message: extractionMessage(metadata.fileName),
      });
    }
    analysis = await waitForAnalysis(
      submissionId,
      analysisBatchId,
      [metadata],
    );
  }
  const document = analysis.documents?.[0] ?? {};
  const { extractions } = await readDocumentExtractions(submissionId, analysisBatchId);
  const classifiedDocument = (analysis.documents ?? [])
    .slice()
    .sort((left, right) => Number(right.confidence ?? 0) - Number(left.confidence ?? 0))[0] ?? document;
  metadata.documentType =
    metadata.documentType ||
    normalizeDocumentType(classifiedDocument.document_type);
  metadata.confidence = Number(
    classifiedDocument.confidence ?? analysis.confidence ?? 0,
  );
  metadata.state = statusFromAnalysis(analysis, metadata.fileName).state;
  metadata.provenance = {
    agentName: analysis.agent_name ?? "Atlas Submission Intake Agent",
    agentVersion: analysis.agent_version ?? "intake-1.0",
    modelDeployment: analysis.model_deployment,
    fileHash: metadata.sha256,
    extractionMethod: documentExtractionMethod(extractions, metadata.fileName),
  };
  await saveFileMetadata(submissions, metadata);
  publishSubmissionEvent(submissionId, {
    stage: "contents_extracted",
    status: "complete",
    fileId,
    fileName: metadata.fileName,
    message: extractionCompleteMessage(metadata.provenance.extractionMethod),
    ...metadata.provenance,
  });
  publishSubmissionEvent(submissionId, {
    stage: "classified",
    status: "complete",
    fileId,
    fileName: metadata.fileName,
    message: `Classified ${metadata.fileName} as ${metadata.documentType}`,
    documentType: metadata.documentType,
    confidence: metadata.confidence,
    ...metadata.provenance,
  });
  sendJson(response, 200, {
    documentType: metadata.documentType,
    confidence: metadata.confidence,
  });
}

async function handleClassifyBundle(
  request,
  response,
  submissionId,
  archiveFileId,
) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  validateId(archiveFileId, "Archive file ID");
  const { submissions } = getBackend();
  const archiveMetadata = await getFileMetadata(
    submissions,
    submissionId,
    archiveFileId,
  );
  assertFileAccess(archiveMetadata, actor);
  if (!Array.isArray(archiveMetadata.processingFiles)) {
    throw new ApiError(400, "The file is not an expanded bundle.");
  }
  const requested = await readJsonBody(request);
  const requestedIds = new Set(requested.fileIds ?? []);
  const descriptors = archiveMetadata.processingFiles.filter(
    (file) => requestedIds.size === 0 || requestedIds.has(file.fileId),
  );
  if (descriptors.length === 0 || descriptors.length !== requestedIds.size) {
    throw new ApiError(400, "Choose valid files from the expanded bundle.");
  }
  const files = await Promise.all(
    descriptors.map((file) =>
      getFileMetadata(submissions, submissionId, file.fileId),
    ),
  );
  for (const file of files) assertFileAccess(file, actor);
  const result = await emailIntake.queueBundle(uploadBundle(archiveMetadata, files), { actor, archiveFileId });
  sendJson(response, 202, result);
}

function uploadBundle(archiveMetadata, files) {
  return {
    submissionId: archiveMetadata.submissionId, source: "upload", receivedAt: archiveMetadata.createdAt,
    files: files.map(file => ({ name: file.fileName, contentType: file.contentType, size: file.size,
      blobPath: file.blobName, role: file.documentType ?? roleForFile(file.fileName), fileId: file.fileId })),
  };
}

async function* pendingUploadBundles() {
  const { submissions } = getBackend();
  for await (const blob of submissions.listBlobsFlat({ prefix: "SUB-" })) {
    if (!/^SUB-[^/]+\/files\/[^/]+\.json$/.test(blob.name)) continue;
    const archive = await downloadJson(submissions, blob.name);
    if (archive.state !== "processing" || extensionOf(archive.fileName) !== ".zip" || !archive.processingFiles?.length) continue;
    const files = await Promise.all(archive.processingFiles.map(file => getFileMetadata(submissions, archive.submissionId, file.fileId)));
    yield { bundle: uploadBundle(archive, files), options: { actor: archive.createdBy, archiveFileId: archive.fileId } };
  }
}

export function mergeEmailExtraction(draft, files) {
  const treatyDetails = { ...draft.treatyDetails }, fieldExtractions = { ...draft.fieldExtractions };
  for (const file of files) {
    for (const [field, extraction] of Object.entries(file.fieldExtractions ?? {})) {
      if (draft.fieldExtractions?.[field]?.state !== "edited") fieldExtractions[field] = extraction;
    }
    for (const [field, value] of Object.entries(file.extracted ?? {})) {
      if (!treatyDetails[field] && draft.fieldExtractions?.[field]?.state !== "edited" && value !== null) treatyDetails[field] = value;
    }
  }
  return { treatyDetails, fieldExtractions };
}
export async function startIntake(bundle, { actor, archiveFileId }) {
  const { submissionId } = bundle;
  const { submissions, results: resultArtifacts } = getBackend();
  const archiveMetadata = await getFileMetadata(submissions, submissionId, archiveFileId);
  const files = await Promise.all(bundle.files.map(file => getFileMetadata(submissions, submissionId, file.fileId)));
  for (const file of files) assertFileAccess(file, actor);
  if (archiveMetadata.state === "bundle_classified" && archiveMetadata.intakeResultId) {
    const intakeResult = await readLatestIntakeResult(resultArtifacts, submissionId);
    if (!intakeResult) throw new ApiError(503, "The completed intake result is unavailable.");
    return { files: files.map(file => ({ fileId: file.fileId, documentType: file.documentType, confidence: file.confidence })), intakeResult };
  }
  const analysis = await readAnalysis(submissionId, archiveFileId);
  if (!analysis) {
    if (archiveMetadata.state !== "processing") {
      for (const file of files) {
        file.state = "processing";
        delete file.error;
        file.analysisBatchId = archiveFileId;
        await saveFileMetadata(submissions, file);
        publishSubmissionEvent(submissionId, {
          stage: "extracting_contents", status: "active", fileId: file.fileId, fileName: file.fileName,
          message: extractionMessage(file.fileName),
          fileHash: file.sha256,
        });
      }
      await sendIntakeRequest(archiveMetadata, archiveFileId);
      archiveMetadata.state = "processing";
      archiveMetadata.extractionObserved = false;
      await saveFileMetadata(submissions, archiveMetadata);
    } else if (!archiveMetadata.extractionObserved && await publishExtractionProgress(submissionId, archiveFileId, files)) {
      archiveMetadata.extractionObserved = true;
      await saveFileMetadata(submissions, archiveMetadata);
    }
    return { status: "processing" };
  }

  const results = [];
  const { extractions } = await readDocumentExtractions(submissionId, archiveFileId);
  for (const file of files) {
    const document = (analysis.documents ?? []).find(
      (candidate) => candidate.file_name === file.fileName,
    );
    if (!document) {
      throw new ApiError(
        502,
        `The intake agent omitted ${file.fileName} from the bundle analysis.`,
      );
    }
    const status = statusFromAnalysis(analysis, file.fileName);
    file.documentType = normalizeDocumentType(document.document_type);
    if (bundle.source === "email" && file.documentType === "unassigned") file.documentType = roleForFile(file.fileName);
    file.confidence = Number(document.confidence ?? analysis.confidence ?? 0);
    file.state = status.state;
    delete file.error;
    file.facts = status.facts;
    file.issues = status.issues;
    file.fieldExtractions = status.fieldExtractions;
    file.extracted = status.extracted;
    file.provenance = {
      agentName: analysis.agent_name ?? "Atlas Submission Intake Agent",
      agentVersion: analysis.agent_version ?? "intake-2.0",
      modelDeployment: analysis.model_deployment,
      fileHash: file.sha256,
      extractionMethod: documentExtractionMethod(extractions, file.fileName),
    };
    await saveFileMetadata(submissions, file);
    publishSubmissionEvent(submissionId, {
      stage: "contents_extracted",
      status: "complete",
      fileId: file.fileId,
      fileName: file.fileName,
      message: extractionCompleteMessage(file.provenance.extractionMethod),
      ...file.provenance,
    });
    publishSubmissionEvent(submissionId, {
      stage: "classified",
      status: "complete",
      fileId: file.fileId,
      fileName: file.fileName,
      message: `Classified ${file.fileName} as ${file.documentType}`,
      documentType: file.documentType,
      confidence: file.confidence,
      ...file.provenance,
    });
    results.push({
      fileId: file.fileId,
      documentType: file.documentType,
      confidence: file.confidence,
    });
  }

  const draft = await downloadJson(submissions, draftBlobName(submissionId));
  assertDraftAccess(draft, actor);
  await assertGovernanceCanProceed(submissionId);
  draft.missingDocuments = analysis.missing_documents ?? [];
  draft.crossDocumentChecks = analysis.cross_document_checks ?? [];
  Object.assign(draft, mergeEmailExtraction(draft, files));
  applyNormalizedAnalysis(draft, analysis);
  draft.exposureReconstructionRequest = null;
  draft.updatedAt = new Date().toISOString();
  const intakeResult = await persistNextIntakeResult({
    submissions,
    results: resultArtifacts,
    draft,
    files: await listSubmissionFiles(submissions, submissionId),
    actor,
    trigger: "bundle_analysis_completed",
  });
  archiveMetadata.state = "bundle_classified";
  archiveMetadata.intakeResultId = intakeResult.intakeResultId;
  await saveFileMetadata(submissions, archiveMetadata);
  publishSubmissionEvent(submissionId, {
    stage: "reconciling_bundle",
    status: "complete",
    message: "Cross-document reconciliation complete",
    agentName: analysis.agent_name,
    agentVersion: analysis.agent_version,
    modelDeployment: analysis.model_deployment,
  });
  return {
    files: results,
    missingDocuments: draft.missingDocuments,
    intakeResult,
  };
}

async function handleStatus(request, response, submissionId, fileId) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  validateId(fileId, "File ID");
  const { submissions, results } = getBackend();
  const metadata = await getFileMetadata(submissions, submissionId, fileId);
  assertFileAccess(metadata, actor);
  if (metadata.analysisBatchId && metadata.analysisBatchId !== fileId) {
    const archive = await getFileMetadata(submissions, submissionId, metadata.analysisBatchId);
    if (metadata.state === "failed" || archive.state !== "bundle_classified") {
      sendJson(response, 200, { state: metadata.state === "failed" ? "failed" : "processing",
        facts: [], issues: [], error: metadata.error, provenance: metadata.provenance });
      return;
    }
    const intakeResult = await readLatestIntakeResult(results, submissionId);
    if (!intakeResult) throw new ApiError(503, "The completed intake result is unavailable.");
    const draft = await downloadJson(submissions, draftBlobName(submissionId));
    sendJson(response, 200, {
      state: metadata.state, facts: metadata.facts ?? [], issues: metadata.issues ?? [],
      extracted: metadata.extracted,
      fieldExtractions: metadata.fieldExtractions, documentType: metadata.documentType, confidence: metadata.confidence,
      provenance: metadata.provenance, intakeResult, missingDocuments: draft.missingDocuments ?? [],
    });
    return;
  }
  const analysis = await readAnalysis(
    submissionId,
    metadata.analysisBatchId ?? fileId,
  );
  if (!analysis) {
    sendJson(response, 200, {
      state: metadata.state === "failed" ? "failed" : "processing",
      facts: [],
      issues: [],
      error: metadata.error,
      provenance: metadata.provenance,
    });
    return;
  }
  const status = statusFromAnalysis(analysis, metadata.fileName);
  metadata.state = status.state;
  const document = analysis.documents?.find(document => document.file_name === metadata.fileName);
  metadata.documentType ||= normalizeDocumentType(document?.document_type);
  metadata.confidence = Number(document?.confidence ?? analysis.confidence ?? 0);
  metadata.facts = status.facts;
  metadata.issues = status.issues;
  metadata.fieldExtractions = status.fieldExtractions;
  await saveFileMetadata(submissions, metadata);
  sendJson(response, 200, {
    ...status,
    documentType: metadata.documentType,
    confidence: metadata.confidence,
    provenance: metadata.provenance,
  });
}

async function handleInputVisualisationSource(request, response, submissionId, fileId) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  validateId(fileId, "File ID");
  const { submissions, results } = getBackend();
  const metadata = await getFileMetadata(submissions, submissionId, fileId);
  assertFileAccess(metadata, actor);
  const type = normalizeDocumentType(metadata.documentType);
  if (!["broker_slip", "loss_triangles", "exposure_schedule", "cat_model_outputs"].includes(type)) {
    throw new ApiError(400, "This file does not have an input visualisation.");
  }
  const draft = await downloadJson(submissions, draftBlobName(submissionId));
  assertDraftAccess(draft, actor);
  if (type === "broker_slip") {
    const analysis = await readAnalysis(submissionId, metadata.analysisBatchId ?? fileId);
    const reference = analysis?.normalized_artifacts?.treatyTerms ??
      analysis?.normalizedArtifacts?.treatyTerms ?? draft.normalizedArtifacts?.treatyTerms;
    const currentTerms = await readExtractedSlip({ reference, results, submissionId, metadata });
    const references = await loadInputVisualisationReferences({
      ...draft.treatyDetails, umr: currentTerms.umr ?? draft.treatyDetails?.umr,
    });
    const brief = await loadSubmissionBrief(submissionId);
    const submissionBrief = brief.status === "briefReady" && brief.batchId === (metadata.analysisBatchId ?? fileId)
      ? { dates: brief.dates, parties: brief.parties, programme: brief.programme, terms: brief.terms, totals: brief.totals } : undefined;
    sendJson(response, 200, { currentTerms, priorTerms: references.priorTerms, clauseLibrary: references.clauseLibrary, submissionBrief });
    return;
  }
  const body = await submissions.getBlobClient(metadata.blobName).downloadToBuffer();
  response.writeHead(200, {
    "Content-Type": "application/octet-stream", "Content-Length": body.length,
    "X-Atlas-Input-Type": type,
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
  });
  response.end(body);
}

async function handleReviewSource(request, response, submissionId, fileId) {
  authorizeReview(request);
  validateId(submissionId, "Submission ID");
  validateId(fileId, "File ID");
  const { submissions } = getBackend();
  const metadata = await getFileMetadata(submissions, submissionId, fileId);
  if (metadata.submissionId !== submissionId || metadata.fileId !== fileId ||
      !metadata.blobName?.startsWith(`${submissionId}/source/`) || metadata.blobName.includes("..")) {
    throw new ReviewError(409, "The captured file reference is invalid.");
  }
  const body = await submissions.getBlobClient(metadata.blobName).downloadToBuffer();
  if (metadata.sha256 && createHash("sha256").update(body).digest("hex") !== metadata.sha256.replace(/^sha256:/, "")) {
    throw new ReviewError(409, "The captured document failed content hash verification.");
  }
  const name = metadata.fileName.replace(/[\r\n"\\]/g, "_");
  response.writeHead(200, {
    "Content-Type": metadata.contentType === "application/pdf" ? "application/pdf" : "application/octet-stream",
    "Content-Length": body.length, "Content-Disposition": `${metadata.contentType === "application/pdf" ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox",
  });
  response.end(body);
}

async function handleVisualisationGeocodes(request, response, submissionId) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  const { submissions } = getBackend();
  const draft = await downloadJson(submissions, draftBlobName(submissionId));
  assertDraftAccess(draft, actor);
  const files = (await listSubmissionFiles(submissions, submissionId))
    .filter(file => /site[\s_-]*geocodes.*\.csv$/i.test(file.fileName));
  if (files.length > 1) throw new ApiError(409, "Multiple site-geocodes files found; keep only the current follow-up.");
  if (!files.length) { sendJson(response, 200, {}); return; }
  assertFileAccess(files[0], actor);
  if (files[0].size > MAX_JSON_BYTES) throw new ApiError(413, "The site-geocodes CSV is too large to preview.");
  const body = await submissions.getBlobClient(files[0].blobName).downloadToBuffer();
  sendJson(response, 200, { geocodesCsv: body.toString("utf8") });
}

async function handleDelete(request, response, submissionId, fileId) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  validateId(fileId, "File ID");
  const { submissions, results } = getBackend();
  const metadata = await getFileMetadata(submissions, submissionId, fileId);
  assertFileAccess(metadata, actor);
  const draft = await downloadJson(submissions, draftBlobName(submissionId));
  assertDraftAccess(draft, actor);
  await Promise.all([
    submissions.deleteBlob(metadata.blobName, { deleteSnapshots: "include" }),
    submissions.deleteBlob(fileMetadataBlobName(submissionId, fileId)),
    ...(metadata.processingFiles ?? []).map((file) =>
      submissions.deleteBlob(file.blobName, { deleteSnapshots: "include" }),
    ),
    ...(metadata.processingFiles ?? []).map((file) =>
      submissions.deleteBlob(fileMetadataBlobName(submissionId, file.fileId)),
    ),
  ]);
  for await (const blob of results.listBlobsFlat({
    prefix: `submission-intake/${submissionId}/${fileId}/`,
  })) {
    await results.deleteBlob(blob.name, { deleteSnapshots: "include" });
  }
  draft.treatyDetailsConfirmed = false;
  delete draft.detailsConfirmed;
  draft.normalizedArtifacts = {};
  draft.normalizedArtifactSummaries = {};
  draft.schemaValidationErrors = [];
  draft.exposureReconstructionRequest = null;
  await persistNextIntakeResult({
    submissions,
    results,
    draft,
    files: await listSubmissionFiles(submissions, submissionId),
    actor,
    trigger: "file_removed",
  });

  response.writeHead(204);
  response.end();
}

async function handleFilePatch(request, response, submissionId, fileId) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  validateId(fileId, "File ID");
  const changes = await readJsonBody(request);
  const { submissions, results } = getBackend();
  const metadata = await getFileMetadata(submissions, submissionId, fileId);
  assertFileAccess(metadata, actor);
  assertManualAssignmentAllowed(metadata.confidence, changes.documentType);
  metadata.documentType = changes.documentType;
  metadata.manualClassification = {
    assignedBy: actor,
    assignedAt: new Date().toISOString(),
  };
  await saveFileMetadata(submissions, metadata);
  const draft = await downloadJson(submissions, draftBlobName(submissionId));
  assertDraftAccess(draft, actor);
  draft.treatyDetailsConfirmed = false;
  delete draft.detailsConfirmed;
  draft.exposureReconstructionRequest = null;
  await persistNextIntakeResult({
    submissions,
    results,
    draft,
    files: await listSubmissionFiles(submissions, submissionId),
    actor,
    trigger: "document_classification_changed",
  });
  publishSubmissionEvent(submissionId, {
    stage: "classified",
    status: "complete",
    fileId,
    fileName: metadata.fileName,
    documentType: metadata.documentType,
    confidence: metadata.confidence,
    message: `Manually assigned ${metadata.fileName} as ${metadata.documentType}`,
  });
  response.writeHead(204);
  response.end();
}

async function handlePatch(request, response, submissionId) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  const changes = await readJsonBody(request);
  const supplied =
    changes.treatyDetails && typeof changes.treatyDetails === "object"
      ? changes.treatyDetails
      : changes;
  const metadataKeys = new Set(["reason", "fieldExtractions", "fieldChanges", "actor", "provenance", "intakeProvenance"]);
  const treatyDetails = Object.fromEntries(Object.entries(supplied).filter(([field]) => !metadataKeys.has(field)));
  const { submissions, results } = getBackend();
  let draft;
  try {
    draft = await downloadJson(submissions, draftBlobName(submissionId));
  } catch (error) {
    if (error?.statusCode === 404) throw new ApiError(404, "Submission was not found.");
    throw error;
  }
  assertDraftAccess(draft, actor);
  const previousTreatyDetails = JSON.stringify(draft.treatyDetails ?? {});
  draft.treatyDetails = { ...draft.treatyDetails, ...treatyDetails };
  const previousValues = JSON.parse(previousTreatyDetails);
  const changedFields = Object.keys(draft.treatyDetails).filter(
    field => previousValues[field] !== draft.treatyDetails[field],
  );
  const treatyDetailsChanged = changedFields.some(field => field !== "assignedUnderwriter");
  draft.updatedAt = new Date().toISOString();
  for (const field of changedFields) {
    draft.fieldChanges = { ...draft.fieldChanges, [field]: {
      before: previousValues[field] ?? null, after: draft.treatyDetails[field],
      actor: trustedAuditIdentities.get(actor), reason: typeof changes.reason === "string" ? changes.reason.trim() || null : null,
      at: draft.updatedAt,
    } };
    if (draft.fieldExtractions?.[field]) draft.fieldExtractions[field] = { ...draft.fieldExtractions[field], state: "edited" };
  }
  draft.lastEditedBy = actor;
  if (request.headers["x-atlas-save-draft"] === "true") {
    draft.savedAt = draft.updatedAt;
  }
  if (treatyDetailsChanged) {
    const previousConfirmation = draft.detailsConfirmed;
    draft.treatyDetailsConfirmed = false;
    delete draft.detailsConfirmed;
    draft.exposureReconstructionRequest = null;
    const intakeResult = await persistNextIntakeResult({
      submissions,
      results,
      draft,
      files: await listSubmissionFiles(submissions, submissionId),
      actor,
      trigger: "treaty_details_edited",
    });
    for (const field of changedFields) {
      await publishGovernanceEvent(createAuditEvent({
        eventId: `${intakeResult.intakeResultId}:${field}`, treatyId: submissionId, correlationId: submissionId,
        type: "TreatyFieldChanged", actor: governanceActor(actor),
        payload: { runId: submissionId, field, before: previousValues[field] ?? null, after: draft.treatyDetails[field],
          actor: trustedAuditIdentities.get(actor), reason: draft.fieldChanges[field].reason },
      }));
    }
    if (previousConfirmation) {
      await publishGovernanceEvent(
        createAuditEvent({
          treatyId: submissionId,
          correlationId: submissionId,
          type: "TreatyDetailsConfirmationReset",
          actor: governanceActor(actor),
          payload: {
            changedFields,
            previousConfirmation,
            valuesHash: hashCanonicalJson(draft.treatyDetails),
          },
        }),
      );
    }
    sendJson(response, 200, { intakeResult });
  } else {
    await uploadJson(submissions, draftBlobName(submissionId), draft);
    if (changedFields.includes("assignedUnderwriter")) {
      publishInboxUpdate(actor, { type: "submission.updated", submissionId });
    }
    response.writeHead(204);
    response.end();
  }
}

async function handleAssignOwner(request, response, submissionId) {
  const actor = parseActor(request);
  if (!isUnderwriterActor(actor)) throw new ApiError(403, "Only underwriters can assign treaties.");
  validateId(submissionId, "Submission ID");
  const { userId } = await readJsonBody(request);
  const owner = underwriters.find(user => user.id === userId);
  if (userId !== null && !owner) throw new ApiError(400, "Select an underwriter from the assignment directory.");
  const { submissions } = getBackend();
  const draft = await tryDownloadJson(submissions, draftBlobName(submissionId));
  if (!draft || !canAccessSubmission(draft, actor)) throw new ApiError(404, "Submission was not found.");
  const previousOwner = draft.treatyDetails?.assignedUnderwriter ?? "";
  if (previousOwner !== (owner?.name ?? "")) {
    const at = new Date().toISOString();
    draft.treatyDetails = { ...draft.treatyDetails, assignedUnderwriter: owner?.name ?? "" };
    draft.updatedAt = at;
    draft.lastEditedBy = actor;
    draft.assignmentHistory = [...(draft.assignmentHistory ?? []), {
      previousOwner: previousOwner || null, owner: owner ?? null, assignedBy: actor, at,
    }];
    await uploadJson(submissions, draftBlobName(submissionId), draft);
    publishInboxUpdate(actor, { type: "submission.updated", submissionId });
  }
  sendJson(response, 200, { ownerId: owner?.id ?? null, ownerName: owner?.name ?? "Unassigned", updatedAt: draft.updatedAt });
}

async function handleConfirmTreatyDetails(request, response, submissionId) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  const { submissions, results } = getBackend();
  const draft = await downloadJson(submissions, draftBlobName(submissionId));
  assertDraftAccess(draft, actor);
  const files = await listSubmissionFiles(submissions, submissionId);
  const requested = await readJsonBody(request);
  const requiredTreatyFields = [
    "cedent",
    "broker",
    "umr",
    "lineOfBusiness",
    "inceptionDate",
    "quoteDeadline",
  ];
  const missingFields = requiredTreatyFields.filter(
    (field) =>
      typeof draft.treatyDetails?.[field] !== "string" ||
      draft.treatyDetails[field].trim().length === 0,
  );
  if (missingFields.length > 0) {
    throw new ApiError(
      409,
      `Complete treaty details before confirming: ${missingFields.join(", ")}.`,
    );
  }
  const latest = await readLatestIntakeResult(results, submissionId);
  if (!latest || latest.status !== "INTAKE_COMPLETE") {
    throw new IntakeConflict(
      "Intake must be complete before treaty details can be confirmed.",
      latest,
    );
  }
  const confirmedBy =
    typeof requested.confirmedBy === "string" &&
    requested.confirmedBy.trim().length > 0 &&
    requested.confirmedBy.length <= 120
      ? requested.confirmedBy.trim()
      : actor.email;
  const fieldExtractions = draft.fieldExtractions ?? {};
  const detailsConfirmed = {
    by: confirmedBy,
    at: new Date().toISOString(),
    fieldsAiFilled: Object.entries(fieldExtractions)
      .filter(([, extraction]) => extraction?.state === "ai")
      .map(([field]) => field),
    fieldsEdited: Object.entries(fieldExtractions)
      .filter(([, extraction]) => extraction?.state === "edited")
      .map(([field]) => field),
  };
  for (const [field, value] of Object.entries(draft.treatyDetails)) {
    if (
      field !== "assignedUnderwriter" &&
      typeof value === "string" &&
      value.trim() &&
      !fieldExtractions[field] &&
      !detailsConfirmed.fieldsEdited.includes(field)
    ) {
      detailsConfirmed.fieldsEdited.push(field);
    }
  }
  draft.treatyDetailsConfirmed = true;
  draft.detailsConfirmed = detailsConfirmed;
  const intakeResult = await persistNextIntakeResult({
    submissions,
    results,
    draft,
    files,
    actor,
    trigger: "treaty_details_confirmed",
  });
  await publishGovernanceEvent(
    createAuditEvent({
      treatyId: submissionId,
      correlationId: submissionId,
      type: "TreatyDetailsConfirmed",
      actor: governanceActor(actor),
      payload: {
        fieldsAiFilled: detailsConfirmed.fieldsAiFilled,
        fieldsEdited: detailsConfirmed.fieldsEdited,
        valuesHash: hashCanonicalJson(draft.treatyDetails),
      },
    }),
  );
  sendJson(response, 200, { intakeResult, detailsConfirmed });
}

async function handleStartUnderwriting(request, response, submissionId) {
  const actor = parseActor(request);
  validateId(submissionId, "Submission ID");
  const {
    submissions,
    results,
    orchestrationSender,
  } = getBackend();
  const draft = await downloadJson(submissions, draftBlobName(submissionId));
  assertDraftAccess(draft, actor);
  await assertGovernanceCanProceed(submissionId);
  const requested = await readJsonBody(request);
  const idempotencyKey = request.headers["idempotency-key"];
  if (typeof idempotencyKey !== "string") {
    throw new ApiError(400, "A valid Idempotency-Key header is required.");
  }
  const expectedKey = expectedIdempotencyKey(
    submissionId,
    requested.intakeResultVersion,
  );
  const existingOperation = draft.startOperations?.[idempotencyKey];
  if (existingOperation?.state === "published") {
    sendJson(response, 200, existingOperation.response);
    return;
  }

  const latest = await readLatestIntakeResult(results, submissionId);
  if (!latest) {
    throw new IntakeConflict("No intake result exists for this submission.", null);
  }
  const operationHash = createHash("sha256")
    .update(idempotencyKey)
    .digest("hex")
    .slice(0, 24);
  let handoff;
  let handoffBlobName;
  let event;
  let createdAt;
  if (existingOperation?.state === "publishing") {
    handoffBlobName = existingOperation.handoffBlobName;
    handoff = await downloadJson(results, handoffBlobName);
    event = existingOperation.event;
    createdAt = existingOperation.createdAt;
    validateContract("exposure-reconstruction-request", handoff);
    validateContract("agent-message-envelope", event);
  } else {
    try {
      assertCanStartUnderwriting({
        requestedIntakeResultId: requested.intakeResultId,
        requestedVersion: requested.intakeResultVersion,
        latestIntakeResult: latest,
        idempotencyKey,
        expectedIdempotencyKey: expectedKey,
      });
    } catch (error) {
      if (error instanceof StartUnderwritingConflict) {
        if (error.statusCode === 400) {
          throw new ApiError(error.statusCode, error.message);
        }
        throw new IntakeConflict(error.message, error.latestIntakeResult);
      }
      throw error;
    }

    if (!hasNormalizedArtifacts(latest.normalizedArtifacts)) {
      throw new IntakeConflict(
        "Processed document references are unavailable. Refresh or reprocess the submission before starting underwriting.",
        latest,
      );
    }
    createdAt = new Date().toISOString();
    const programme = process.env.DATA_PROVIDER === "cosmos"
      ? await (await getCosmosWorkflow()).programme(draft.treatyDetails ?? {})
      : null;
    handoff = buildExposureReconstructionRequest({
      submissionId,
      intakeResult: latest,
      draft,
      createdAt,
      requestId: `EXPOSURE-REQUEST-${operationHash}`,
      ...(programme ? {
        referenceContext: {
          scenarioId: programme.scenarioId,
          treatyLineageId: programme.treatyLineageId,
          treatyId: programme.treatyId,
        },
      } : {}),
    });
    validateContract("exposure-reconstruction-request", handoff);
    handoffBlobName =
      `${submissionId}/handoffs/exposure-reconstruction/${handoff.requestId}.json`;
    const handoffBlob = results.getBlockBlobClient(handoffBlobName);
    await uploadJson(results, handoffBlobName, handoff, {
      conditions: { ifNoneMatch: "*" },
    });
    event = orchestrationStartedEvent({
      request: handoff,
      requestBlobUrl: handoffBlob.url,
      requestBlobSha256: createHash("sha256")
        .update(JSON.stringify(handoff))
        .digest("hex"),
      createdAt,
      eventId: `ORCHESTRATION-${operationHash}`,
    });
    validateContract("agent-message-envelope", event);
    draft.startOperations = {
      ...(draft.startOperations ?? {}),
      [idempotencyKey]: {
        state: "publishing",
        event,
        handoffBlobName,
        createdAt,
      },
    };
    await uploadJson(submissions, draftBlobName(submissionId), draft);
    await appendAuditEvent(results, submissionId, "handoff_built", actor, {
      requestId: handoff.requestId,
      intakeResultId: latest.intakeResultId,
      intakeResultVersion: latest.version,
      blobName: handoffBlobName,
      sha256: handoff.sha256,
    });
  }
  const consumedIntake = latest.intakeResultId === handoff.intakeResultId
    ? latest
    : await downloadJson(results, intakeResultBlobName(submissionId, handoff.intakeResultVersion));
  const reconstructionRequestedEvent = createAuditEvent({
    treatyId: handoff.treatyId,
    correlationId: handoff.correlationId,
    type: "ExposureReconstructionRequested",
    actor: { type: "system", name: "orchestrator" },
    payload: { requestId: handoff.requestId },
    inputs: [
      {
        ref: consumedIntake.intakeResultId,
        hash: `sha256:${consumedIntake.sha256}`,
      },
    ],
    outputs: [
      {
        ref: handoff.requestId,
        hash: `sha256:${handoff.sha256}`,
      },
    ],
  });
  if (handoff.treatyId !== submissionId) {
    const { worker } = await getGovernanceRuntime();
    await linkIntakeProvenance(
      { worker, publish: publishGovernanceEvent }, reconstructionRequestedEvent, consumedIntake,
    );
  }
  await orchestrationSender.sendMessages({
    body: Buffer.from(JSON.stringify(event), "utf8"),
    contentType: "application/json",
    correlationId: event.correlationId,
    messageId: event.messageId,
    sessionId: submissionId,
    subject: event.messageType,
  });
  await appendAuditEvent(results, submissionId, "handoff_published", actor, {
    requestId: handoff.requestId,
    eventId: event.messageId,
    queue:
      process.env.SERVICE_BUS_ORCHESTRATION_QUEUE_NAME ?? "agent-results",
  });
  await appendAuditEvent(
    results,
    submissionId,
    "orchestration_started",
    actor,
    {
      eventId: event.messageId,
      nextAgent: event.payload.nextAgent,
    },
  );
  await publishGovernanceEvent(reconstructionRequestedEvent);
  draft.exposureReconstructionRequest = {
    requestId: handoff.requestId,
    state: process.env.DATA_PROVIDER === "cosmos" ? "queued" : "pending_implementation",
    blobName: handoffBlobName,
    blobUrl: event.payload.request.uri,
    sha256: handoff.sha256,
    startedAt: createdAt,
  };
  const readyResult =
    latest.status === "READY_FOR_EXPOSURE_RECONSTRUCTION"
      ? latest
      : await persistNextIntakeResult({
          submissions,
          results,
          draft,
          files: await listSubmissionFiles(submissions, submissionId),
          actor,
          trigger: "handoff_published",
        });
  const responseBody = {
    status: "exposure_reconstruction",
    orchestrationId: event.messageId,
    request: draft.exposureReconstructionRequest,
    intakeResult: readyResult,
  };
  draft.startOperations[idempotencyKey] = {
    ...draft.startOperations[idempotencyKey],
    state: "published",
    response: responseBody,
    publishedAt: new Date().toISOString(),
  };
  await uploadJson(submissions, draftBlobName(submissionId), draft);
  publishSubmissionEvent(submissionId, {
    stage: "orchestration_started",
    status: "complete",
    message: "Exposure reconstruction handoff published",
    orchestrationId: event.messageId,
  });
  sendJson(response, 202, responseBody);
}

async function tryDownloadJson(container, name) {
  try {
    return await downloadJson(container, name);
  } catch (error) {
    if (error?.statusCode === 404) return null;
    throw error;
  }
}

async function findReconstructionResult(results, referenceId) {
  validateId(referenceId, "Reconstruction reference");
  const pointerNames = [
    `exposure-reconstruction/${referenceId}/latest.json`,
    `reconstruction/${referenceId}/latest.json`,
  ];
  for (const pointerName of pointerNames) {
    const pointer = await tryDownloadJson(results, pointerName);
    if (!pointer) continue;
    if (pointer.docType === "ExposureReconstructionResult") return pointer;
    if (typeof pointer.blobName === "string") {
      const pointedResult = await tryDownloadJson(results, pointer.blobName);
      if (pointedResult) return pointedResult;
    }
  }

  let latest = null;
  for await (const blob of results.listBlobsFlat({
    prefix: "exposure-reconstruction/",
  })) {
    if (!blob.name.endsWith(".json") || blob.name.endsWith("/latest.json")) continue;
    const candidate = await tryDownloadJson(results, blob.name);
    if (
      candidate?.docType !== "ExposureReconstructionResult" ||
      ![
        candidate.id,
        candidate.resultId,
        candidate.requestId,
        candidate.treatyId,
        candidate.submissionId,
      ].includes(referenceId)
    ) {
      continue;
    }
    if (!latest || candidate.resultVersion > latest.resultVersion) {
      latest = candidate;
    }
  }
  return latest;
}

async function findLocalReconstructionResult(referenceId) {
  const runsDirectory = resolve(
    process.env.DATA_RUNS_DIR ?? join("data", "runs"),
  );
  let names;
  try {
    names = await readdir(runsDirectory);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  let latest = null;
  for (const name of names.filter((value) => value.endsWith(".json"))) {
    const candidate = JSON.parse(
      await readFile(join(runsDirectory, name), "utf8"),
    );
    if (
      candidate?.docType !== "ExposureReconstructionResult" ||
      ![
        candidate.id,
        candidate.resultId,
        candidate.treatyId,
        candidate.submissionId,
      ].includes(referenceId)
    ) {
      continue;
    }
    if (!latest || candidate.resultVersion > latest.resultVersion) {
      latest = candidate;
    }
  }
  return latest;
}

async function persistLocalReconstructionDocument(document) {
  const runsDirectory = resolve(
    process.env.DATA_RUNS_DIR ?? join("data", "runs"),
  );
  await mkdir(runsDirectory, { recursive: true });
  const fileName = `${safeFileName(document.id)}.json`;
  await writeFile(
    join(runsDirectory, fileName),
    `${JSON.stringify(document, null, 2)}\n`,
    { encoding: "utf8", flag: "wx" },
  );
}

function documentVersion(document) {
  if (Number.isFinite(document?.resultVersion)) return document.resultVersion;
  const draftVersion = Number(document?.draftVersion?.replace(".", ""));
  return Number.isFinite(draftVersion) ? draftVersion : 1;
}

async function findLocalDocument(referenceId, docType) {
  const runsDirectory = resolve(
    process.env.DATA_RUNS_DIR ?? join("data", "runs"),
  );
  let names;
  try {
    names = await readdir(runsDirectory);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  let latest = null;
  for (const name of names.filter((value) => value.endsWith(".json"))) {
    const candidate = JSON.parse(
      await readFile(join(runsDirectory, name), "utf8"),
    );
    if (
      candidate?.docType !== docType ||
      ![
        candidate.id,
        candidate.resultId,
        candidate.treatyId,
        candidate.submissionId,
        candidate.requestId,
      ].includes(referenceId)
    ) {
      continue;
    }
    if (!latest || documentVersion(candidate) > documentVersion(latest)) {
      latest = candidate;
    }
  }
  return latest;
}

async function findLocalSeedDocument(referenceId, docType) {
  const directories = [
    process.env.DATA_SEED_DIR,
    resolve("exposure-reconstruction-data-seed"),
    resolve("technical-pricing-seed"),
    resolve("terms-drafting-seed"),
  ].filter(Boolean);
  for (const directory of directories) {
    let names;
    try {
      names = await readdir(directory);
    } catch (error) {
      if (error?.code === "ENOENT") continue;
      throw error;
    }
    for (const name of names.filter((value) => value.endsWith(".json"))) {
      const candidate = JSON.parse(
        await readFile(join(directory, name), "utf8"),
      );
      if (candidate?.docType === docType && candidate.id === referenceId) {
        return candidate;
      }
    }
  }
  return null;
}

async function findTechnicalPricingResult(results, referenceId) {
  validateId(referenceId, "Technical pricing reference");
  for (const pointerName of [
    `technical-pricing/${referenceId}/latest.json`,
    `pricing/${referenceId}/latest.json`,
  ]) {
    const pointer = await tryDownloadJson(results, pointerName);
    if (!pointer) continue;
    if (pointer.docType === "TechnicalPricingResult") return pointer;
    if (typeof pointer.blobName === "string") {
      const pointed = await tryDownloadJson(results, pointer.blobName);
      if (pointed) return pointed;
    }
  }
  let latest = null;
  for await (const blob of results.listBlobsFlat({
    prefix: "technical-pricing/",
  })) {
    if (!blob.name.endsWith(".json") || blob.name.endsWith("/latest.json")) continue;
    const candidate = await tryDownloadJson(results, blob.name);
    if (
      candidate?.docType !== "TechnicalPricingResult" ||
      ![
        candidate.id,
        candidate.resultId,
        candidate.requestId,
        candidate.treatyId,
        candidate.submissionId,
      ].includes(referenceId)
    ) {
      continue;
    }
    if (!latest || candidate.resultVersion > latest.resultVersion) latest = candidate;
  }
  return latest;
}

async function findTechnicalPricingRequest(results, referenceId) {
  validateId(referenceId, "Technical pricing reference");
  for await (const blob of results.listBlobsFlat({
    prefix: "technical-pricing/",
  })) {
    if (!blob.name.endsWith(".json") || blob.name.endsWith("/latest.json")) continue;
    const candidate = await tryDownloadJson(results, blob.name);
    if (
      candidate?.docType === "TechnicalPricingRequest" &&
      [
        candidate.id,
        candidate.requestId,
        candidate.treatyId,
        candidate.submissionId,
      ].includes(referenceId)
    ) {
      return candidate;
    }
  }
  return null;
}

async function persistPricingPointer(results, referenceId, result, blobName) {
  if (!referenceId) return;
  await uploadJson(results, `technical-pricing/${referenceId}/latest.json`, {
    resultId: result.resultId,
    resultVersion: result.resultVersion,
    blobName,
    updatedAt: result.provenance.completedAt,
  });
}

async function materializeJsonPricingRequest(
  pricingRequest,
  results,
  useBlobStorage,
) {
  const expected = await findLocalSeedDocument(
    `expected-pricing-${pricingRequest.treatyId}`,
    "TestExpectations",
  );
  if (!expected) {
    throw new ApiError(
      500,
      "The JSON demo provider is missing its Technical Pricing oracle.",
    );
  }
  const pricingResult = materializeTechnicalPricingResult(
    pricingRequest,
    expected,
  );
  validateContract("technical-pricing-result", pricingResult);
  const pricingResultBlobName =
    `technical-pricing/${pricingRequest.treatyId}/results/` +
    `${pricingResult.resultVersion}-${pricingResult.resultId}.json`;
  if (useBlobStorage) {
    await uploadJson(results, pricingResultBlobName, pricingResult);
    await Promise.all([
      persistPricingPointer(
        results,
        pricingRequest.treatyId,
        pricingResult,
        pricingResultBlobName,
      ),
      persistPricingPointer(
        results,
        pricingRequest.submissionId,
        pricingResult,
        pricingResultBlobName,
      ),
    ]);
  } else {
    await persistLocalReconstructionDocument(pricingResult);
  }
  return pricingResult;
}

export async function findTermsDraft(results, referenceId) {
  validateId(referenceId, "Terms draft reference");
  for (const pointerName of [
    `terms-drafting/${referenceId}/latest.json`,
    `terms/${referenceId}/latest.json`,
  ]) {
    const pointer = await tryDownloadJson(results, pointerName);
    if (!pointer) continue;
    if (pointer.docType === "TermsDraft") return pointer;
    if (typeof pointer.blobName === "string") {
      const pointed = await tryDownloadJson(results, pointer.blobName);
      if (pointed) return pointed;
    }
  }
  let latest = null;
  for await (const blob of results.listBlobsFlat({
    prefix: "terms-drafting/",
  })) {
    if (!blob.name.endsWith(".json") || blob.name.endsWith("/latest.json")) continue;
    const candidate = await tryDownloadJson(results, blob.name);
    if (
      candidate?.docType !== "TermsDraft" ||
      ![
        candidate.id,
        candidate.requestId,
        candidate.treatyId,
        candidate.submissionId,
      ].includes(referenceId)
    ) {
      continue;
    }
    const candidateVersion = Number(candidate.draftVersion?.replace(".", "")) || 1;
    const latestVersion = Number(latest?.draftVersion?.replace(".", "")) || 1;
    if (!latest || candidateVersion > latestVersion) latest = candidate;
  }
  return latest;
}

async function findTermsDraftingRequest(results, referenceId) {
  validateId(referenceId, "Terms draft reference");
  for await (const blob of results.listBlobsFlat({
    prefix: "terms-drafting/",
  })) {
    if (!blob.name.endsWith(".json") || blob.name.endsWith("/latest.json")) continue;
    const candidate = await tryDownloadJson(results, blob.name);
    if (
      candidate?.docType === "TermsDraftingRequest" &&
      [
        candidate.id,
        candidate.requestId,
        candidate.treatyId,
        candidate.submissionId,
      ].includes(referenceId)
    ) {
      return candidate;
    }
  }
  return null;
}

async function findTermsDraftingRequestForReference(results, referenceId) {
  const direct = await findTermsDraftingRequest(results, referenceId);
  if (direct) return direct;
  const pricingRequest = await findTechnicalPricingRequest(results, referenceId);
  if (!pricingRequest) return null;
  const pricingResult = await findTechnicalPricingResult(
    results,
    pricingRequest.requestId,
  );
  if (typeof pricingResult?.termsDraftingRequestRef !== "string") return null;
  return tryDownloadJson(results, pricingResult.termsDraftingRequestRef);
}

async function persistTermsPointer(results, referenceId, draft, blobName) {
  if (!referenceId) return;
  await uploadJson(results, `terms-drafting/${referenceId}/latest.json`, {
    draftId: draft.id,
    draftVersion: draft.draftVersion,
    blobName,
    updatedAt: new Date().toISOString(),
  });
}

async function findClauseLibrary(results, referenceId, treatyId) {
  if (process.env.DATA_PROVIDER === "cosmos") {
    return (await getCosmosWorkflow()).clauseLibrary(treatyId, referenceId);
  }
  if (!results) {
    const library = await findLocalSeedDocument(referenceId, "ClauseLibrary");
    return library ? normalizeClauseLibrary(library) : null;
  }
  for (const name of [
    `terms-drafting/config/${referenceId}.json`,
    `config/${referenceId}.json`,
  ]) {
    const candidate = await tryDownloadJson(results, name);
    if (candidate?.docType === "ClauseLibrary") return normalizeClauseLibrary(candidate);
  }
  if (process.env.DATA_PROVIDER !== "json") return null;
  const library = await findLocalSeedDocument(referenceId, "ClauseLibrary");
  return library ? normalizeClauseLibrary(library) : null;
}

async function persistReconstructionPointer(results, referenceId, result, blobName) {
  if (!referenceId) return;
  await uploadJson(
    results,
    `exposure-reconstruction/${referenceId}/latest.json`,
    {
      resultId: result.resultId,
      resultVersion: result.resultVersion,
      blobName,
      updatedAt: result.completedAt ?? result.createdAt,
    },
  );
}

async function sendPendingStage(response, referenceId, actor, stage, messageId) {
  if (!process.env.STORAGE_BLOB_ENDPOINT) return false;
  const { submissions, results } = getBackend();
  const draft = await tryDownloadJson(submissions, draftBlobName(referenceId));
  if (!draft || !canAccessSubmission(draft, actor)) return false;
  await assertNoBlockedWorkflow(results, referenceId, messageId, { checkFailed: true });
  sendJson(response, 202, { status: "PENDING", submissionId: referenceId, stage });
  return true;
}

async function handleGetReconstructionResult(request, response, referenceId) {
  const actor = parseActor(request);
  const result = process.env.STORAGE_BLOB_ENDPOINT
    ? await findReconstructionResult(getBackend().results, referenceId)
    : await findLocalReconstructionResult(referenceId);
  if (!result && process.env.DATA_PROVIDER === "cosmos" && process.env.STORAGE_BLOB_ENDPOINT) {
    await assertNoBlockedWorkflow(getBackend().results, referenceId);
  }
  if (!result) {
    if (await sendPendingStage(response, referenceId, actor, "exposure-reconstruction")) return;
    throw new ApiError(404, "No exposure reconstruction result was found.");
  }
  await assertReconstructionAccess(result, actor);
  validateContract("exposure-reconstruction-result", result);
  await ensureGovernedResult({
    treatyId: result.treatyId,
    correlationId:
      result.correlationId ?? `${result.treatyId}:exposure-reconstruction`,
    eventId: `governance-exposure-${result.resultId}`,
    type: "ExposureReconstructionCompleted",
    actor: {
      type: "agent",
      agent: "exposure-reconstruction",
      version: result.provenance?.agentVersion ?? "1.0.0",
      autonomyLevel: "L3",
    },
    agent: "exposure-reconstruction",
    payload: {
      resultId: result.resultId,
      escalations: result.summary?.openEscalationCount ?? 0,
    },
    versions: {
      ExposureRules:
        result.provenance?.rulesetVersion ??
        result.rulesetVersion ??
        "er-rules-v1",
    },
    catModels: result.catModels,
    document: result,
    reference: result.resultId,
  });
  sendJson(response, 200, await reconstructionReview(result));
}

async function assertReconstructionAccess(result, actor) {
  if (!result.submissionId || !process.env.STORAGE_BLOB_ENDPOINT) return;
  const draft = await tryDownloadJson(getBackend().submissions, draftBlobName(result.submissionId));
  if (!draft || !canAccessSubmission(draft, actor)) throw new ApiError(404, "The reconstruction result was not found.");
}

async function reconstructionReview(result) {
  const sources = process.env.DATA_PROVIDER === "cosmos"
    ? await (await getCosmosWorkflow()).reconstructionReviewSources(result)
    : {
      assumptions: await findLocalSeedDocument("pricing-assumptions-propcat-eu-v2027.1", "PricingAssumptions"),
      currentTerms: await findLocalDocument(result.inputRefs.current_terms, "TreatyTerms") ??
        await findLocalSeedDocument(result.inputRefs.current_terms, "TreatyTerms"),
      priorTerms: await findLocalSeedDocument(result.inputRefs.prior_terms, "BoundTreatyTerms"),
    };
  const modelA = sources.assumptions?.exposure?.blendWeightVendorA;
  const maximum = Number(process.env.BULK_NOTE_MAX_GROWTH_PCT ?? 30);
  if (!Number.isFinite(modelA) || modelA < 0 || modelA > 1 || !Number.isFinite(maximum) || maximum < 0) {
    throw new ApiError(503, "Valid model weights and bulk-note threshold configuration are required.");
  }
  return {
    ...normalizeReconstructionResult(result, sources),
    reviewConfig: {
      bulkNoteMaxGrowthPct: maximum, modelWeights: { modelA: modelA * 100, modelB: (1 - modelA) * 100 },
      pricingUsesConfirmedBasis: process.env.DATA_PROVIDER === "cosmos",
    },
  };
}

function reconstructionAuditActor(request, actor) {
  const identity = principal(request);
  if (!identity && (process.env.NODE_ENV === "production" || process.env.WEBSITE_INSTANCE_ID)) {
    throw new ApiError(401, "An authenticated Entra identity is required for underwriter decisions.");
  }
  if (identity && (!identity.userId || !identity.email)) {
    throw new ApiError(401, "The authenticated identity is missing its user ID or email.");
  }
  return identity ? { userId: identity.userId, email: identity.email, displayName: identity.displayName } : actor;
}

async function saveReconstructionReview(updated, resolutions, results) {
  validateContract("exposure-reconstruction-result", updated);
  for (const resolution of resolutions) validateContract("escalation-resolution", resolution);
  const resultBlobName = `exposure-reconstruction/${updated.treatyId}/results/${updated.resultVersion}-${updated.resultId}.json`;
  if (results) {
    try {
      await uploadJson(results, resultBlobName, updated, { conditions: { ifNoneMatch: "*" } });
    } catch (error) {
      if ([409, 412].includes(error.statusCode)) throw new ApiError(409, "The findings changed. Refresh before recording a decision.");
      throw error;
    }
    for (const resolution of resolutions) {
      await uploadJson(results, `exposure-reconstruction/${updated.treatyId}/resolutions/${resolution.resolutionId}.json`,
        resolution, { conditions: { ifNoneMatch: "*" } });
    }
    if (process.env.DATA_PROVIDER === "cosmos") {
      await (await getCosmosWorkflow()).save(updated, "exposure-reconstruction-result");
    }
    await Promise.all([
      persistReconstructionPointer(results, updated.treatyId, updated, resultBlobName),
      persistReconstructionPointer(results, updated.submissionId, updated, resultBlobName),
    ]);
  } else {
    await persistLocalReconstructionDocument(updated);
    for (const resolution of resolutions) {
      await persistLocalReconstructionDocument({
        ...resolution, id: resolution.resolutionId, docType: "EscalationResolution", partitionKey: updated.treatyId,
      });
    }
  }
  await captureStageReview(updated, { identity: updated.exposureBasis?.actor ?? resolutions[0]?.actor,
    eventIds: updated.auditEvents.filter(event => resolutions.some(resolution => resolution.findingId === event.findingId) ||
      event.eventType === "ExposureBasisConfirmed").map(event => event.eventId) });
}

async function handleResolveReconstructionFinding(
  request,
  response,
  resultId,
  findingId,
  confirm = false,
) {
  const actor = parseActor(request);
  const auditActor = reconstructionAuditActor(request, actor);
  const input = await readJsonBody(request);
  const useBlobStorage = Boolean(process.env.STORAGE_BLOB_ENDPOINT);
  const results = useBlobStorage ? getBackend().results : null;
  const result = useBlobStorage
    ? await findReconstructionResult(results, resultId)
    : await findLocalReconstructionResult(resultId);
  if (!result) throw new ApiError(404, "The exposure reconstruction result was not found.");
  await assertReconstructionAccess(result, actor);
  const latest = useBlobStorage ? await findReconstructionResult(results, result.submissionId ?? result.treatyId)
    : await findLocalReconstructionResult(result.submissionId ?? result.treatyId);
  if (latest?.resultId !== result.resultId) throw new ApiError(409, "The findings changed. Refresh before recording a decision.");
  const { reviewConfig, ...reviewed } = await reconstructionReview(result);
  let resolutions = [];
  let heldBack = [];
  let updated;
  let livePricingHandoff;
  try {
    if (confirm) updated = confirmExposureBasis({ result: reviewed, input, actor: auditActor });
    else ({ resolutions, updated, heldBack } = reviewReconstructionFindings({
      result: reviewed, findingIds: findingId ? [findingId] : input.findingIds,
      action: input.action, comment: input.comment, actor: auditActor, bulk: !findingId,
      maximumGrowthPct: reviewConfig.bulkNoteMaxGrowthPct,
    }));
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new ApiError(400, error.message);
  }

  if (confirm) {
    const pricingRequest = process.env.DATA_PROVIDER === "cosmos"
      ? await (await getCosmosWorkflow()).pricingRequest(updated)
      : buildTechnicalPricingRequest(updated);
    validateContract("technical-pricing-request", pricingRequest);
    const pricingBlobName =
      `technical-pricing/${updated.treatyId}/${pricingRequest.requestId}.json`;
    const pricingEvent = {
      eventId: `event-${randomUUID()}`,
      eventType: "pricing_handoff_published",
      occurredAt: pricingRequest.createdAt,
      treatyId: updated.treatyId,
      requestId: updated.requestId,
      findingId: null,
      agent: {
        name: "Treaty Orchestrator",
        version: "1.0.0",
      },
      details: {
        technicalPricingRequestId: pricingRequest.requestId,
        blobName: pricingBlobName,
        nextAgent: "technical-pricing",
      },
    };
    validateContract("reconstruction-audit-event", pricingEvent);
    updated = {
      ...updated,
      pricingHandoffRef: pricingBlobName,
      auditEvents: [...updated.auditEvents, pricingEvent],
    };
    livePricingHandoff = { pricingRequest, pricingBlobName };
  }
  if (updated.resultId !== result.resultId) await saveReconstructionReview(updated, resolutions, results);
  if (livePricingHandoff) {
    const { pricingRequest, pricingBlobName } = livePricingHandoff;
    if (results) await persistPricingRequestArtifact(results, pricingRequest, pricingBlobName);
    else await persistLocalReconstructionDocument(pricingRequest);
    if (process.env.DATA_PROVIDER === "json") {
      await materializeJsonPricingRequest(pricingRequest, results, useBlobStorage);
    } else {
      await publishLiveStage(pricingRequest, "technical-pricing", pricingBlobName);
    }
  }
  if (updated.submissionId) {
    publishSubmissionEvent(updated.submissionId, {
      stage:
        updated.status === "READY_FOR_PRICING"
          ? "ready_for_pricing"
          : "awaiting_underwriter_review",
      status: "complete",
      message:
        updated.status === "READY_FOR_PRICING"
          ? "Exposure reconstruction approved and ready for Technical Pricing"
          : `${updated.summary.openEscalationCount} exposure escalations remain open`,
      resultId: updated.resultId,
    });
  }
  if (confirm || resolutions.length) await publishGovernanceEvent(
    createAuditEvent({
      treatyId: updated.treatyId,
      correlationId:
        updated.correlationId ??
        `${updated.treatyId}:exposure-reconstruction`,
      type: "ExposureEscalationResolved",
      actor: governanceActor(actor),
      payload: {
        authenticatedActor: auditActor,
        runId: updated.submissionId ?? updated.requestId,
        findingIds: resolutions.map(item => item.findingId),
        underwriterAction: confirm ? "EXPOSURE_BASIS_CONFIRMED" : input.action,
        reason: confirm ? input.reason : input.comment,
      },
      inputs: [
        { ref: result.resultId, hash: hashCanonicalJson(result) },
      ],
      outputs: [
        { ref: updated.resultId, hash: hashCanonicalJson(updated) },
      ],
    }),
  );
  const responseResult = { ...updated, reviewConfig };
  sendJson(response, 200, !findingId && !confirm ? { result: responseResult, heldBack } : responseResult);
}

async function handleGetTechnicalPricingResult(request, response, referenceId) {
  const actor = parseActor(request);
  const useBlobStorage = Boolean(process.env.STORAGE_BLOB_ENDPOINT);
  const results = useBlobStorage ? getBackend().results : null;
  let result = useBlobStorage
    ? await findTechnicalPricingResult(getBackend().results, referenceId)
    : await findLocalDocument(referenceId, "TechnicalPricingResult");
  if (!result && process.env.DATA_PROVIDER === "json") {
    const pricingRequest = useBlobStorage
      ? await findTechnicalPricingRequest(results, referenceId)
      : await findLocalDocument(referenceId, "TechnicalPricingRequest");
    if (pricingRequest) {
      result = await materializeJsonPricingRequest(
        pricingRequest,
        results,
        useBlobStorage,
      );
    }
  }
  if (!result && process.env.DATA_PROVIDER === "cosmos" && results) {
    result = await resumePendingPricingResult(results, referenceId);
  }
  if (!result) {
    if (await sendPendingStage(response, referenceId, actor, "technical-pricing")) return;
    throw new ApiError(404, "No technical pricing result was found.");
  }
  if (result.status === "BLOCKED_PRECONDITION" &&
      process.env.DATA_PROVIDER === "cosmos" && results) {
    const workflow = await getCosmosWorkflow();
    const programme = await workflow.programme({ treatyId: result.treatyId });
    const rerun = await workflow.document(
      programme, biAdjustmentRequestId(result.resultId), "TechnicalPricingRequest", true,
    );
    if (rerun) {
      const completed = await findTechnicalPricingResult(results, rerun.requestId);
      if (completed) {
        result = completed;
      } else {
        await dispatchBiPricingRequest(results, rerun);
        sendJson(response, 202, { status: "QUEUED", requestId: rerun.requestId });
        return;
      }
    }
  }
  validateContract("technical-pricing-result", result);
  await reconcileSavedPricingProvenance(result.treatyId);
  await ensureGovernedResult({
    treatyId: result.treatyId,
    correlationId: result.correlationId,
    eventId: `governance-pricing-${result.resultId}`,
    type: "PricingCompleted",
    actor: {
      type: "agent",
      agent: "technical-pricing",
      version: result.provenance.agentVersion,
      autonomyLevel: "L2",
    },
    agent: "technical-pricing",
    payload: {
      resultId: result.resultId,
      programmeAdequacy: result.programme?.adequacyRatio,
      llmNumericOutput: false,
    },
    versions: {
      PricingEngine: result.engineVersion,
      PricingAssumptions: result.assumptionsVersion,
    },
    catModels: result.catModels,
    document: result,
    reference: result.resultId,
  });
  const defaults = await programmeParticipationDefaults(result);
  sendJson(response, 200, { ...result, participationDefaults: defaults });
}

async function programmeParticipationDefaults(result) {
  if (result.programmeParticipation) return {
    ourLinePct: result.programmeParticipation.ourLinePct, placementRole: result.programmeParticipation.placementRole,
  };
  const template = process.env.DATA_PROVIDER === "cosmos"
    ? await (await getCosmosWorkflow()).template(await (await getCosmosWorkflow()).programme({ treatyId: result.treatyId }), "TermsDraftingRequest")
    : await findLocalSeedDocument(`tdr-${result.treatyId}-v1`, "TermsDraftingRequest");
  return { ourLinePct: template?.ourProposedWrittenLinePct ?? authorityMatrix.participationDefaults.ourLinePct,
    placementRole: authorityMatrix.participationDefaults.placementRole };
}

async function handleProgrammeParticipation(request, response, resultId) {
  const user = requireBindRole(request, "Underwriter");
  const input = await readJsonBody(request);
  const results = process.env.STORAGE_BLOB_ENDPOINT ? getBackend().results : null;
  const result = results ? await findTechnicalPricingResult(results, resultId) : await findLocalDocument(resultId, "TechnicalPricingResult");
  if (!result) throw new BindError(404, "The pricing result was not found.");
  const latest = results ? await findTechnicalPricingResult(results, result.requestId) : await findLocalDocument(result.requestId, "TechnicalPricingResult");
  if (latest && latest.resultId !== resultId) throw new BindError(409, "Pricing changed. Refresh before saving our line.");
  if (result.termsDraftingRequestRef) {
    const defaults = await programmeParticipationDefaults(result);
    if (input.ourLinePct !== defaults.ourLinePct || input.placementRole !== defaults.placementRole) {
      throw new BindError(409, "Programme participation is locked once Terms Drafting starts. Reprice to change the line.");
    }
  }
  let saved;
  try { saved = recordProgrammeParticipation({ result, input, actor: user }); }
  catch (error) { if (!(error instanceof TypeError)) throw error; throw new BindError(400, error.message); }
  if (!saved.unchanged) {
    validateContract("technical-pricing-result", saved.updated);
    const name = `technical-pricing/${result.treatyId}/results/${saved.updated.resultVersion}-${saved.updated.resultId}.json`;
    if (results) await uploadJson(results, name, saved.updated, { conditions: { ifNoneMatch: "*" } });
    else await persistLocalReconstructionDocument(saved.updated);
    if (process.env.DATA_PROVIDER === "cosmos") await (await getCosmosWorkflow()).save(saved.updated, "technical-pricing-result");
    const source = results ? await findTechnicalPricingRequest(results, result.requestId) : await findLocalDocument(result.requestId, "TechnicalPricingRequest");
    if (results) await Promise.all([
      persistPricingPointer(results, result.treatyId, saved.updated, name),
      persistPricingPointer(results, source?.submissionId, saved.updated, name),
      persistPricingPointer(results, saved.updated.requestId, saved.updated, name),
    ]);
  }
  const eventId = `participation-${saved.updated.resultId}`;
  const { worker } = await getGovernanceRuntime();
  await worker.load(result.treatyId);
  const outputHash = hashCanonicalJson(saved.updated);
  const knownHash = worker.engines.get(result.treatyId).outputs[saved.updated.resultId];
  if (knownHash !== undefined && knownHash !== outputHash) {
    throw new PricingProvenanceError("The saved participation conflicts with its producing hash; the governance hold remains.");
  }
  if (!worker.state(result.treatyId).checkpoint.processedEventIds.includes(eventId)) {
    const participation = saved.updated.programmeParticipation;
    await publishGovernanceEvent(createAuditEvent({
      eventId, treatyId: result.treatyId,
      correlationId: result.correlationId, type: "ProgrammeParticipationRecorded",
      actor: { type: "user", userId: participation.decidedBy.userId },
      payload: { participation, authenticatedActor: participation.decidedBy },
      outputs: [{ ref: saved.updated.resultId, hash: outputHash }],
    }));
  }
  sendJson(response, 200, saved.updated);
}

export async function resumePendingPricingResult(results, referenceId, publish = publishLiveStage) {
  let pricingRequest = await findTechnicalPricingRequest(results, referenceId);
  if (!pricingRequest) {
    const confirmed = await findReconstructionResult(results, referenceId);
    if (!confirmed?.exposureBasis || confirmed.status !== "READY_FOR_PRICING") return null;
    pricingRequest = await (await getCosmosWorkflow()).pricingRequest(confirmed);
    await persistPricingRequestArtifact(results, pricingRequest,
      `technical-pricing/${confirmed.treatyId}/${pricingRequest.requestId}.json`);
  }
  let blocked;
  try {
    await publish(pricingRequest, "technical-pricing",
      `technical-pricing/${pricingRequest.treatyId}/${pricingRequest.requestId}.json`);
  } catch (error) {
    if (!(error instanceof WorkflowReferenceError)) throw error;
    blocked = error;
  }
  // The worker can persist a blocked result while the initial result scan is in flight.
  const result = await findTechnicalPricingResult(results, referenceId);
  if (!result && blocked) throw blocked;
  return result;
}

async function persistPricingRequestArtifact(results, pricingRequest, blobName) {
  try {
    await uploadJson(results, blobName, pricingRequest, { conditions: { ifNoneMatch: "*" } });
  } catch (error) {
    if (error.statusCode !== 409 && error.statusCode !== 412) throw error;
    const stored = await downloadJson(results, blobName);
    if (hashCanonicalJson(stored) !== hashCanonicalJson(pricingRequest)) {
      throw new ApiError(409, "The immutable approved pricing request differs from its stored artifact.");
    }
  }
}

async function dispatchBiPricingRequest(results, pricingRequest) {
  await assertGovernanceCanProceed(pricingRequest.treatyId);
  const blobName = `technical-pricing/${pricingRequest.treatyId}/${pricingRequest.requestId}.json`;
  await persistPricingRequestArtifact(results, pricingRequest, blobName);
  const approval = pricingRequest.escalationResolutions.at(-1);
  await ensureGovernedResult({
    treatyId: pricingRequest.treatyId,
    correlationId: pricingRequest.correlationId,
    eventId: `bi-approved-${pricingRequest.requestId}`,
    type: "PricingBiAdjustmentApproved",
    actor: governanceActor({ userId: approval.resolvedBy }),
    payload: {
      underwriterAction: approval.underwriterAction,
      reason: approval.note,
      approvedAt: approval.resolvedAt,
      requiredRole: "Underwriter",
      adjustment: pricingRequest.adjustmentsFromExposureReconstruction.vendorBBiGrossUp,
    },
    document: pricingRequest,
    reference: pricingRequest.requestId,
  });
  await publishLiveStage(pricingRequest, "technical-pricing", blobName);
}

async function handlePricingBiAdjustment(request, response, resultId) {
  const actor = parseActor(request);
  if (process.env.DATA_PROVIDER !== "cosmos" || !process.env.STORAGE_BLOB_ENDPOINT) {
    throw new ApiError(409, "BI adjustment review requires the live Cosmos pricing workflow.");
  }
  const results = getBackend().results;
  const result = await findTechnicalPricingResult(results, resultId);
  if (!result || result.resultId !== resultId) throw new ApiError(404, "The pricing result was not found.");
  const sourceRequest = await findTechnicalPricingRequest(results, result.requestId);
  if (!sourceRequest) throw new ApiError(409, "The source pricing request is missing.");
  const latest = await findTechnicalPricingResult(results, sourceRequest.submissionId);
  if (!latest || latest.resultId !== resultId) {
    throw new ApiError(409, "This pricing result is no longer current. Refresh pricing.");
  }
  const workflow = await getCosmosWorkflow();
  const programme = await workflow.programme({ treatyId: result.treatyId });
  const model = await workflow.document(programme, sourceRequest.catModelResultsRef, "CatModelResults");
  const context = { result, sourceRequest, model };
  if (request.method === "GET") {
    await assertGovernanceCanProceed(result.treatyId, request);
    sendJson(response, 200, biAdjustmentReview(context));
    return;
  }
  await assertGovernanceCanProceed(result.treatyId, request);
  const approved = await saveBiAdjustmentRequest(
    workflow, programme, context, await readJsonBody(request), actor,
  );
  await dispatchBiPricingRequest(results, approved);
  publishSubmissionEvent(sourceRequest.submissionId, {
    stage: "technical_pricing", status: "active",
    message: "BI adjustment approved; technical pricing rerun queued.",
    requestId: approved.requestId,
  });
  sendJson(response, 202, { status: "QUEUED", requestId: approved.requestId });
}

async function handlePricingLayerDecision(
  request,
  response,
  resultId,
  layerName,
) {
  const identity = requireBindRole(request, "Underwriter");
  const sessionActor = parseActor(request);
  const actor = { ...identity, email: identity.upn };
  const input = await readJsonBody(request);
  const useBlobStorage = Boolean(process.env.STORAGE_BLOB_ENDPOINT);
  const results = useBlobStorage ? getBackend().results : null;
  let result = useBlobStorage
    ? await findTechnicalPricingResult(results, resultId)
    : await findLocalDocument(resultId, "TechnicalPricingResult");
  if (!result) throw new ApiError(404, "The technical pricing result was not found.");
  if (!input.programmeParticipation && !result.programmeParticipation) {
    throw new BindError(400, "Confirm our programme line and Lead/Follow with the pricing decision.");
  }
  const sourcePricingRequest = useBlobStorage
    ? await findTechnicalPricingRequest(results, result.requestId)
    : await findLocalDocument(result.requestId, "TechnicalPricingRequest");
  const submissionId = sourcePricingRequest?.submissionId;
  if (useBlobStorage && submissionId) {
    const draft = await tryDownloadJson(getBackend().submissions, draftBlobName(submissionId));
    if (!draft || !canAccessSubmission(draft, sessionActor)) throw new ApiError(404, "The technical pricing result was not found.");
  }
  const latest = useBlobStorage
    ? await findTechnicalPricingResult(results, submissionId ?? result.treatyId)
    : await findLocalDocument(result.requestId, "TechnicalPricingResult");
  if (latest && latest.resultId !== result.resultId) {
    let retry;
    try { retry = recordLayerDecision({ result: latest, layerName, decision: input, actor }); }
    catch (error) {
      if (!(error instanceof TypeError)) throw error;
      throw new ApiError(409, "Pricing decisions changed. Refresh before confirming a rate.");
    }
    if (!retry.unchanged) throw new ApiError(409, "Pricing decisions changed. Refresh before confirming a rate.");
    result = latest;
  }
  await assertGovernanceCanProceed(result.treatyId, request);

  let updated;
  let complete;
  let termsReady;
  let unchanged;
  let liveTermsHandoff;
  let termsHandoff;
  try {
    ({ updated, complete, termsReady, unchanged } = recordLayerDecision({
      result,
      layerName,
      decision: input,
      actor,
    }));
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new ApiError(400, error.message);
  }

  if (termsReady) {
    const seedTermsTemplate = process.env.DATA_PROVIDER === "cosmos" ? null : await findLocalSeedDocument(
      `tdr-${updated.treatyId}-v1`,
      "TermsDraftingRequest",
    );
    const termsTemplate = seedTermsTemplate
      ? {
          ...seedTermsTemplate,
          submissionId:
            submissionId ??
            seedTermsTemplate.submissionId,
        }
      : {
          submissionId,
        };
    const termsRequest = process.env.DATA_PROVIDER === "cosmos"
      ? await (await getCosmosWorkflow()).termsRequest(updated, submissionId)
      : buildTermsDraftingRequest(updated, updated.underwriterDecision.layers.at(-1).decidedAt, termsTemplate ?? {});
    termsRequest.createdAt = updated.underwriterDecision.layers.at(-1).decidedAt;
    validateContract("terms-drafting-request", termsRequest);
    const termsBlobName =
      `terms-drafting/${updated.treatyId}/${termsRequest.requestId}.json`;
    termsHandoff = { termsRequest, termsBlobName };
    if (!updated.termsDraftingRequestRef) updated = {
      ...updated,
      termsDraftingRequestRef: termsBlobName,
      auditEvents: [
        ...updated.auditEvents,
        termsDraftingAuditEvent(updated, termsRequest),
      ],
    };
    if (process.env.DATA_PROVIDER === "cosmos") {
      liveTermsHandoff = { termsRequest, termsBlobName };
    }
  }
  validateContract("technical-pricing-result", updated);
  const resultBlobName =
    `technical-pricing/${updated.treatyId}/results/` +
    `${updated.resultVersion}-${updated.resultId}.json`;
  const reuseSavedDecision = stored => {
    let retry;
    try { retry = recordLayerDecision({ result: stored, layerName, decision: input, actor }); }
    catch (error) {
      if (!(error instanceof TypeError)) throw error;
      throw new ApiError(409, "Pricing decisions changed. Refresh before confirming a rate.");
    }
    if (!retry.unchanged) throw new ApiError(409, "Pricing decisions changed. Refresh before confirming a rate.");
    updated = stored;
    unchanged = true;
  };
  if (!unchanged && useBlobStorage) {
    try {
      await uploadJson(results, resultBlobName, updated, { conditions: { ifNoneMatch: "*" } });
    } catch (error) {
      if (![409, 412].includes(error.statusCode)) throw error;
      reuseSavedDecision(await downloadJson(results, resultBlobName));
    }
  } else if (!unchanged) {
    try { await persistLocalReconstructionDocument(updated); }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      reuseSavedDecision(await findLocalDocument(updated.resultId, "TechnicalPricingResult"));
    }
  }
  if (process.env.DATA_PROVIDER === "cosmos") {
    await (await getCosmosWorkflow()).save(updated, "technical-pricing-result");
  }
  await captureStageReview(updated, { identity: actor,
    eventIds: updated.auditEvents.filter(event => !result.auditEvents.some(prior => prior.eventId === event.eventId)).map(event => event.eventId) });
  if (useBlobStorage) {
    await Promise.all([
      persistPricingPointer(results, updated.treatyId, updated, resultBlobName),
      persistPricingPointer(results, submissionId, updated, resultBlobName),
      persistPricingPointer(results, updated.requestId, updated, resultBlobName),
    ]);
  }
  if (termsHandoff) {
    termsHandoff.termsRequest.createdAt = updated.underwriterDecision.layers.at(-1).decidedAt;
    if (useBlobStorage) {
      await persistPricingRequestArtifact(results, termsHandoff.termsRequest, termsHandoff.termsBlobName);
    } else if (!await findLocalDocument(termsHandoff.termsRequest.id, "TermsDraftingRequest")) {
      await persistLocalReconstructionDocument(termsHandoff.termsRequest);
    }
    if (process.env.DATA_PROVIDER === "json") {
      const existing = await loadTermsDraft(termsHandoff.termsRequest.requestId, results);
      if (!existing) await materializeJsonTermsRequest(termsHandoff.termsRequest, results);
    }
  }
  if (liveTermsHandoff) {
    await publishLiveStage(liveTermsHandoff.termsRequest, "terms-drafting", liveTermsHandoff.termsBlobName);
  }
  if (submissionId) {
    publishSubmissionEvent(submissionId, {
      stage: termsReady ? "terms_drafting" : "technical_pricing_review",
      status: "complete",
      message: termsReady
        ? complete ? "All quoted rates confirmed; Terms Drafting requested" : "Quoted rates referred for senior underwriter approval"
        : `${updated.underwriterDecision.layers.length} of ${updated.layers.length} layer decisions recorded`,
      resultId: updated.resultId,
    });
  }
  const decidedLayer = updated.layers.find((layer) => layer.layer === layerName);
  const recordedDecision = updated.underwriterDecision.layers.find(
    (decision) => decision.layer === layerName,
  );
  const decisionEvents = updated.auditEvents.filter(event =>
    ["PricingDecisionRecorded", "PricingEscalated"].includes(event.eventType) &&
    event.details.layer === layerName && event.occurredAt === recordedDecision.decidedAt);
  for (const event of decisionEvents) {
    await ensureGovernedResult({
      eventId: event.eventId, treatyId: updated.treatyId, correlationId: updated.correlationId,
      type: event.eventType, actor: governanceActor(actor),
      payload: { ...event.details, user: recordedDecision.decidedBy, timestamp: recordedDecision.decidedAt,
        valueIds: await quotedPricingValueIds(updated, layerName) },
      document: event, reference: event.eventId,
    });
  }
  if (!unchanged) await publishGovernanceEvent(
    createAuditEvent({
      treatyId: updated.treatyId,
      correlationId: updated.correlationId,
      type: "LayerDecisionRecorded",
      actor: governanceActor(sessionActor),
      payload: {
        runId: submissionId ?? updated.requestId,
        actor,
        layer: layerName,
        underwriterAction: recordedDecision.action,
        reason: recordedDecision.reason,
        agreedRateOnLine: recordedDecision?.agreedRateOnLine,
        technicalRateOnLine: decidedLayer?.technicalRateOnLine,
      },
      inputs: [
        { ref: result.resultId, hash: hashCanonicalJson(result) },
      ],
      outputs: [
        { ref: updated.resultId, hash: hashCanonicalJson(updated) },
      ],
    }),
  );
  sendJson(response, 200, updated);
}

async function bindRepository(results) {
  validateContract("delegated-authority-matrix", authorityMatrix);
  return new BindRepository({
    container: process.env.DATA_PROVIDER === "cosmos" ? (await getCosmosWorkflow()).container : null,
    blobs: process.env.DATA_PROVIDER === "cosmos" ? null : results,
    directory: process.env.DATA_RUNS_DIR ?? join("data", "runs"),
  });
}

async function quotedPricingValueIds(pricing, layerName = null) {
  const context = await captureStageReview(pricing);
  return captureArtifactValues(context).filter(value =>
    /^\/(?:underwriterDecision\/layers\/\d+\/(?:quotedRol|quotedPremium|adequacy)|layers\/\d+\/technicalRateOnLine)$/.test(value.path) &&
    (!layerName || value.label.startsWith(`${layerName} `))).map(value => value.valueId);
}

function bindAudit(state, type, user, payload = {}) {
  const timestamp = new Date().toISOString();
  return createAuditEvent({
    eventId: `${state.id}-r${state.revision}-${type}`,
    treatyId: state.treatyId, correlationId: state.currentDraft.correlationId,
    type, actor: { type: "user", userId: user.userId }, timestamp,
    payload: { actor: user, requestedBy: state.requestedBy, requestedAt: state.requestedAt,
      approvedBy: state.decision?.action === "APPROVE" ? state.decision.decidedBy : null,
      pricingDecisions: state.currentDraft.layers.map(layer => ({ layer: layer.layer,
        decision: layer.underwriterAction, reason: layer.reason, quotedRol: layer.agreedRateOnLine,
        technicalRol: layer.technicalRateOnLine })),
      ...payload, userUpn: user.upn, role: user.roles.includes("SeniorUnderwriter") ? "SeniorUnderwriter" : "Underwriter",
      time: timestamp, termsHash: payload.termsHash ?? state.firmOrder?.termsHash ?? state.approvedTermsHash ?? hashCanonicalJson(state.currentDraft) },
  });
}

async function flushBindAudit(state) {
  const { worker } = await getGovernanceRuntime();
  await worker.load(state.treatyId);
  const context = await stageReviewContext(state.currentDraft);
  for (const event of state.auditEvents) {
    if (!worker.state(state.treatyId).checkpoint.processedEventIds.includes(event.eventId)) {
      await publishGovernanceEvent({ ...event, payload: { ...event.payload, runId: context.runId } });
    }
  }
}

async function termsMutation(draft, results, user, events = []) {
  const repository = await bindRepository(results);
  const saved = await repository.readState(bindStateId(draft.requestId), draft.partitionKey);
  if (saved?.document.status === "BOUND") throw new BindError(403, "Bound pricing and terms are read-only. An administrator must reset this demo treaty first.");
  if (saved?.document.outlookDraft?.pending) throw new BindError(409, "An Outlook draft is being created or its outcome is unconfirmed. Check Outlook before changing terms.");
  if (saved && saved.document.currentDraft.id !== draft.id) throw new BindError(409, "The contract changed. Refresh before editing.");
  return { repository, saved, state: saved?.document ?? initialBindState(draft), user, events };
}

async function commitTermsMutation(draft, mutation) {
  const { repository, saved, state, user, events } = mutation;
  const next = { ...state, revision: state.revision + 1, currentDraft: draft,
    status: "DRAFT", requestedBy: null, requestedAt: null, boundSnapshot: null, approvedSnapshot: null,
    approvedTermsHash: null, quoteRelease: null, firmOrder: null, outlookDraft: null,
    currentApprovalId: null, decision: null, reapprovalRequired: false };
  let approval = null;
  if (state.status === "PENDING_FOUR_EYES" && state.currentApprovalId) {
    const previous = await repository.readApproval(state.currentApprovalId, draft.partitionKey);
    if (!previous || previous.status !== "PENDING") throw new BindError(409, "The pending approval changed. Refresh before editing.");
    approval = { ...previous, status: "VOID", voidReason: "TERMS_CHANGED" };
    next.auditEvents = [...next.auditEvents, bindAudit(next, "FourEyesVoided", user, {
      approvalId: approval.id, reason: "Terms changed after the quote approval request.", requestedBy: previous.requestedBy,
    })];
  }
  next.auditEvents = [...next.auditEvents, ...events.map(event => bindAudit(next, event.type, user, event.payload))];
  await repository.commit(next, saved?.etag ?? null, approval);
  await flushBindAudit(next);
}

export async function loadTermsDraft(referenceId, results) {
  const draft = results ? await findTermsDraft(results, referenceId) : await findLocalDocument(referenceId, "TermsDraft");
  if (
    !draft ||
    typeof draft.requestId !== "string" ||
    draft.requestId === referenceId
  ) {
    if (!draft) return draft;
    const saved = await (await bindRepository(results)).readState(bindStateId(draft.requestId), draft.partitionKey);
    return saved?.document.currentDraft ?? draft;
  }
  const requestDraft = results ? await findTermsDraft(results, draft.requestId) : await findLocalDocument(draft.requestId, "TermsDraft");
  const latest = requestDraft &&
    requestDraft.draftVersion.localeCompare(draft.draftVersion, "en", { numeric: true }) > 0
    ? requestDraft : draft;
  const saved = await (await bindRepository(results)).readState(bindStateId(latest.requestId), latest.partitionKey);
  return saved?.document.currentDraft ?? latest;
}

export async function persistTermsDraft(draft, results, submissionId, mutation) {
  const evidence = { identity: mutation?.user,
    eventIds: mutation ? draft.auditEvents.filter(event =>
      !mutation.state.currentDraft.auditEvents.some(prior => prior.eventId === event.eventId)).map(event => event.eventId) : [] };
  if (mutation) await commitTermsMutation(draft, mutation);
  if (process.env.DATA_PROVIDER === "cosmos") {
    await (await getCosmosWorkflow()).save(draft, "terms-draft");
  }
  if (!results) {
    await persistLocalReconstructionDocument(draft);
    await captureStageReview(draft, evidence);
    return;
  }
  const resolvedSubmissionId =
    submissionId ??
    (await findTermsDraftingRequest(results, draft.requestId))?.submissionId;
  const blobName =
    `terms-drafting/${draft.treatyId}/drafts/` +
    `${draft.draftVersion.replace(".", "-")}-${draft.id}.json`;
  await uploadJson(results, blobName, draft, {
    conditions: { ifNoneMatch: "*" },
  });
  await Promise.all([
    persistTermsPointer(results, draft.treatyId, draft, blobName),
    persistTermsPointer(results, resolvedSubmissionId, draft, blobName),
    persistTermsPointer(results, draft.id, draft, blobName),
    persistTermsPointer(results, draft.requestId, draft, blobName),
  ]);
  await captureStageReview(draft, evidence);
}

async function materializeJsonTermsRequest(termsRequest, results) {
  if (results) {
    const existing = await findTermsDraft(
      results,
      termsRequest.requestId,
    );
    if (existing) return existing;
  }
  const expected = await findLocalSeedDocument(
    `td-${termsRequest.treatyId}-v1`,
    "TermsDraft",
  );
  if (!expected) {
    throw new ApiError(
      500,
      "The JSON demo provider is missing its Terms Drafting oracle.",
    );
  }
  const draft = materializeTermsDraft(
    termsRequest,
    expected,
    hashCanonicalJson(termsRequest),
  );
  validateContract("terms-draft", draft);
  await persistTermsDraft(draft, results, termsRequest.submissionId);
  return draft;
}

async function handleGetTermsDraft(request, response, referenceId) {
  const actor = parseActor(request);
  const results = process.env.STORAGE_BLOB_ENDPOINT
    ? getBackend().results
    : null;
  let draft = await loadTermsDraft(referenceId, results);
  let termsMessageId;
  if (!draft && process.env.DATA_PROVIDER === "json") {
    const termsRequest = results
      ? await findTermsDraftingRequestForReference(results, referenceId)
      : await findLocalDocument(referenceId, "TermsDraftingRequest");
    if (termsRequest) {
      draft = await materializeJsonTermsRequest(termsRequest, results);
    }
  }
  if (!draft && process.env.DATA_PROVIDER === "cosmos" && results) {
    const termsRequest = await findTermsDraftingRequestForReference(results, referenceId);
    if (termsRequest) {
      termsMessageId = await publishLiveStage(termsRequest, "terms-drafting",
        `terms-drafting/${termsRequest.treatyId}/${termsRequest.requestId}.json`);
    }
  }
  if (!draft) {
    if (await sendPendingStage(response, referenceId, actor, "terms-drafting", termsMessageId)) return;
    throw new ApiError(404, "No terms draft was found.");
  }
  validateContract("terms-draft", draft);
  await ensureGovernedResult({
    treatyId: draft.treatyId,
    correlationId: draft.correlationId,
    eventId: `governance-terms-${draft.id}`,
    type: "TermsDraftCreated",
    actor: {
      type: "agent",
      agent: "terms-drafting",
      version: draft.provenance.agentVersion,
      autonomyLevel: "L3",
    },
    agent: "terms-drafting",
    payload: {
      draftId: draft.id,
      status: draft.status,
      llmClauseWordingChanged: false,
    },
    versions: {
      ClauseLibrary: draft.clauseLibraryVersion,
      DraftingRules: draft.draftingRulesVersion,
    },
    document: draft,
    reference: draft.id,
  });
  sendJson(response, 200, draft);
}

async function handleResolveTermsEscalation(
  request,
  response,
  draftId,
  requestedEscalationKey,
) {
  const identity = authenticatedBindUser(request);
  const input = await readJsonBody(request);
  const results = process.env.STORAGE_BLOB_ENDPOINT
    ? getBackend().results
    : null;
  const draft = await loadTermsDraft(draftId, results);
  if (!draft) throw new ApiError(404, "The terms draft was not found.");
  const escalation = draft.escalations.find(item => [
    item.rule, item.layer ?? "", item.clauseId ?? "", item.parameter ?? "",
  ].join(":") === requestedEscalationKey);
  if (!escalation) throw new BindError(404, "The terms referral was not found.");
  if (escalation.rule === "rate_below_technical_authority") {
    throw new BindError(403, "Senior authority decisions must use the assigned four-eyes bind request.");
  }
  const legal = escalation.rule === "non_standard_clause" || /legal/i.test(escalation.requiredAction ?? "");
  if (legal && (identity.roles.includes("SeniorUnderwriter") || !identity.roles.includes("GroupLegal"))) {
    throw new BindError(403, "Only existing GroupLegal authority may approve a Legal referral. A SeniorUnderwriter cannot do so.");
  }
  if (!legal) throw new BindError(409, "Underwriter wording sign-off is recorded by Approve to bind, not a manual approval.");
  const actor = { ...identity, email: identity.upn, role: "GroupLegal" };
  const mutation = await termsMutation(draft, results, identity);
  await assertGovernanceCanProceed(draft.treatyId);
  const library = await findClauseLibrary(
    results,
    draft.provenance.clauseLibraryId,
    draft.treatyId,
  );
  if (!library) throw new ApiError(409, "The approved clause library was not found.");
  let updated;
  try {
    ({ updated } = resolveTermsEscalation({
      draft,
      escalationKey: requestedEscalationKey,
      input,
      actor,
      clauseLibrary: library,
    }));
  } catch (error) {
    throw new ApiError(409, error.message);
  }
  validateContract("terms-draft", updated);
  await persistTermsDraft(updated, results, undefined, mutation);
  const resolvedEscalation = draft.escalations.find(
    (escalation) => [
      escalation.rule,
      escalation.layer ?? "",
      escalation.clauseId ?? "",
      escalation.parameter ?? "",
    ].join(":") === requestedEscalationKey,
  );
  await publishGovernanceEvent(
    createAuditEvent({
      treatyId: updated.treatyId,
      correlationId: updated.correlationId,
      type: "TermsEscalationResolved",
      actor: governanceActor(actor),
      payload: {
        escalationKey: requestedEscalationKey,
        underwriterAction: input.action,
        reason: input.reason,
        requiredRole:
          resolvedEscalation?.rule === "rate_below_technical_authority"
            ? "SeniorUnderwriter"
            : undefined,
      },
      inputs: [{ ref: draft.id, hash: hashCanonicalJson(draft) }],
      outputs: [{ ref: updated.id, hash: hashCanonicalJson(updated) }],
    }),
  );
  sendJson(response, 200, updated);
}

async function handleEditTermsDraft(request, response, draftId) {
  const identity = requireBindRole(request, "Underwriter");
  const sessionActor = termsActor(parseActor(request));
  const actor = { ...sessionActor, ...reconstructionAuditActor(request, sessionActor) };
  const input = await readJsonBody(request);
  if (!input || typeof input !== "object" || Array.isArray(input) ||
    Object.keys(input).some(key => !["clauses", "subjectivities", "contractFields", "reason"].includes(key))) {
    throw new ApiError(400, "Only contract wording and editable details may be changed here; pricing and approvals are protected.");
  }
  const results = process.env.STORAGE_BLOB_ENDPOINT
    ? getBackend().results
    : null;
  const draft = await loadTermsDraft(draftId, results);
  if (!draft) throw new ApiError(404, "The terms draft was not found.");
  if (draft.id !== draftId) throw new ApiError(409, "The draft has changed. Refresh before editing.");
  const mutation = await termsMutation(draft, results, identity);
  await assertGovernanceCanProceed(draft.treatyId);
  let updated;
  try {
    ({ updated } = editTermsDraft({
      draft,
      clauses: input.clauses,
      subjectivities: input.subjectivities,
      contractFields: input.contractFields,
      reason: input.reason,
      actor,
    }));
  } catch (error) {
    throw new ApiError(400, error.message);
  }
  validateContract("terms-draft", updated);
  if (updated.contractFields?.inception || updated.contractFields?.expiry) {
    const sources = await contractPreviewSources(updated, results);
    const effective = buildContractPreview({ draft: updated, ...sources, organization });
    if (effective.schedule.inception && effective.schedule.expiry &&
      new Date(effective.schedule.expiry) <= new Date(effective.schedule.inception)) {
      throw new ApiError(400, "Expiry must be after inception.");
    }
  }
  await persistTermsDraft(updated, results, undefined, mutation);
  await publishGovernanceEvent(
    createAuditEvent({
      treatyId: updated.treatyId,
      correlationId: updated.correlationId,
      type: "TermsDraftEdited",
      actor: governanceActor(sessionActor),
      payload: {
        reason: input.reason,
        clauseCount: updated.clauses.length,
        subjectivityCount: updated.subjectivities.length,
        authenticatedActor: { userId: actor.userId, email: actor.email },
        contractFields: input.contractFields ?? {},
      },
      inputs: [{ ref: draft.id, hash: hashCanonicalJson(draft) }],
      outputs: [{ ref: updated.id, hash: hashCanonicalJson(updated) }],
    }),
  );
  sendJson(response, 200, updated);
}

async function handleSaveContractLetterhead(request, response, draftId) {
  requireBindRole(request, "Underwriter");
  const sessionActor = parseActor(request);
  const actor = reconstructionAuditActor(request, sessionActor);
  const input = await readJsonBody(request);
  if (typeof input?.reason !== "string" || !input.reason.trim()) {
    throw new ApiError(400, "A reason is required to change organisation letterhead defaults.");
  }
  const results = process.env.STORAGE_BLOB_ENDPOINT ? getBackend().results : null;
  const draft = await loadTermsDraft(draftId, results);
  if (!draft) throw new ApiError(404, "The terms draft was not found.");
  if (draft.id !== draftId) throw new ApiError(409, "The draft has changed. Refresh before updating defaults.");
  const sources = await contractPreviewSources(draft, results);
  const configuration = await loadContractLetterhead(organization, results, draft.provenance.timestamps.completedAt);
  const preview = buildContractPreview({ draft, ...sources, organization: configuration });
  let saved;
  try {
    saved = await saveContractLetterhead({ draft, letterhead: preview.letterhead, actor, reason: input.reason, results });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new ApiError(400, error.message);
  }
  sendJson(response, 200, { draftId: saved.draftId, savedAt: saved.savedAt });
}

async function handleReleaseTermsDraft(request, response, draftId) {
  requireBindRole(request, "Underwriter");
  throw new BindError(409, `Use Send quote to broker on contract ${draftId}; binding requires a recorded firm order.`);
}

async function handleGetTermsDocument(request, response, draftId) {
  parseActor(request);
  const results = process.env.STORAGE_BLOB_ENDPOINT
    ? getBackend().results
    : null;
  const draft = await loadTermsDraft(draftId, results);
  if (!draft?.documentId || !draft?.document?.fileName) {
    throw new ApiError(404, "No current Word document exists for this draft.");
  }
  let body;
  if (results) {
    const candidates = [
      `terms-drafting/${draft.treatyId}/documents/${draft.documentId}.docx`,
      `terms-drafting/${draft.treatyId}/documents/${draft.document.fileName}`,
    ];
    for (const name of candidates) {
      const blob = results.getBlobClient(name);
      if (await blob.exists()) {
        body = await blob.downloadToBuffer();
        break;
      }
    }
  } else {
    const runsDirectory = resolve(
      process.env.DATA_RUNS_DIR ?? join("data", "runs"),
    );
    const filePath = resolve(runsDirectory, draft.document.fileName);
    if (!filePath.startsWith(`${runsDirectory}${sep}`)) {
      throw new ApiError(400, "The terms document path is invalid.");
    }
    try {
      body = await readFile(filePath);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  if (!body) throw new ApiError(404, "The terms Word document was not found.");
  response.writeHead(200, {
    "Content-Type": contentTypeFor(draft.document.fileName),
    "Content-Length": body.length,
    "Content-Disposition":
      `attachment; filename="${draft.document.fileName.replaceAll('"', "")}"`,
    "X-Content-Type-Options": "nosniff",
  });
  response.end(body);
}

export async function contractPreviewSources(draft, results) {
  const termsId = draft.provenance.inputRefs.treatyTerms?.id;
  const rulesId = draft.provenance.draftingRulesId;
  const libraryId = draft.provenance.clauseLibraryId;
  if (process.env.DATA_PROVIDER === "cosmos") {
    const workflow = await getCosmosWorkflow();
    const context = await workflow.programme({ treatyId: draft.treatyId });
    const [terms, rules, library, request] = await Promise.all([
      termsId ? workflow.document(context, termsId, "TreatyTerms") : null,
      workflow.source(context, rulesId, "DraftingRules"),
      workflow.source(context, libraryId, "ClauseLibrary"),
      workflow.document(context, draft.requestId, "TermsDraftingRequest"),
    ]);
    return { terms, rules, library, request };
  }
  const local = async (id, type) => id
    ? await findLocalDocument(id, type) ?? await findLocalSeedDocument(id, type)
    : null;
  const [terms, rules, library, sourceRequest] = await Promise.all([
    local(termsId, "TreatyTerms"),
    local(rulesId, "DraftingRules"),
    findClauseLibrary(results, libraryId, draft.treatyId),
    results ? findTermsDraftingRequest(results, draft.requestId) : local(draft.requestId, "TermsDraftingRequest"),
  ]);
  return { terms, rules, library, request: sourceRequest };
}

function bindStateSummary(state) {
  return state ? { id: state.id, partitionKey: state.partitionKey, status: state.status, revision: state.revision,
    currentApprovalId: state.currentApprovalId, requestedBy: state.requestedBy, requestedAt: state.requestedAt,
    decision: state.decision, approvedTermsHash: state.approvedTermsHash, quoteRelease: state.quoteRelease,
    firmOrder: state.firmOrder ? { date: state.firmOrder.date, brokerReference: state.firmOrder.brokerReference,
      recordedBy: state.firmOrder.recordedBy, recordedAt: state.firmOrder.recordedAt,
      termsHash: state.firmOrder.termsHash } : null,
    boundBy: state.boundBy, boundAt: state.boundAt, reapprovalRequired: state.reapprovalRequired } : null;
}

function bindPreview(preview, state, approval, referrals = []) {
  if (state?.boundSnapshot) preview = state.boundSnapshot.preview;
  else if (state?.firmOrder) preview = state.firmOrder.snapshot.preview;
  const quoteApproved = ["QUOTE_APPROVED", "QUOTE_RELEASED", "FIRM_ORDER_RECEIVED", "BOUND"].includes(state?.status);
  const reviews = preview.reviews.map(item => state?.requestedBy && state.status !== "DRAFT" &&
    !referrals.some(referral => referral.key === item.key) &&
    (item.rule !== "rate_below_technical_authority" || quoteApproved)
    ? { ...item, open: false, status: "Approved" } : item);
  return {
    ...preview, approved: quoteApproved, binding: bindStateSummary(state),
    fourEyesApproved: approval?.status === "APPROVED" && state?.decision?.action === "APPROVE",
    reviews,
    deviations: preview.deviations.map(item => {
      const review = reviews.find(referral => item.type === `Escalation: ${referral.rule.replaceAll("_", " ")}` &&
        item.item === (referral.layer ?? referral.clauseId ?? referral.parameter ?? referral.rule));
      return review ? { ...item, status: review.status } : item;
    }),
  };
}

async function bindInputs(draft, results, { allowBlocked = false, state = null, approval = null } = {}) {
  const sources = await contractPreviewSources(draft, results);
  if (!sources.library) {
    throw new BindError(409, "The pinned clause library is required for contract review.");
  }
  const preview = {
    ...buildContractPreview({ draft, ...sources,
      organization: await loadContractLetterhead(organization, results, draft.provenance.timestamps.completedAt) }),
    broker: typeof sources.terms?.broker === "string" ? sources.terms.broker : sources.terms?.broker?.name ?? "",
  };
  const referrals = legalReferrals(draft, sources.library);
  let pricing = null;
  try {
    if (!sources.request?.technicalPricingResultId) {
      throw new BindError(409, "The confirmed pricing reference is required before binding.");
    }
    const original = results ? await findTechnicalPricingResult(results, sources.request.technicalPricingResultId)
      : await findLocalDocument(sources.request.technicalPricingResultId, "TechnicalPricingResult");
    if (!original) throw new BindError(409, "The confirmed pricing decision was not found. Return to pricing.");
    const latest = results ? await findTechnicalPricingResult(results, original.requestId)
      : await findLocalDocument(original.requestId, "TechnicalPricingResult");
    // Legacy request pointers can still reference the earlier, unconfirmed engine result.
    pricing = latest?.requestId === original.requestId && latest.resultVersion >= original.resultVersion ? latest : original;
    const participation = pricing.programmeParticipation;
    const metrics = participationMetrics(pricing.layers, pricing.underwriterDecision?.layers ?? [],
      participation?.ourLinePct ?? draft.ourProposedWrittenLinePct);
    if (preview.schedule.currency !== "EUR") {
      throw new BindError(409, "Delegated authority is configured in EUR. Binding requires an EUR contract; no currency conversion is configured.");
    }
    const document = { ...preview, ...(participation ? { participation } : {}) };
    const snapshot = participation ? bindSnapshot({ draft, pricing, preview: document, library: sources.library }) : null;
    if (snapshot) {
      const pinned = state?.approvedSnapshot ?? approval?.snapshot;
      if (pinned?.quoteTerms) snapshot.quoteTerms = pinned.quoteTerms;
      else if (!pinned) snapshot.quoteTerms = quoteDates(getNow());
    }
    return { ...sources, pricing, preview: document, metrics, referrals, participation, readinessError: null, snapshot };
  } catch (error) {
    if (!allowBlocked || !(error instanceof BindError) || ![400, 409].includes(error.status)) throw error;
    return { ...sources, pricing, preview, metrics: null, referrals,
      participation: pricing?.programmeParticipation ?? null, snapshot: null, readinessError: error.message };
  }
}

async function bindReleaseGate(draft, user) {
  const { worker, register } = await getGovernanceRuntime();
  const prompt = draft.provenance.llm.promptVersion;
  if (!register.promptVersions.some(item => item.agent === "terms-drafting" && item.promptVersion === prompt)) {
    throw new BindError(409, `GOV-002: Terms prompt version ${prompt} is not approved.`);
  }
  await ensureGovernedResult({
    treatyId: draft.treatyId, correlationId: draft.correlationId, eventId: `governance-terms-${draft.id}`,
    type: "TermsDraftCreated", actor: { type: "agent", agent: "terms-drafting",
      version: draft.provenance.agentVersion, autonomyLevel: "L3" }, agent: "terms-drafting",
    payload: { draftId: draft.id, status: draft.status, llmClauseWordingChanged: false },
    versions: { ClauseLibrary: draft.clauseLibraryVersion, DraftingRules: draft.draftingRulesVersion },
    document: draft, reference: draft.id,
  });
  const event = await publishGovernanceEvent(createAuditEvent({
    treatyId: draft.treatyId, correlationId: draft.correlationId, type: "TermsReleaseRequested",
    actor: { type: "user", userId: user.userId }, inputs: [{ ref: draft.id, hash: hashCanonicalJson(draft) }],
    payload: { draftId: draft.id, authenticatedActor: user, purpose: "QuoteLifecycle",
      promptVersion: prompt, authorityVersion: authorityMatrix.version },
  }));
  const governance = worker.state(draft.treatyId);
  if (governance.status !== "GREEN" || governance.releaseGate.find(item => item.eventId === event.eventId)?.decision !== "ALLOWED") {
    const error = new BindError(409, "GOV-011: Bind is blocked until Model Governance is GREEN.");
    error.governance = governance;
    throw error;
  }
}

async function handleBindApi(request, response, pathname) {
  const participationMatch = /^\/api\/technical-pricing\/([^/]+)\/participation$/.exec(pathname);
  if (participationMatch && request.method === "PUT") {
    await handleProgrammeParticipation(request, response, participationMatch[1]);
    return true;
  }
  const results = process.env.STORAGE_BLOB_ENDPOINT ? getBackend().results : null;
  if (pathname === "/api/auth/principal" && request.method === "GET") {
    const user = authenticatedBindUser(request);
    const profileId = authorityMatrix.profiles.find(item => normalizeUpn(item.upn) === normalizeUpn(user.upn))?.profileId;
    const authority = user.roles.includes("Underwriter") && !user.roles.includes("SeniorUnderwriter") ? delegatedAuthority(user) : null;
    sendJson(response, 200, { ...user, profileId, canResetDemo: process.env.DEMO_MODE === "true" &&
      authorityMatrix.demoResetAdministratorUpns.some(upn => normalizeUpn(upn) === normalizeUpn(user.upn)),
      quoteAuthority: authority ? { version: authorityMatrix.version, currency: "EUR",
        maxLinePerProgrammeEur: authority.maxLinePerProgrammeEur, minAdequacyRatio: authority.minAdequacyRatio,
        assignedApprover: configuredApprover(authorityMatrix, user) } : null });
    return true;
  }
  if (pathname === "/api/bind-approvals" && request.method === "GET") {
    const user = requireBindRole(request, "SeniorUnderwriter");
    const continuation = new URL(request.url ?? pathname, "http://localhost").searchParams.get("continuation") ?? undefined;
    sendJson(response, 200, await (await bindRepository(results)).pendingApprovals(user.upn, continuation));
    return true;
  }
  const decisionMatch = /^\/api\/bind-approvals\/([A-Za-z0-9._-]+)$/.exec(pathname);
  if (decisionMatch && ["GET", "POST"].includes(request.method)) {
    const user = requireBindRole(request, "SeniorUnderwriter");
    const input = request.method === "POST" ? await readJsonBody(request) : {};
    const partitionKey = input.partitionKey ?? new URL(request.url ?? pathname, "http://localhost").searchParams.get("partitionKey");
    if (typeof partitionKey !== "string" || !partitionKey || partitionKey.length > 2048) throw new BindError(400, "The approval partition key is required.");
    const repository = await bindRepository(results);
    const approval = await repository.readApproval(decisionMatch[1], partitionKey);
    if (!approval) throw new BindError(404, "The bind approval was not found.");
    if (normalizeUpn(user.upn) !== normalizeUpn(approval.assignedApprover.upn) ||
      normalizeUpn(user.upn) === normalizeUpn(approval.requestedBy.upn)) throw new BindError(403, "Only the assigned, different SeniorUnderwriter may review this request.");
    const saved = await repository.readState(approval.stateId, partitionKey);
    if (!saved) throw new BindError(409, "The treaty bind state was not found.");
    if (request.method === "GET") {
      const snapshotState = { ...saved.document, currentApprovalId: approval.id,
        requestedBy: approval.requestedBy, requestedAt: approval.requestedAt, decision: approval.decision,
        status: saved.document.currentApprovalId === approval.id ? saved.document.status : "DRAFT",
        boundSnapshot: null, firmOrder: null };
      sendJson(response, 200, { approval, state: bindStateSummary(saved.document),
        preview: bindPreview(approval.snapshot.preview, snapshotState, approval) });
      return true;
    }
    if (Object.keys(input).some(key => !["partitionKey", "action", "comment"].includes(key))) throw new BindError(400, "Only an action and comment may be submitted.");
    const validation = decideBind({ state: saved.document, approval, snapshot: approval.snapshot,
      user, action: input.action, comment: input.comment });
    if (validation.unchanged) {
      await flushBindAudit(saved.document);
      sendJson(response, 200, { approval, state: bindStateSummary(saved.document) });
      return true;
    }
    const current = await bindInputs(saved.document.currentDraft, results, { state: saved.document, approval });
    const decisionSnapshot = current.snapshot && saved.document.firmOrder
      ? firmOrderSnapshot(current.snapshot, { ourLinePct: saved.document.firmOrder.snapshot.metrics.ourLinePct,
        layers: saved.document.firmOrder.snapshot.metrics.layers }) : current.snapshot;
    if (!decisionSnapshot || termsSnapshotHash(decisionSnapshot) !== approval.termsHash ||
      (saved.document.firmOrder && termsSnapshotHash(current.snapshot) !== saved.document.firmOrder.baseTermsHash)) {
      const voided = { ...approval, status: "VOID", voidReason: "TERMS_CHANGED" };
      const next = { ...saved.document, revision: saved.document.revision + 1, status: "DRAFT",
        approvedSnapshot: null, approvedTermsHash: null, firmOrder: null, quoteRelease: null, outlookDraft: null };
      next.auditEvents = [...next.auditEvents, bindAudit(next, "FourEyesVoided", user, { approvalId: approval.id, reason: "Terms changed." })];
      await repository.commit(next, saved.etag, voided);
      await flushBindAudit(next);
      throw new BindError(409, "The terms changed. The approval is void and must be requested again.");
    }
    const decided = decideBind({ state: saved.document, approval, snapshot: decisionSnapshot, user, action: input.action, comment: input.comment });
    if (input.action === "APPROVE") await bindReleaseGate(saved.document.currentDraft, user);
    const payload = { approvalId: approval.id, termsHash: approval.termsHash, requestedBy: approval.requestedBy,
      approver: user, comment: input.comment.trim(), breaches: approval.breaches,
      valueIds: await quotedPricingValueIds(current.pricing) };
    decided.state.auditEvents = [...decided.state.auditEvents,
      bindAudit(decided.state, input.action === "APPROVE" ? "FourEyesApproved" : "FourEyesRejected", user, payload)];
    await repository.commit(decided.state, saved.etag, decided.approval);
    await flushBindAudit(decided.state);
    sendJson(response, 200, { approval: decided.approval, state: bindStateSummary(decided.state) });
    return true;
  }
  const match = /^\/api\/terms-drafts\/([^/]+)\/(bind|quote-approval|quote-preview|quote-release|quote-copy|firm-order|replace-house-standard|reset-demo)$/.exec(pathname);
  if (!match) return false;
  const user = match[2] === "reset-demo" ? authenticatedBindUser(request) :
    request.method === "GET" ? authenticatedBindUser(request) : requireBindRole(request, "Underwriter");
  const draft = await loadTermsDraft(match[1], results);
  if (!draft) throw new BindError(404, "The terms draft was not found.");
  const repository = await bindRepository(results);
  const saved = await repository.readState(bindStateId(draft.requestId), draft.partitionKey);
  const state = saved?.document ?? initialBindState(draft);
  const currentApproval = state.currentApprovalId ? await repository.readApproval(state.currentApprovalId, draft.partitionKey) : null;
  if (match[2] === "bind" && request.method === "GET") {
    const context = await bindInputs(draft, results, { allowBlocked: true, state, approval: currentApproval });
    if (!context.readinessError) {
      const { worker, register } = await getGovernanceRuntime();
      await worker.load(draft.treatyId);
      if (!register.promptVersions.some(item => item.agent === "terms-drafting" && item.promptVersion === draft.provenance.llm.promptVersion)) {
        context.readinessError = "GOV-002: The Terms prompt version is not approved.";
      } else if (worker.state(draft.treatyId).status !== "GREEN") context.readinessError = "GOV-011: Model Governance must be GREEN.";
    }
    const effective = context.snapshot && state.firmOrder ? firmOrderSnapshot(context.snapshot, {
      ourLinePct: state.firmOrder.snapshot.metrics.ourLinePct, layers: state.firmOrder.snapshot.metrics.layers,
    }) : context.snapshot;
    let breaches = [];
    if (context.metrics && context.referrals.length === 0) {
      const authority = user.roles.includes("Underwriter") ? delegatedAuthority(user) : null;
      breaches = authority ? authorityBreaches(effective?.metrics ?? context.metrics, authority) : currentApproval?.breaches ?? [];
    }
    const termsHash = effective ? termsSnapshotHash(effective) : null;
    const assignedApprover = currentApproval?.assignedApprover ?? configuredApprover(authorityMatrix, user);
    const canRequest = user.roles.includes("Underwriter") && !user.roles.includes("SeniorUnderwriter");
    const precheck = quoteAction({ state, referrals: context.referrals, breaches, assignedApprover,
      readinessError: context.readinessError, canRequest, termsHash });
    sendJson(response, 200, { state: bindStateSummary(state), metrics: effective?.metrics ?? context.metrics,
      participation: effective?.participation ?? context.participation ?? null, participationRequired: !context.participation,
      readinessError: context.readinessError, breaches,
      referrals: context.referrals, assignedApprover, approval: currentApproval, precheck,
      termsHash, user, canRequest, canReset: canResetDemo(user, draft.treatyId),
    });
    return true;
  }
  if (request.method !== "POST") throw new BindError(405, "Use POST for this bind action.");
  if (match[2] === "replace-house-standard") {
    if (draft.id !== match[1]) throw new BindError(409, "The draft changed. Refresh before replacing a clause.");
    const input = await readJsonBody(request);
    if (typeof input.clauseId !== "string") throw new BindError(400, "Select a clause to replace.");
    const mutation = await termsMutation(draft, results, user);
    const sources = await contractPreviewSources(draft, results);
    let replaced;
    try { replaced = replaceWithHouseStandard({ draft, clauseId: input.clauseId, clauseLibrary: sources.library, user }); }
    catch (error) { if (!(error instanceof TypeError)) throw error; throw new BindError(409, error.message); }
    const payload = { user, fromClauseId: input.clauseId, toClauseId: replaced.alternative.clauseId,
      toVersion: replaced.alternative.version, status: "RESOLVED_BY_STANDARD_CLAUSE", time: new Date().toISOString() };
    mutation.events.push({ type: "ClauseReplacedWithStandard", payload }, { type: "ReferralResolved", payload });
    await persistTermsDraft(replaced.updated, results, undefined, mutation);
    sendJson(response, 200, replaced.updated);
    return true;
  }
  if (match[2] === "reset-demo") {
    if (!canResetDemo(user, draft.treatyId)) throw new BindError(403, "This account cannot reset this demo treaty.");
    let approval = null;
    if (currentApproval?.status === "PENDING") approval = { ...currentApproval, status: "VOID", voidReason: "DEMO_RESET" };
    const sources = await contractPreviewSources(draft, results);
    if (!sources.request?.technicalPricingResultId) throw new BindError(409, "The pricing reference is required to reset this demo treaty.");
    const originalPricing = results ? await findTechnicalPricingResult(results, sources.request.technicalPricingResultId)
      : await findLocalDocument(sources.request.technicalPricingResultId, "TechnicalPricingResult");
    const pricing = originalPricing && (results ? await findTechnicalPricingResult(results, originalPricing.requestId)
      : await findLocalDocument(originalPricing.requestId, "TechnicalPricingResult")) || originalPricing;
    if (!pricing) throw new BindError(409, "The pricing result must be available to reset this demo treaty.");
    const resetPricing = resetPricingDecisions(pricing, user);
    validateContract("technical-pricing-result", resetPricing);
    let reset;
    try { reset = resetTermsForDemo(draft, sources.library); }
    catch (error) { if (!(error instanceof TypeError)) throw error; throw new BindError(409, error.message); }
    const next = { ...initialBindState(reset), revision: state.revision + 1, approvalSequence: state.approvalSequence,
      auditEvents: state.auditEvents };
    next.auditEvents = [...next.auditEvents, bindAudit(next, "DemoReset", user, {
      voidedApprovalId: approval?.id ?? null, previousStatus: state.status,
      voidedOutlookReservation: Boolean(state.outlookDraft?.pending),
      previousPricingResultId: pricing.resultId, pricingResultId: resetPricing.resultId,
      valueIds: await quotedPricingValueIds(pricing),
    })];
    await repository.commit(next, saved?.etag ?? null, approval);
    await flushBindAudit(next);
    const resultBlobName = `technical-pricing/${resetPricing.treatyId}/results/${resetPricing.resultVersion}-${resetPricing.resultId}.json`;
    if (resetPricing !== pricing) {
      if (results) await uploadJson(results, resultBlobName, resetPricing, { conditions: { ifNoneMatch: "*" } });
      else await persistLocalReconstructionDocument(resetPricing);
    }
    if (process.env.DATA_PROVIDER === "cosmos") {
      await (await getCosmosWorkflow()).save(resetPricing, "technical-pricing-result");
    }
    await captureStageReview(resetPricing, { identity: user,
      eventIds: resetPricing.auditEvents.filter(event => !pricing.auditEvents.some(prior => prior.eventId === event.eventId)).map(event => event.eventId) });
    if (results) await Promise.all([resetPricing.treatyId, sources.request?.submissionId, resetPricing.requestId]
      .filter(Boolean).map(reference => persistPricingPointer(results, reference, resetPricing, resultBlobName)));
    await persistTermsDraft(reset, results);
    sendJson(response, 200, { state: bindStateSummary(next) });
    return true;
  }
  const input = await readJsonBody(request, match[2] === "quote-release" ? 5 * 1024 * 1024 : MAX_JSON_BYTES);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new BindError(400, "Provide a JSON object.");
  const context = await bindInputs(draft, results, { state, approval: currentApproval });
  if (!context.snapshot) throw new BindError(409, "Confirm our programme line in pricing before proceeding.");
  const snapshot = state.firmOrder ? firmOrderSnapshot(context.snapshot, {
    ourLinePct: state.firmOrder.snapshot.metrics.ourLinePct, layers: state.firmOrder.snapshot.metrics.layers,
  }) : context.snapshot;
  const termsHash = termsSnapshotHash(snapshot);
  if (input.termsHash !== termsHash) throw new BindError(409, "The displayed terms changed. Refresh and review before proceeding.");
  if (context.referrals.length) throw new BindError(409, `Open Legal referral: ${context.referrals.map(item => item.clauseId).join(", ")}`);
  const authority = delegatedAuthority(user);
  const breaches = authorityBreaches(snapshot.metrics, authority);
  const valueIds = await quotedPricingValueIds(context.pricing);
  await bindReleaseGate(draft, user);
  if (state.firmOrder && termsSnapshotHash(context.snapshot) !== state.firmOrder.baseTermsHash) {
    throw new BindError(409, "Terms changed since the firm order. Re-approval is required.");
  }
  if (match[2] === "quote-approval") {
    if (state.status === "PENDING_FOUR_EYES") {
      sendJson(response, 200, { state: bindStateSummary(state), approval: currentApproval });
      return true;
    }
    const proposed = requestBind({ state, snapshot, user });
    const payload = { termsHash, metrics: snapshot.metrics, requestedBy: user,
      assignedApprover: proposed.approval?.assignedApprover ?? null, breaches: proposed.breaches, valueIds };
    proposed.state.auditEvents = [...proposed.state.auditEvents,
      bindAudit(proposed.state, proposed.approval ? "FourEyesRequested" : "QuoteApprovedWithinAuthority", user, payload)];
    await repository.commit(proposed.state, saved?.etag ?? null, proposed.approval, Boolean(proposed.approval));
    await flushBindAudit(proposed.state);
    sendJson(response, 200, { state: bindStateSummary(proposed.state), approval: proposed.approval });
    return true;
  }
  if (match[2] === "bind") {
    const next = writeLine({ state, snapshot: context.snapshot, user, termsHash: input.termsHash });
    const type = next.status === "BOUND" ? "TreatyBound" : "ReapprovalRequired";
    next.auditEvents = [...next.auditEvents, bindAudit(next, type, user, {
      termsHash, underwriter: user, approver: currentApproval?.decision?.decidedBy ?? null,
    })];
    await repository.commit(next, saved?.etag ?? null);
    await flushBindAudit(next);
    if (next.status !== "BOUND") throw new BindError(409, "Terms changed since approval \u2013 re-approval required");
    sendJson(response, 200, { state: bindStateSummary(next) });
    return true;
  }
  if (match[2] === "firm-order") {
    const next = recordFirmOrder({ state, snapshot: context.snapshot, input, user });
    next.auditEvents = [...next.auditEvents, bindAudit(next, "FirmOrderRecorded", user)];
    await repository.commit(next, saved?.etag ?? null);
    await flushBindAudit(next);
    sendJson(response, 200, { state: bindStateSummary(next) });
    return true;
  }
  let approved = state;
  let expectedEtag = saved?.etag ?? null;
  if ((approved.status === "DRAFT" || (approved.status === "QUOTE_APPROVED" && approved.approvedTermsHash !== termsHash)) && !breaches.length) {
    approved = requestBind({ state, snapshot, user }).state;
    approved.auditEvents = [...approved.auditEvents, bindAudit(approved, "QuoteApprovedWithinAuthority", user, { termsHash, valueIds })];
    await repository.commit(approved, expectedEtag);
    expectedEtag = (await repository.readState(state.id, state.partitionKey)).etag;
    await flushBindAudit(approved);
  }
  if (approved.approvedTermsHash !== termsHash) throw new BindError(409, "Terms changed since approval \u2013 re-approval required");
  if (breaches.length && !hasFourEyesApproval(approved)) throw new BindError(409, "The quote exceeds current delegated authority. Send it for four-eyes approval.");
  if (match[2] === "quote-preview") {
    if (approved.status !== "QUOTE_APPROVED") throw new BindError(409, "The quote is not awaiting release.");
    let to = "";
    if (results && context.request?.submissionId) {
      const submissions = getBackend().submissions;
      const submission = await tryDownloadJson(submissions, draftBlobName(context.request.submissionId));
      const job = await tryDownloadJson(submissions, `.intake/jobs/${context.request.submissionId}.json`);
      to = (job?.bundle?.sender ?? submission?.sender)?.address ?? "";
    } else {
      const broker = context.terms?.broker;
      to = typeof broker === "object" && broker ? broker.email ?? broker.contact?.email ?? "" : "";
    }
    sendJson(response, 200, { ...quoteMessage(approved.approvedSnapshot, user, to), termsHash,
      graph: graphDraftAvailability(request), state: bindStateSummary(approved) });
    return true;
  }
  if (approved.status === "QUOTE_RELEASED" && approved.quoteRelease?.termsHash === termsHash) {
    await flushBindAudit(approved);
    sendJson(response, 200, { state: bindStateSummary(approved),
      draft: approved.quoteRelease.messageId ? { id: approved.quoteRelease.messageId, webLink: approved.quoteRelease.webLink } : null });
    return true;
  }
  if (approved.status !== "QUOTE_APPROVED") throw new BindError(409, "Approve the quote before releasing it.");
  if (approved.outlookDraft?.pending) throw new BindError(409, "An Outlook draft request is in progress or unconfirmed. Check your Outlook Drafts folder before retrying.");
  if (typeof input.subject !== "string" || !input.subject.trim() || typeof input.body !== "string" || !input.body.trim()) {
    throw new BindError(400, "Review the quote subject and body before releasing it.");
  }
  if (match[2] === "quote-copy") {
    const next = { ...approved, revision: approved.revision + 1, status: "QUOTE_RELEASED",
      quoteRelease: { releasedBy: user, releasedAt: new Date().toISOString(), termsHash,
        channel: "clipboard", messageId: null, webLink: null } };
    next.auditEvents = [...next.auditEvents, bindAudit(next, "QuoteReleased", user, { channel: "clipboard", messageId: null, termsHash, valueIds })];
    await repository.commit(next, expectedEtag);
    await flushBindAudit(next);
    sendJson(response, 200, { state: bindStateSummary(next) });
    return true;
  }
  const reservation = { ...approved, revision: approved.revision + 1,
    outlookDraft: { pending: true, requestedBy: user, termsHash, messageId: null, webLink: null } };
  await repository.commit(reservation, expectedEtag);
  const reservedEtag = (await repository.readState(state.id, state.partitionKey)).etag;
  let created;
  try {
    created = await createOutlookBrokerDraft(request, input, { umr: draft.umr, attachment: input.attachment });
  } catch (error) {
    if (error instanceof BrokerQueryError && ["GRAPH_TOKEN_EXPIRED", "GRAPH_UNAVAILABLE", "INVALID_MESSAGE",
      "INVALID_RECIPIENT", "INVALID_ATTACHMENT", "GRAPH_DRAFT_REJECTED"].includes(error.code)) {
      await repository.commit({ ...reservation, revision: reservation.revision + 1, outlookDraft: null }, reservedEtag);
    }
    throw error;
  }
  const released = { ...reservation, revision: reservation.revision + 1, status: "QUOTE_RELEASED",
    outlookDraft: { ...reservation.outlookDraft, pending: false, messageId: created.id, webLink: created.webLink },
    quoteRelease: { releasedBy: user, releasedAt: new Date().toISOString(), termsHash,
      channel: "outlook-draft", messageId: created.id, webLink: created.webLink } };
  released.auditEvents = [...released.auditEvents, bindAudit(released, "QuoteReleased", user, {
    channel: "outlook-draft", messageId: created.id, termsHash, valueIds,
  })];
  try { await repository.commit(released, reservedEtag); }
  catch {
    throw new BrokerQueryError(502, "QUOTE_DRAFT_RECEIPT_FAILED",
      "Your Outlook draft was created but its receipt could not be saved. Open that draft; do not create another copy.", created);
  }
  await flushBindAudit(released);
  sendJson(response, 201, { state: bindStateSummary(released), draft: created });
  return true;
}

async function handleGetContractPreview(request, response, referenceId) {
  parseActor(request);
  const results = process.env.STORAGE_BLOB_ENDPOINT ? getBackend().results : null;
  const draft = await loadTermsDraft(referenceId, results);
  if (!draft) throw new ApiError(404, "No terms draft was found.");
  const sources = await contractPreviewSources(draft, results);
  let preview;
  try {
    preview = buildContractPreview({
      draft, ...sources, organization: await loadContractLetterhead(organization, results, draft.provenance.timestamps.completedAt),
    });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new ApiError(409, error.message);
  }
  const repository = await bindRepository(results);
  const state = (await repository.readState(bindStateId(draft.requestId), draft.partitionKey))?.document;
  const approval = state?.currentApprovalId ? await repository.readApproval(state.currentApprovalId, draft.partitionKey) : null;
  sendJson(response, 200, bindPreview(preview, state, approval, sources.library ? legalReferrals(draft, sources.library) : []));
}

function governanceResponse(state, policies) {
  const enrich = (finding) => ({
    ...finding,
    regulatoryBasis:
      policies.policies.find((policy) => policy.policyId === finding.policyId)
        ?.regulatoryBasis ?? [],
  });
  return {
    ...state,
    findings: state.findings.map(enrich),
    openFindings: state.openFindings.map(enrich),
  };
}

async function handleGetGovernance(request, response, treatyId) {
  parseActor(request);
  validateId(treatyId, "Treaty ID");
  const { worker, policies } = await getGovernanceRuntime();
  await worker.load(treatyId);
  sendJson(response, 200, governanceResponse(worker.state(treatyId), policies));
}

async function handleGovernanceEvents(request, response, treatyId) {
  parseActor(request);
  validateId(treatyId, "Treaty ID");
  const { worker, policies } = await getGovernanceRuntime();
  await worker.load(treatyId);
  response.writeHead(200, {
    "Cache-Control": "no-cache, no-transform",
    "Content-Type": "text/event-stream",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  const send = (state) => {
    response.write(
      `event: governance\ndata: ${JSON.stringify(governanceResponse(state, policies))}\n\n`,
    );
  };
  send(worker.state(treatyId));
  const unsubscribe = worker.subscribe(treatyId, send);
  const heartbeat = setInterval(() => response.write(": heartbeat\n\n"), 25_000);
  request.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}

async function handleAcknowledgeGovernanceFinding(
  request,
  response,
  treatyId,
  findingId,
) {
  const actor = parseActor(request);
  const input = await readJsonBody(request);
  if (typeof input.reason !== "string" || !input.reason.trim()) {
    throw new ApiError(400, "An acknowledgement reason is required.");
  }
  const { worker, policies } = await getGovernanceRuntime();
  const state = worker.state(treatyId);
  const finding = state.findings.find((item) => item.findingId === findingId);
  if (!finding || finding.state !== "OPEN" || finding.severity !== "AMBER") {
    throw new ApiError(409, "Only an open AMBER finding can be acknowledged.");
  }
  await publishGovernanceEvent(
    createAuditEvent({
      treatyId,
      correlationId:
        state.checkpoint.processedEventIds[0] ?? `${treatyId}:governance`,
      type:
        finding.policyId === "GOV-009" && finding.key
          ? "LowConfidenceAcknowledged"
          : "GovernanceFindingAcknowledged",
      actor: governanceActor(actor),
      payload: {
        acknowledges:
          finding.policyId === "GOV-009" && finding.key
            ? `${finding.policyId}:${finding.key}`
            : finding.findingId,
        reason: input.reason.trim(),
      },
    }),
  );
  sendJson(
    response,
    200,
    governanceResponse(worker.state(treatyId), policies),
  );
}

async function handleDownloadGovernanceRecord(request, response, treatyId) {
  parseActor(request);
  const { worker } = await getGovernanceRuntime();
  const record = worker.state(treatyId).governanceRecord;
  if (!record) throw new ApiError(404, "The governance record is not final yet.");
  response.writeHead(200, {
    "Cache-Control": "no-store",
    "Content-Disposition": `attachment; filename="${treatyId}-governance-record.json"`,
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(`${JSON.stringify(record, null, 2)}\n`);
}

async function handleGovernancePortfolio(request, response) {
  const actor = parseActor(request);
  if (actor.userId !== "usr-model-risk") {
    throw new ApiError(403, "The Model Risk page requires the ModelRiskOfficer role.");
  }
  const { worker, config } = await getGovernanceRuntime();
  const states = [...worker.engines.keys()].map((treatyId) =>
    worker.state(treatyId),
  );
  const events = [...worker.engines.values()].flatMap((engine) => engine.events);
  sendJson(response, 200, {
    ...calculatePortfolioMetrics(states, events, config),
    treaties: states.map((state) => ({
      treatyId: state.treatyId,
      status: state.status,
      hold: state.hold,
      openFindings: state.openFindings.length,
    })),
    doraIncidents: states.flatMap((state) => state.doraIncidents),
  });
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

class IntakeConflict extends ApiError {
  constructor(message, intakeResult) {
    super(409, message);
    this.intakeResult = intakeResult;
  }
}

export function publishIntakeEvent(bundle, actor, type, fields = {}) {
  if (["submission.ready", "submission.searchReady", "submission.searchFailed"].includes(type)) {
    publishSubmissionEvent(bundle.submissionId, { ...fields, type });
  }
  if (bundle.source !== "email") {
    publishInboxUpdate(actor, { ...fields, type, submissionId: bundle.submissionId });
    return;
  }
  const event = { ...fields, type, submissionId: bundle.submissionId, sender: bundle.sender.displayName,
    company: bundle.sender.company, subject: bundle.subject };
  publishInboxUpdate(actor, event);
  if (type === "submission.received") publishDriveMail({ submissionId: bundle.submissionId, sender: bundle.sender,
    subject: bundle.subject, attachmentCount: bundle.files.length });
}
function publishInboxUpdate(actor, event) {
  const recipients = new Set([actor.userId]);
  if (isUnderwriterActor(actor)) {
    for (const key of submissionSubscribers.keys()) {
      if (key.startsWith("inbox-") && isUnderwriterActor({ userId: key.slice(6) })) recipients.add(key.slice(6));
    }
  }
  for (const userId of recipients) publishSubmissionEvent(`inbox-${userId}`, event);
}
const refreshSearchReadiness = createSearchWorkflow({
  getBackend, downloadJson, uploadJson, updateDraft: updatePipelineDraft, emit: publishIntakeEvent,
});
const emailIntake = createEmailIntake({
  getBackend, startIntake, extractZip: extractZipToTemp, safeFileName, createSubmissionId,
  hasAnalysis: (submissionId, batchId) => getBackend().results.getBlobClient(analysisBlobName(submissionId, batchId)).exists(),
  pendingUploads: pendingUploadBundles,
  uploadJson, downloadJson, saveFileMetadata, emit: publishIntakeEvent,
  refreshReadiness: refreshSearchReadiness,
  indexEmail: bundle => getSearchService().indexEmail(bundle),
});
const handleIntakePoll = createIntakePoll({ getBackend, uploadJson, parseActor });
export function startEmailIntakeWorker() {
  if (!process.env.STORAGE_BLOB_ENDPOINT || !process.env.SERVICE_BUS_NAMESPACE_FQDN) return () => {};
  emailIntake.start();
  return () => emailIntake.stop();
}

export async function loadSubmissionBrief(submissionId) {
  validateId(submissionId, "Submission ID");
  const { submissions, results } = getBackend();
  let draft;
  try { draft = await downloadJson(submissions, draftBlobName(submissionId)); }
  catch (error) { if (error.statusCode === 404) throw new ApiError(404, "Submission was not found."); throw error; }
  if (draft.briefStatus !== "briefReady") return { status: "processing" };
  if (!draft.briefBatchId || draft.briefBatchId !== draft.activeIntakeBatchId) {
    throw new ApiError(502, "The submission brief has an inconsistent batch reference.");
  }
  const brief = await downloadJson(results, `submission-intake/${submissionId}/${draft.briefBatchId}/brief.json`);
  return { ...brief, batchId: draft.briefBatchId };
}

export async function loadVoiceContext(submissionId, actor) {
  const { submissions } = getBackend();
  let draft;
  if (submissionId) {
    validateId(submissionId, "Submission ID");
    draft = await tryDownloadJson(submissions, draftBlobName(submissionId));
    if (!draft || !canAccessSubmission(draft, actor)) throw new ApiError(404, "Submission was not found.");
  } else {
    for await (const blob of submissions.listBlobsFlat({ prefix: "SUB-" })) {
      if (!blob.name.endsWith("/draft.json")) continue;
      const candidate = await downloadJson(submissions, blob.name);
      if (!canAccessSubmission(candidate, actor)) continue;
      if (!draft || (candidate.receivedAt ?? candidate.createdAt) > (draft.receivedAt ?? draft.createdAt)) draft = candidate;
    }
    if (!draft) throw new ApiError(404, "No accessible submission is available for voice.");
  }
  const [brief, job] = await Promise.all([
    loadSubmissionBrief(draft.submissionId),
    tryDownloadJson(submissions, `.intake/jobs/${draft.submissionId}.json`),
  ]);
  return { submissionId: draft.submissionId, brief, searchStatus: draft.searchStatus ?? "indexing",
    metadata: {
      subject: job?.bundle?.subject ?? null, broker: draft.sender?.company ?? draft.treatyDetails?.broker ?? null,
      sender: draft.sender?.displayName ?? null, programme: draft.treatyDetails?.programmeName ?? null,
      attachmentCount: job?.bundle?.files?.length ?? (await listSubmissionFiles(submissions, draft.submissionId)).length,
    } };
}

export async function recordVoiceEvent(submissionId, actor, type, details) {
  validateId(submissionId, "Submission ID");
  if (!["voice.session.started", "voice.tool.called", "voice.session.ended"].includes(type)) {
    throw new ApiError(400, "Invalid voice audit event.");
  }
  const event = await appendAuditEvent(getBackend().results, submissionId, type, actor, {
    ...details, correlationId: `${submissionId}:voice:${details.sessionId}`,
  });
  await updatePipelineDraft(submissionId, draft => {
    if (!canAccessSubmission(draft, actor)) throw new ApiError(404, "Submission was not found.");
    draft.intakeTimeline ??= [];
    draft.intakeTimeline.push({ id: event.eventId, source: "system", pipelineEvent: type,
      occurredAt: event.occurredAt, voiceSessionId: details.sessionId, details,
      message: type === "voice.session.started" ? "Atlas voice session started."
        : type === "voice.session.ended" ? "Atlas voice session ended."
        : `Atlas voice checked ${details.name} (${details.durationMs} ms).` });
    return draft;
  });
  publishSubmissionEvent(submissionId, { action: type });
}

export async function endVoiceSession(submissionId, actor, details, transcript) {
  validateId(submissionId, "Submission ID");
  validateId(details.sessionId, "Voice session ID");
  const { results } = getBackend();
  const blobName = `${submissionId}/voice/${details.sessionId}/transcript.json`;
  const finalText = transcript.map(({ speaker, text }) => {
    if (!["user", "assistant"].includes(speaker) || typeof text !== "string") throw new ApiError(400, "Invalid voice transcript.");
    return { speaker, text };
  });
  await uploadJson(results, blobName, { submissionId, sessionId: details.sessionId, turns: finalText },
    { conditions: { ifNoneMatch: "*" } });
  await recordVoiceEvent(submissionId, actor, "voice.session.ended",
    { ...details, transcriptRef: results.getBlockBlobClient(blobName).url });
}

function outlookDraftStateBlobName(submissionId, actor) {
  const user = createHash("sha256").update(actor.userId).digest("hex");
  return `${submissionId}/broker-query/outlook/${user}.json`;
}

const handleBrokerQuery = createBrokerQueryApi({
  parseActor, readJsonBody, sendJson,
  appendAuditEvent: (submissionId, actor, type, details) =>
    appendAuditEvent(getBackend().results, submissionId, type, actor, details),
  companyName: organization.name,
  developmentName: actor => underwriters.find(user => user.id === actor.userId)?.name,
  async loadContext(submissionId, actor) {
    const { submissions, results } = getBackend();
    const draft = await tryDownloadJson(submissions, draftBlobName(submissionId));
    if (!draft || !canAccessSubmission(draft, actor)) throw new ApiError(404, "Submission was not found.");
    const [files, intake, job, brief, reconstruction, termsDraft] = await Promise.all([
      listSubmissionFiles(submissions, submissionId),
      readLatestIntakeResult(results, submissionId),
      tryDownloadJson(submissions, `.intake/jobs/${submissionId}.json`),
      loadSubmissionBrief(submissionId),
      findReconstructionResult(results, submissionId),
      loadTermsDraft(submissionId, results),
    ]);
    return { draft, files, intake, email: job?.bundle, brief, reconstruction, termsDraft };
  },
  readCache(submissionId, hash) {
    return tryDownloadJson(getBackend().submissions, `${submissionId}/broker-query/${hash}.json`);
  },
  async readOutlookState(submissionId, actor) {
    try {
      const result = await getBackend().submissions.getBlobClient(outlookDraftStateBlobName(submissionId, actor)).download();
      return { ...JSON.parse(await streamToText(result.readableStreamBody)), etag: result.etag };
    } catch (error) {
      if (error.statusCode === 404) return { pending: false };
      throw error;
    }
  },
  async writeOutlookState(submissionId, actor, value, etag) {
    const result = await uploadJson(getBackend().submissions,
      outlookDraftStateBlobName(submissionId, actor), value, {
        conditions: etag ? { ifMatch: etag } : { ifNoneMatch: "*" },
      });
    return result.etag;
  },
  async writeCache(submissionId, hash, value) {
    const submissions = getBackend().submissions;
    const name = `${submissionId}/broker-query/${hash}.json`;
    try {
      await uploadJson(submissions, name, value, { conditions: { ifNoneMatch: "*" } });
      return value;
    } catch (error) {
      if (![409, 412].includes(error.statusCode)) throw error;
      return downloadJson(submissions, name);
    }
  },
});

const handleBrokerContext = createBrokerContextApi({
  sendJson, parseActor,
  async loadContext(submissionId, actor) {
    const { submissions } = getBackend();
    const draft = await tryDownloadJson(submissions, draftBlobName(submissionId));
    if (!draft || !canAccessSubmission(draft, actor)) throw new ApiError(404, "Submission was not found.");
    const job = draft.sender?.address ? null : await tryDownloadJson(submissions, `.intake/jobs/${submissionId}.json`);
    const brief = await loadSubmissionBrief(submissionId);
    return { draft, email: job?.bundle, brief };
  },
  async getCache() {
    return new BrokerContextCache(process.env.DATA_PROVIDER === "cosmos"
      ? { container: (await getCosmosWorkflow()).container }
      : { blobs: getBackend().submissions });
  },
});

const handleMarketNews = createMarketNewsApi({
  sendJson, authorize: parseActor,
  async getCache() {
    return new MarketNewsCache(process.env.DATA_PROVIDER === "cosmos"
      ? { container: (await getCosmosWorkflow()).container }
      : { blobs: getBackend().results });
  },
});

export async function handleSubmissionApi(request, response, pathname) {
  if (request.method === "GET" && pathname === "/api/health/data") {
    try {
      if (process.env.DATA_PROVIDER === "cosmos") {
        const workflow = await getCosmosWorkflow();
        await workflow.governanceConfiguration();
      }
      sendJson(response, 200, {
        status: "ready", dataProvider: process.env.DATA_PROVIDER ?? "json",
        schemaValidation: true,
      });
    } catch (error) {
      console.error("Workflow data readiness failed", error);
      sendJson(response, 503, { status: "unavailable", dataProvider: process.env.DATA_PROVIDER ?? "json" });
    }
    return true;
  }
  try {
    if (await handleMarketNews(request, response, pathname)) return true;
    if (await handleBrokerContext(request, response, pathname)) return true;
    if (await handleReviewApi(request, response, pathname)) return true;
    const sourceMatch = /^\/api\/submissions\/([^/]+)\/files\/([^/]+)\/review-source$/.exec(pathname);
    if (sourceMatch) {
      if (request.method !== "GET") throw new ReviewError(405, "Captured documents are read-only.");
      await handleReviewSource(request, response, sourceMatch[1], sourceMatch[2]);
      return true;
    }
    if (await handleBindApi(request, response, pathname)) return true;
    if (await handleBrokerQuery(request, response, pathname)) return true;
    if (await handleIntakePoll(request, response, pathname)) return true;
    if (await emailIntake.handle(request, response, pathname)) return true;
    const briefMatch = /^\/api\/submissions\/([^/]+)\/brief$/.exec(pathname);
    if (request.method === "GET" && briefMatch) {
      authorizeIntake(request);
      const brief = await loadSubmissionBrief(briefMatch[1]);
      sendJson(response, brief.status === "processing" ? 202 : 200, brief);
      return true;
    }
    if (request.method === "POST" && pathname === "/api/search") {
      authorizeIntake(request);
      const input = await readJsonBody(request);
      validateSearchInput(input);
      sendJson(response, 200, await getSearchService().SearchSubmission(
        input.submissionId, input.query, input.top, input.includeReference, input.docRoles,
      ));
      return true;
    }
    if (await handleDriveApi(request, response, pathname, validateSerializedSession)) return true;
    if (request.method === "GET" && pathname === "/api/health") {
      sendJson(response, 200, {
        status: "healthy",
        contractRegistryVersion: contractVersions().registryVersion,
      });
      return true;
    }
    if (
      request.method === "GET" &&
      pathname === "/api/contracts/versions"
    ) {
      sendJson(response, 200, contractVersions());
      return true;
    }
    if (request.method === "GET" && pathname === "/api/submissions") {
      await handleListDrafts(request, response);
      return true;
    }
    if (request.method === "GET" && pathname === "/api/home-dashboard") {
      await handleHomeDashboard(request, response);
      return true;
    }
    if (request.method === "POST" && pathname === "/api/submissions") {
      await handleCreate(request, response);
      return true;
    }
    let match = /^\/api\/submissions\/([^/]+)\/owner$/.exec(pathname);
    if (request.method === "PATCH" && match) {
      await handleAssignOwner(request, response, match[1]);
      return true;
    }
    match = /^\/api\/submissions\/([^/]+)\/visualisation-geocodes$/.exec(pathname);
    if (request.method === "GET" && match) {
      await handleVisualisationGeocodes(request, response, match[1]);
      return true;
    }
    match = /^\/api\/submissions\/([^/]+)\/files$/.exec(pathname);
    if (request.method === "POST" && match) {
      await handleUpload(request, response, match[1]);
      return true;
    }
    match = /^\/api\/submissions\/([^/]+)\/files\/([^/]+)\/classify$/.exec(pathname);
    if (request.method === "POST" && match) {
      await handleClassify(request, response, match[1], match[2]);
      return true;
    }
    match = /^\/api\/submissions\/([^/]+)\/files\/([^/]+)\/classify-bundle$/.exec(pathname);
    if (request.method === "POST" && match) {
      await handleClassifyBundle(request, response, match[1], match[2]);
      return true;
    }
    match = /^\/api\/submissions\/([^/]+)\/files\/([^/]+)\/visualisation-source$/.exec(pathname);
    if (request.method === "GET" && match) {
      await handleInputVisualisationSource(request, response, match[1], match[2]);
      return true;
    }
    match = /^\/api\/submissions\/([^/]+)\/files\/([^/]+)\/status$/.exec(pathname);
    if (request.method === "GET" && match) {
      await handleStatus(request, response, match[1], match[2]);
      return true;
    }
    match = /^\/api\/submissions\/([^/]+)\/files\/([^/]+)$/.exec(pathname);
    if (request.method === "PATCH" && match) {
      await handleFilePatch(request, response, match[1], match[2]);
      return true;
    }
    if (request.method === "DELETE" && match) {
      await handleDelete(request, response, match[1], match[2]);
      return true;
    }
    match = /^\/api\/submissions\/([^/]+)$/.exec(pathname);
    if (request.method === "GET" && match) {
      await handleGetDraft(request, response, match[1]);
      return true;
    }
    if (request.method === "DELETE" && match) {
      await handleDeleteDraft(request, response, match[1]);
      return true;
    }
    match = /^\/api\/submissions\/([^/]+)$/.exec(pathname);
    if (request.method === "PATCH" && match) {
      await handlePatch(request, response, match[1]);
      return true;
    }
    match = /^\/api\/submissions\/([^/]+)\/confirm-treaty-details$/.exec(pathname);
    if (request.method === "POST" && match) {
      await handleConfirmTreatyDetails(request, response, match[1]);
      return true;
    }
    match = /^\/api\/submissions\/([^/]+)\/start-underwriting$/.exec(pathname);
    if (request.method === "POST" && match) {
      await handleStartUnderwriting(request, response, match[1]);
      return true;
    }
    match = /^\/api\/exposure-reconstruction\/([^/]+)$/.exec(pathname);
    if (request.method === "GET" && match) {
      await handleGetReconstructionResult(request, response, match[1]);
      return true;
    }
    match =
      /^\/api\/exposure-reconstruction\/([^/]+)\/(findings\/review|confirm-basis)$/.exec(pathname);
    if (request.method === "POST" && match) {
      await handleResolveReconstructionFinding(request, response, match[1], undefined, match[2] === "confirm-basis");
      return true;
    }
    match =
      /^\/api\/exposure-reconstruction\/([^/]+)\/findings\/([^/]+)\/resolve$/.exec(
        pathname,
      );
    if (request.method === "POST" && match) {
      await handleResolveReconstructionFinding(
        request,
        response,
        match[1],
        match[2],
      );
      return true;
    }
    match = /^\/api\/technical-pricing\/([^/]+)$/.exec(pathname);
    if (request.method === "GET" && match) {
      await handleGetTechnicalPricingResult(request, response, match[1]);
      return true;
    }
    match = /^\/api\/technical-pricing\/([^/]+)\/bi-adjustment$/.exec(pathname);
    if (["GET", "POST"].includes(request.method) && match) {
      await handlePricingBiAdjustment(request, response, match[1]);
      return true;
    }
    match =
      /^\/api\/technical-pricing\/([^/]+)\/layers\/([^/]+)\/decision$/.exec(
        pathname,
      );
    if (request.method === "POST" && match) {
      await handlePricingLayerDecision(
        request,
        response,
        match[1],
        decodeURIComponent(match[2]),
      );
      return true;
    }
    match = /^\/api\/terms-drafts\/([^/]+)\/preview$/.exec(pathname);
    if (request.method === "GET" && match) {
      await handleGetContractPreview(request, response, decodeURIComponent(match[1]));
      return true;
    }
    match = /^\/api\/terms-drafts\/([^/]+)\/document$/.exec(pathname);
    if (request.method === "GET" && match) {
      await handleGetTermsDocument(request, response, match[1]);
      return true;
    }
    match =
      /^\/api\/terms-drafts\/([^/]+)\/escalations\/([^/]+)$/.exec(pathname);
    if (request.method === "POST" && match) {
      await handleResolveTermsEscalation(
        request,
        response,
        match[1],
        decodeURIComponent(match[2]),
      );
      return true;
    }

    match = /^\/api\/terms-drafts\/([^/]+)\/content$/.exec(pathname);
    if (match && request.method === "PUT") {
      await handleEditTermsDraft(
        request,
        response,
        decodeURIComponent(match[1]),
      );
      return true;
    }

    match = /^\/api\/terms-drafts\/([^/]+)\/letterhead-defaults$/.exec(pathname);
    if (match && request.method === "POST") {
      await handleSaveContractLetterhead(request, response, decodeURIComponent(match[1]));
      return true;
    }
    match = /^\/api\/terms-drafts\/([^/]+)\/release$/.exec(pathname);
    if (request.method === "POST" && match) {
      await handleReleaseTermsDraft(request, response, match[1]);
      return true;
    }
    match = /^\/api\/terms-drafts\/([^/]+)$/.exec(pathname);
    if (request.method === "GET" && match) {
      await handleGetTermsDraft(request, response, match[1]);
      return true;
    }
    if (request.method === "GET" && pathname === "/api/governance") {
      await handleGovernancePortfolio(request, response);
      return true;
    }
    match = /^\/api\/governance\/([^/]+)\/events$/.exec(pathname);
    if (request.method === "GET" && match) {
      await handleGovernanceEvents(request, response, match[1]);
      return true;
    }
    match = /^\/api\/governance\/([^/]+)\/record$/.exec(pathname);
    if (request.method === "GET" && match) {
      await handleDownloadGovernanceRecord(request, response, match[1]);
      return true;
    }
    match =
      /^\/api\/governance\/([^/]+)\/findings\/([^/]+)\/acknowledge$/.exec(
        pathname,
      );
    if (request.method === "POST" && match) {
      await handleAcknowledgeGovernanceFinding(
        request,
        response,
        match[1],
        decodeURIComponent(match[2]),
      );
      return true;
    }
    match = /^\/api\/governance\/([^/]+)$/.exec(pathname);
    if (request.method === "GET" && match) {
      await handleGetGovernance(request, response, match[1]);
      return true;
    }
    return false;
  } catch (error) {
    const status = error instanceof ReviewError || error instanceof BindError || error instanceof ApiError || error instanceof EmailIntakeError || error instanceof SearchError || error instanceof BrokerQueryError ? error.status
      : error instanceof WorkflowReferenceError || error instanceof BiAdjustmentError || error instanceof IntakeProvenanceError || error instanceof InputVisualisationError || error instanceof DecisionAttributionError || error instanceof PricingProvenanceError ? error.statusCode : 500;
    const message =
      error instanceof ReviewError || error instanceof BindError || error instanceof ApiError || error instanceof EmailIntakeError || error instanceof SearchError || error instanceof BrokerQueryError || error instanceof WorkflowReferenceError || error instanceof BiAdjustmentError || error instanceof IntakeProvenanceError || error instanceof DecisionAttributionError || error instanceof PricingProvenanceError
        ? error.message
        : "The submission service encountered an unexpected error.";
    if (status === 500) console.error("Submission API failure", error);
    if (error instanceof SearchError && status >= 500) console.error("Search API failure", { status });
    sendJson(response, status, {
      error: message,
      ...(error instanceof IntakeConflict
        ? { intakeResult: error.intakeResult }
        : {}),
      ...(error?.governance ? { governance: error.governance } : {}),
      ...(error instanceof BrokerQueryError ? { code: error.code, ...(error.draft ? { draft: error.draft } : {}) } : {}),
    });
    return true;
  }
}
