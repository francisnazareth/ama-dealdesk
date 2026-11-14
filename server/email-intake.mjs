import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import organization from "../appsettings/organization.json" with { type: "json" };

export const MAX_EMAIL_BYTES = 30 * 1024 * 1024;
const allowed = new Set([".docx", ".xlsx", ".pdf", ".zip"]);
const extension = name => /\.[^.]+$/.exec(name)?.[0].toLowerCase() ?? "";
const image = file => file.isInline === true || /^image\//i.test(file.contentType ?? "") ||
  /^image\d+\.(png|jpe?g|gif|webp)$/i.test(file.name ?? "");
const hash = value => createHash("sha256").update(value).digest();

export class EmailIntakeError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const invalid = message => { throw new EmailIntakeError(400, message); };
export function authorizeIntake(request) {
  const expected = process.env.ATLAS_INTAKE_KEY, supplied = request.headers["x-atlas-intake-key"];
  if (!expected || typeof supplied !== "string" || !timingSafeEqual(hash(expected), hash(supplied))) {
    throw new EmailIntakeError(401, "A valid x-atlas-intake-key is required.");
  }
}
export function roleForFile(name) {
  if (/(?:cat|catastrophe)[ _-]*model|model[ _-]*(?:output|result)/i.test(name)) return "cat_model_outputs";
  if (/triang|loss[ _-]*(?:history|run)/i.test(name)) return "loss_triangles";
  if (/exposure|tiv[ _-]*schedule/i.test(name)) return "exposure_schedule";
  if (/slip|submission[ _-]*form/i.test(name)) return "broker_slip";
  return "supporting";
}
export async function readEmailBody(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers["content-type"] ?? "")) invalid("Content-Type must be application/json.");
  if (Number(request.headers["content-length"]) > MAX_EMAIL_BYTES) throw new EmailIntakeError(413, "Email payload exceeds the 30 MB limit.");
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_EMAIL_BYTES) throw new EmailIntakeError(413, "Email payload exceeds the 30 MB limit.");
    chunks.push(Buffer.from(chunk));
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { invalid("Email payload must be valid JSON."); }
}
export function validateEmail(input) {
  if (!input || Array.isArray(input) || input.source !== "email") invalid("source must be email.");
  for (const field of ["internetMessageId", "from", "subject", "receivedAt"]) {
    if (typeof input[field] !== "string" || !input[field].trim() || input[field].length > (field === "subject" ? 1000 : 500)) invalid(`${field} is required and must be a non-empty string.`);
  }
  if (!/^[^\s@<>]+@[^\s@<>]+$/.test(input.from)) invalid("from must contain a single email address.");
  if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(input.receivedAt) || !Number.isFinite(Date.parse(input.receivedAt))) invalid("receivedAt must be an ISO timestamp with a timezone.");
  for (const field of ["to", "cc", "body"]) if (input[field] !== undefined && typeof input[field] !== "string") invalid(`${field} must be a string.`);
  const umr = input.umr === undefined || input.umr === "" ? /\bUMR\s+([A-Za-z0-9][A-Za-z0-9._-]{0,127})\b/i.exec(input.subject)?.[1] : input.umr;
  if (typeof umr !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(umr)) invalid("umr is required, either in the payload or as UMR <reference> in subject.");
  if (!Array.isArray(input.files) || input.files.length < 1 || input.files.length > 20) invalid("Provide between 1 and 20 file attachments.");
  const files = input.files.filter(file => {
    if (!file || typeof file !== "object") invalid("Each file must be an object.");
    return !image(file);
  });
  if (!files.length) invalid("At least one document attachment is required; inline images are ignored.");
  for (const file of files) {
    if (typeof file.name !== "string" || !file.name.trim() || file.name.length > 250 || !allowed.has(extension(file.name))) invalid("Allowed file extensions are .docx, .xlsx, .pdf and .zip.");
    if (typeof file.contentType !== "string" || !file.contentType.trim() || file.contentType.length > 200 || /[\r\n]/.test(file.contentType)) invalid(`Invalid contentType for ${file.name}.`);
    if (!Number.isSafeInteger(file.size) || file.size <= 0) invalid(`Invalid size for ${file.name}.`);
    if (typeof file.contentBytes !== "string" || !file.contentBytes.length || file.contentBytes.length % 4 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(file.contentBytes)) invalid(`Invalid base64 contentBytes for ${file.name}.`);
    const bytes = Buffer.from(file.contentBytes, "base64");
    if (bytes.length !== file.size || bytes.toString("base64") !== file.contentBytes) invalid(`contentBytes does not match the declared size or base64 encoding for ${file.name}.`);
  }
  return { ...input, umr, files };
}
async function decodeFiles(input, { extractZip, safeFileName }) {
  const files = [];
  for (const file of input.files) {
    const content = Buffer.from(file.contentBytes, "base64");
    let entries;
    if (extension(file.name) === ".zip") {
      try { entries = await extractZip(content, { ignoreInlineImages: true }); }
      catch (error) {
        if (error.status === 413) throw new EmailIntakeError(413, error.message);
        throw new EmailIntakeError(400, `Cannot unpack ${file.name}: ${error.status ? error.message : "Invalid ZIP archive."}`);
      }
    } else entries = [{ fileName: file.name, content, size: content.length, contentType: file.contentType }];
    for (const entry of entries) {
      const name = safeFileName(entry.fileName);
      if (extension(name) !== extension(entry.fileName)) invalid(`Invalid attachment filename: ${entry.fileName}.`);
      if (files.some(file => file.name.toLowerCase() === name.toLowerCase())) invalid(`Duplicate attachment filename after normalization: ${name}.`);
      if (name.toLowerCase() === "email.json") invalid("email.json is reserved.");
      files.push({ name, content: entry.content, contentType: entry.contentType, size: entry.content.length,
        role: roleForFile(name), sha256: hash(entry.content).toString("hex") });
    }
  }
  if (!files.length || files.length > 10 || files.reduce((total, file) => total + file.size, 0) > 200 * 1024 * 1024) invalid("Email must expand to 1–10 documents and at most 200 MB.");
  return files;
}
async function senderFor(address) {
  const configuration = JSON.parse(await readFile(new URL("../appsettings/intake-senders.json", import.meta.url), "utf8"));
  const sender = Object.entries(configuration).find(([key]) => key.toLowerCase() === address.toLowerCase())?.[1];
  return { address, displayName: sender?.displayName ?? address, company: sender?.company ?? "Unknown broker" };
}
function json(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  response.end(JSON.stringify(value));
}
const pendingPrefix = ".intake/jobs/";
const defaultOwner = organization.users.find(user => user.id === organization.defaultIntakeOwnerId);
if (!defaultOwner) throw new Error("The configured intake owner is missing from organization users.");
const owner = () => ({ userId: process.env.ATLAS_INTAKE_OWNER_ID ?? defaultOwner.id,
  email: process.env.ATLAS_INTAKE_OWNER_EMAIL ?? `${defaultOwner.localPart}@${organization.emailDomain}` });

export function createEmailIntake(deps) {
  let timer, scanning = false, generation = 0;
  const active = new Set();
  const activeEmailSearch = new Set();
  const log = deps.log ?? ((level, message, fields) => console[level](message, fields));
  const readOptional = async (container, name, options) => {
    try { return await deps.downloadJson(container, name, options); }
    catch (error) { if (error.statusCode === 404) return null; throw error; }
  };
  async function timeline(submissionId, message, evidenceRef, options, batchId) {
    const { submissions } = deps.getBackend();
    const draft = await deps.downloadJson(submissions, `${submissionId}/draft.json`, options);
    draft.intakeTimeline ??= [];
    if (batchId && draft.intakeTimeline.some(event => event.intakeBatchId === batchId && event.message === message)) return draft.intakeTimeline.length;
    draft.intakeTimeline.push({ id: randomUUID(), source: "email", evidenceRef, message, occurredAt: new Date().toISOString(), ...(batchId ? { intakeBatchId: batchId } : {}) });
    draft.updatedAt = new Date().toISOString();
    await deps.uploadJson(submissions, `${submissionId}/draft.json`, draft, options);
    return draft.intakeTimeline.length;
  }
  async function runJob(name) {
    if (active.has(name)) return;
    active.add(name);
    let lease, renewal, lostLease, acquired = false;
    try {
      const { submissions } = deps.getBackend();
      const blob = submissions.getBlockBlobClient(name);
      lease = blob.getBlobLeaseClient();
      try { await lease.acquireLease(60); acquired = true; }
      catch (error) { if ([409, 412].includes(error.statusCode)) return; throw error; }
      renewal = setInterval(() => { void lease.renewLease().catch(error => { lostLease = error; log("error", "Email intake lease renewal failed", { job: name, code: error.code }); }); }, 25_000);
      renewal.unref?.();
      const job = await deps.downloadJson(submissions, name);
      if (job.status === "failed") {
        if (job.reconciliationFailed || !await deps.hasAnalysis(job.bundle.submissionId, job.batchId)) return;
      } else if (!["accepted", "processing", "completed"].includes(job.status)) return;
      if (job.messagePath) {
        const claim = await readOptional(submissions, job.messagePath);
        if (claim?.status !== "accepted" || claim.submissionId !== job.bundle.submissionId) return;
      }
      const save = () => {
        if (lostLease) throw lostLease;
        return blob.uploadData(Buffer.from(JSON.stringify(job)), { conditions: { leaseId: lease.leaseId }, blobHTTPHeaders: { blobContentType: "application/json" } });
      };
      if (deps.refreshReadiness) {
        const readiness = await deps.refreshReadiness(job.bundle, job.actor, job.batchId);
        if (readiness) job.searchStatus = readiness.searchStatus;
      }
      if (job.status === "completed") { await save(); return; }
      const started = Date.now();
      const email = job.bundle.source === "email";
      const label = email ? "Email intake" : "Bundle intake";
      try {
        if (job.status !== "processing") {
          job.status = "processing";
          await save();
        }
        const result = await deps.startIntake(job.bundle, { actor: job.actor, archiveFileId: job.batchId });
        if (result.status === "processing") return;
        job.status = "completed";
        delete job.error;
        delete job.correlationId;
        delete job.reconciliationFailed;
        job.files = result.files.map(file => ({ name: job.bundle.files.find(item => item.fileId === file.fileId)?.name, role: file.documentType }));
        if (email) job.timelineCount = await timeline(job.bundle.submissionId, "Email intake completed; document gaps and findings are available for review.", job.internetMessageId, undefined, job.batchId);
      } catch (error) {
        if (lostLease) throw lostLease;
        job.status = "failed";
        job.reconciliationFailed = true;
        job.error = "The intake pipeline failed. Review server logs with the correlation ID.";
        job.correlationId ??= randomUUID();
        for (const file of job.bundle.files) {
          const metadata = await deps.downloadJson(submissions, `${job.bundle.submissionId}/files/${file.fileId}.json`);
          if (metadata.state !== "failed") {
            metadata.state = "failed";
            metadata.error = `${job.error} Correlation: ${job.correlationId}`;
            await deps.saveFileMetadata(submissions, metadata);
          }
        }
        if (email) job.timelineCount = await timeline(job.bundle.submissionId, `Email intake failed · correlation ${job.correlationId}`, job.internetMessageId, undefined, job.batchId);
        log("error", `${label} background failure`, { submissionId: job.bundle.submissionId, umr: job.bundle.umr, correlationId: job.correlationId, code: error.code ?? error.status ?? error.name });
      }
      await save();
      deps.emit(job.bundle, job.actor, "submission.updated");
      log("info", `${label} finished`, { submissionId: job.bundle.submissionId, umr: job.bundle.umr, status: job.status, durationMs: Date.now() - started });
    } finally {
      clearInterval(renewal);
      if (acquired) await lease.releaseLease().catch(error => log("error", "Email intake lease release failed", { job: name, code: error.code }));
      active.delete(name);
    }
  }
  async function runPending() {
    if (scanning) return;
    scanning = true;
    try {
      const { submissions } = deps.getBackend();
      if (deps.indexEmail) for await (const item of submissions.listBlobsFlat({ prefix: ".intake/search-email/" })) {
        if (activeEmailSearch.size >= 2) break;
        const job = await deps.downloadJson(submissions, item.name);
        if (["pending", "processing"].includes(job.status)) {
          void runEmailSearch(item.name).catch(error => log("error", "Email Search job failed", { job: item.name, code: error.code ?? error.name }));
        }
      }
      for await (const item of submissions.listBlobsFlat({ prefix: pendingPrefix })) {
        const job = await deps.downloadJson(submissions, item.name);
        if (["accepted", "processing"].includes(job.status) ||
          (job.status === "completed" && job.searchStatus === "indexing") ||
          (job.status === "failed" && !job.reconciliationFailed && await deps.hasAnalysis(job.bundle.submissionId, job.batchId))) {
          await runJob(item.name).catch(error => log("error", "Intake job could not run", { job: item.name, code: error.code ?? error.name }));
        }
        async function runEmailSearch(name) {
          if (activeEmailSearch.has(name)) return;
          activeEmailSearch.add(name);
          let lease, renewal, acquired = false, lostLease;
          try {
            const { submissions } = deps.getBackend(), blob = submissions.getBlockBlobClient(name);
            lease = blob.getBlobLeaseClient();
            try { await lease.acquireLease(60); acquired = true; }
            catch (error) { if ([409, 412].includes(error.statusCode)) return; throw error; }
            renewal = setInterval(() => {
              void lease.renewLease().catch(error => { lostLease = error; log("error", "Email Search lease renewal failed", { job: name, code: error.code }); });
            }, 25_000);
            renewal.unref?.();
            const job = await deps.downloadJson(submissions, name);
            if (!["pending", "processing"].includes(job.status)) return;
            const save = () => {
              if (lostLease) throw lostLease;
              return blob.uploadData(Buffer.from(JSON.stringify(job)), { conditions: { leaseId: lease.leaseId }, blobHTTPHeaders: { blobContentType: "application/json" } });
            };
            job.status = "processing";
            await save();
            const started = Date.now();
            try {
              job.chunkCounts = await deps.indexEmail(job.bundle);
              job.status = "ready";
            } catch (error) {
              job.status = "failed";
              log("error", "Email Search indexing failed", { submissionId: job.bundle.submissionId, code: error.status ?? error.name });
            }
            job.durationSeconds = (Date.now() - started) / 1000;
            await save();
            log("info", "Email Search indexing finished", { submissionId: job.bundle.submissionId, status: job.status, chunkCounts: job.chunkCounts, durationSeconds: job.durationSeconds });
          } finally {
            clearInterval(renewal);
            if (acquired) await lease.releaseLease().catch(error => log("error", "Email Search lease release failed", { job: name, code: error.code }));
            activeEmailSearch.delete(name);
          }
        }
      }
    } finally { scanning = false; }
  }
  async function saveBundleJob(bundle, { actor, archiveFileId }) {
    const { submissions } = deps.getBackend();
    const name = `${pendingPrefix}${bundle.submissionId}/${archiveFileId}.json`;
    const job = { bundle, actor, batchId: archiveFileId, status: "accepted",
      files: bundle.files.map(file => ({ name: file.name, role: file.role })) };
    try {
      await deps.uploadJson(submissions, name, job, { conditions: { ifNoneMatch: "*" } });
    } catch (error) {
      if (![409, 412].includes(error.statusCode)) throw error;
      const existing = await deps.downloadJson(submissions, name);
      if (existing.actor.userId !== actor.userId ||
        existing.bundle.files.map(file => file.fileId).join() !== bundle.files.map(file => file.fileId).join()) {
        throw new EmailIntakeError(409, "This bundle is already queued with a different selection of documents.");
      }
    }
    return { status: "processing", fileIds: bundle.files.map(file => file.fileId) };
  }
  async function queueBundle(bundle, options) {
    const result = await saveBundleJob(bundle, options);
    start();
    return result;
  }
  function start() {
    if (timer) return;
    const currentGeneration = ++generation;
    timer = setInterval(() => { void runPending().catch(error => log("error", "Intake recovery failed", { code: error.code ?? error.name })); }, 2000);
    timer.unref?.();
    if (deps.pendingUploads) {
      void (async () => {
        for await (const pending of deps.pendingUploads()) {
          if (currentGeneration !== generation) return;
          await saveBundleJob(pending.bundle, pending.options);
        }
      })().catch(error => log("error", "Pending ZIP intake recovery failed", { code: error.code ?? error.name }));
    }
  }
  async function accept(request, response) {
    const started = Date.now(), signal = AbortSignal.timeout(4500);
    const input = validateEmail(await readEmailBody(request));
    const { submissions } = deps.getBackend();
    const messagePath = `.intake/messages/${hash(input.internetMessageId).toString("hex")}.json`;
    const existing = await readOptional(submissions, messagePath, { abortSignal: signal });
    if (existing) {
      if (existing.status !== "accepted") throw new EmailIntakeError(409, "This message is still being saved or a prior save failed. Retry shortly.");
      json(response, 200, { submissionId: existing.submissionId, status: "duplicate" });
      return;
    }
    const files = await decodeFiles(input, deps), sender = await senderFor(input.from);
    const submissionId = deps.createSubmissionId(), batchId = randomUUID(), actor = owner();
    let claimed = false;
    const paths = [];
    try {
      try {
        await deps.uploadJson(submissions, messagePath, { submissionId, status: "saving", createdAt: new Date().toISOString() }, { conditions: { ifNoneMatch: "*" }, abortSignal: signal });
        claimed = true;
      } catch (error) {
        if (![409, 412].includes(error.statusCode)) throw error;
        const duplicate = await deps.downloadJson(submissions, messagePath, { abortSignal: signal });
        if (duplicate.status !== "accepted") throw new EmailIntakeError(409, "This message is being saved. Retry shortly.");
        json(response, 200, { submissionId: duplicate.submissionId, status: "duplicate" });
        return;
      }
      let folder;
      for (let offset = 0; offset < 60; offset++) {
        const timestamp = new Date(started + offset * 1000).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
        folder = `submissions/${input.umr}/${timestamp}`;
        try {
          await deps.uploadJson(submissions, `${folder}/.reservation.json`, { submissionId }, { conditions: { ifNoneMatch: "*" }, abortSignal: signal });
          paths.push(`${folder}/.reservation.json`);
          break;
        } catch (error) { if (offset === 59 || ![409, 412].includes(error.statusCode)) throw error; }
      }
      const prepared = await Promise.allSettled(files.map(async file => {
        const blobPath = `${folder}/${file.name}`, blob = submissions.getBlockBlobClient(blobPath), fileId = randomUUID();
        paths.push(blobPath);
        await blob.uploadData(file.content, { abortSignal: signal, conditions: { ifNoneMatch: "*" }, blobHTTPHeaders: { blobContentType: file.contentType } });
        const metadata = { submissionId, fileId, fileName: file.name, contentType: file.contentType, size: file.size, sha256: file.sha256,
          blobName: blobPath, blobUrl: blob.url, documentType: file.role, state: "uploaded", createdBy: actor, createdAt: input.receivedAt };
        paths.push(`${submissionId}/files/${fileId}.json`);
        await deps.saveFileMetadata(submissions, metadata, { abortSignal: signal });
        return { metadata, file: { name: file.name, contentType: file.contentType, size: file.size, blobPath, role: file.role, fileId } };
      }));
      const failure = prepared.find(result => result.status === "rejected");
      if (failure) throw failure.reason;
      const bundle = { submissionId, source: "email", umr: input.umr, receivedAt: input.receivedAt, sender, subject: input.subject,
        emailBodyHtml: input.body ?? "", files: prepared.map(result => result.value.file) };
      const message = `Submission received by email from ${sender.displayName}, ${sender.company} · UMR ${input.umr} · ${bundle.files.length} files`;
      const draft = { submissionId, status: "draft", createdBy: actor, createdAt: input.receivedAt, updatedAt: new Date().toISOString(), savedAt: new Date().toISOString(),
        source: "email", sender, receivedAt: input.receivedAt, internetMessageId: input.internetMessageId,
        treatyDetails: { umr: input.umr, broker: sender.company }, treatyDetailsConfirmed: false,
        intakeTimeline: [{ id: randomUUID(), source: "email", evidenceRef: input.internetMessageId, message, occurredAt: input.receivedAt }] };
      const descriptors = prepared.map(result => result.value.metadata);
      const archive = { submissionId, fileId: batchId, fileName: "Email submission", includeInManifest: false, state: "expanded_archive",
        createdBy: actor, processingFiles: descriptors, createdAt: input.receivedAt };
      const email = Object.fromEntries(["from", "to", "cc", "subject", "receivedAt", "internetMessageId", "body"].map(field => [field, input[field] ?? ""]));
      const job = { bundle, actor, batchId, messagePath, internetMessageId: input.internetMessageId, status: "accepted", timelineCount: 1,
        files: bundle.files.map(file => ({ name: file.name, role: file.role })) };
      for (const [path, value] of [[`${folder}/email.json`, email], [`${submissionId}/draft.json`, draft],
        [`${submissionId}/files/${batchId}.json`, archive], [`${pendingPrefix}${submissionId}.json`, job]]) {
        await deps.uploadJson(submissions, path, value, { conditions: { ifNoneMatch: "*" }, abortSignal: signal });
        paths.push(path);
      }
      const emailSearchPath = `.intake/search-email/${submissionId}.json`;
      if (deps.indexEmail) {
        await deps.uploadJson(submissions, emailSearchPath, { bundle, status: "pending" },
          { conditions: { ifNoneMatch: "*" }, abortSignal: signal });
        paths.push(emailSearchPath);
      }
      await deps.uploadJson(submissions, messagePath, { submissionId, status: "accepted" }, { abortSignal: signal });
      log("info", "Email submission accepted", { submissionId, umr: input.umr, files: files.map(file => ({ name: file.name, size: file.size })), durationMs: Date.now() - started });
      json(response, 202, { submissionId, status: "accepted", files: job.files });
      start();
      if (deps.indexEmail) void runEmailSearch(emailSearchPath).catch(error =>
        log("error", "Email Search could not start", { submissionId, code: error.code ?? error.name }));
      try { deps.emit(bundle, actor, "submission.received"); }
      catch (error) { log("error", "Email receipt event delivery failed", { submissionId, code: error.code ?? error.name }); }
    } catch (error) {
      if (!(error instanceof EmailIntakeError)) {
        const correlationId = randomUUID();
        log("error", "Email intake storage failure", { submissionId, umr: input.umr, correlationId, code: error.code ?? error.name, durationMs: Date.now() - started });
        json(response, 500, { error: "Submission could not be saved to private storage.", correlationId });
      }
      if (claimed) {
        for (const path of paths.reverse()) {
          try { await submissions.deleteBlob(path); }
          catch (cleanupError) { if (cleanupError.statusCode !== 404) log("error", "Email staging cleanup failed", { submissionId, path, code: cleanupError.code }); }
        }
        try { await submissions.deleteBlob(messagePath); }
        catch (cleanupError) { log("error", "Email deduplication cleanup failed", { submissionId, code: cleanupError.code }); }
      }
      if (error instanceof EmailIntakeError) throw error;
    }
  }
  async function retry(submissionId, response) {
    const { submissions } = deps.getBackend();
    const name = `${pendingPrefix}${submissionId}.json`;
    const options = { abortSignal: AbortSignal.timeout(4500) };
    if (!await readOptional(submissions, name, options)) throw new EmailIntakeError(404, "Email submission was not found.");
    const blob = submissions.getBlockBlobClient(name), lease = blob.getBlobLeaseClient();
    try { await lease.acquireLease(60, options); }
    catch (error) {
      if ([409, 412].includes(error.statusCode)) throw new EmailIntakeError(409, "Email intake is already running. Check its status before retrying.");
      throw error;
    }
    try {
      const job = await deps.downloadJson(submissions, name, options);
      if (job.status !== "failed") throw new EmailIntakeError(409, "Only failed email intake jobs can be retried.");
      const archive = await deps.downloadJson(submissions, `${submissionId}/files/${job.batchId}.json`, options);
      const batchId = randomUUID();
      await deps.saveFileMetadata(submissions, {
        ...archive, fileId: batchId, state: "expanded_archive", createdAt: new Date().toISOString(),
      }, { ...options, conditions: { ifNoneMatch: "*" } });
      job.timelineCount = await timeline(submissionId, `Email intake retry requested · batch ${batchId}`, job.internetMessageId, options);
      job.batchId = batchId;
      job.status = "accepted";
      job.retryCount = (job.retryCount ?? 0) + 1;
      delete job.error;
      delete job.correlationId;
      delete job.reconciliationFailed;
      await blob.uploadData(Buffer.from(JSON.stringify(job)), {
        ...options, conditions: { leaseId: lease.leaseId }, blobHTTPHeaders: { blobContentType: "application/json" },
      });
      log("info", "Email intake retry accepted", { submissionId, batchId, retryCount: job.retryCount });
      json(response, 202, { submissionId, status: job.status, files: job.files });
      start();
    } finally {
      await lease.releaseLease().catch(error => log("error", "Email intake retry lease release failed", { job: name, code: error.code }));
    }
  }
  async function handle(request, response, pathname) {
    const match = /^\/api\/intake\/submissions(?:\/([A-Za-z0-9._-]{1,128})(\/retry)?)?$/.exec(pathname);
    if (!match) return false;
    try {
      authorizeIntake(request);
      if (request.method === "POST" && !match[1]) await accept(request, response);
      else if (request.method === "POST" && match[2]) await retry(match[1], response);
      else if (request.method === "GET" && match[1] && !match[2]) {
        const job = await readOptional(deps.getBackend().submissions, `${pendingPrefix}${match[1]}.json`);
        if (!job) throw new EmailIntakeError(404, "Email submission was not found.");
        json(response, 200, { status: job.status, files: job.files, timelineCount: job.timelineCount, ...(job.error ? { error: job.error, correlationId: job.correlationId } : {}) });
      } else json(response, 405, { error: "Method not allowed." });
    } catch (error) {
      if (!(error instanceof EmailIntakeError)) {
        const correlationId = randomUUID();
        log("error", "Email intake request failed", { correlationId, code: error.code ?? error.name });
        json(response, 500, { error: "Email intake is unavailable.", correlationId });
      } else json(response, error.status, { error: error.message });
    }
    return true;
  }
  return { handle, start, stop: () => { clearInterval(timer); timer = undefined; generation++; }, runPending, runJob, queueBundle };
}
