import { mkdir, open, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { validateContract } from "./contract-validator.mjs";
import { approvalStateId, initialBindState, termsSnapshotHash } from "./bind-workflow.mjs";
import { authorityMatrix, BindError, normalizeUpn } from "./bind-authority.mjs";
import { createAuditEvent } from "./governance-workflow.mjs";

const missing = error => error.code === "ENOENT" || error.code === 404 || error.statusCode === 404;
const systemFields = new Set(["_etag", "_rid", "_self", "_attachments", "_ts"]);
const clean = value => Object.fromEntries(Object.entries(value).filter(([key]) => !systemFields.has(key)));
const validId = id => {
  if (!/^bind-[A-Za-z0-9._-]{1,250}$/.test(id)) throw new BindError(400, "The bind state ID is invalid.");
  return id;
};
const conflict = () => new BindError(409, "The treaty or approval changed. Refresh before trying again.");

export class BindRepository {
  constructor({ container = null, blobs = null, directory = join("data", "runs") } = {}) {
    this.container = container;
    this.blobs = blobs;
    this.directory = join(directory, "binding");
  }

  async journal(id) {
    validId(id);
    try {
      if (this.blobs) {
        const response = await this.blobs.getBlobClient(`binding/${id}.json`).download();
        const parts = [];
        for await (const part of response.readableStreamBody) parts.push(Buffer.from(part));
        if (!response.etag) throw new BindError(503, "The bind store did not provide a concurrency token.");
        return { ...JSON.parse(Buffer.concat(parts).toString("utf8")), etag: response.etag };
      }
      const journal = JSON.parse(await readFile(join(this.directory, `${id}.json`), "utf8"));
      return { ...journal, etag: String(journal.state.revision) };
    } catch (error) {
      if (!missing(error)) throw error;
      return null;
    }
  }

  async readState(id, partitionKey) {
    const saved = await this.readStoredState(id, partitionKey);
    if (!saved || saved.document.schemaVersion === "1.13.0") return saved;
    const old = saved.document;
    if (old.schemaVersion !== "1.12.0") throw new BindError(409, "The stored quote lifecycle version is unsupported. No records were changed.");
    const demoBound = old.status === "BOUND" && authorityMatrix.demoTreatyIds.includes(old.treatyId);
    const state = { ...initialBindState(old.currentDraft), ...old, schemaVersion: "1.13.0", revision: old.revision + 1,
      status: old.status === "UNDERWRITING" ? "DRAFT" : demoBound ? "QUOTE_APPROVED" : old.status,
      approvedSnapshot: old.status === "BOUND" ? old.boundSnapshot : null,
      approvedTermsHash: old.boundSnapshot ? termsSnapshotHash(old.boundSnapshot) : null,
      boundSnapshot: demoBound ? null : old.boundSnapshot,
      boundBy: old.status === "BOUND" && !demoBound ? old.decision?.decidedBy ?? null : null,
      boundAt: old.status === "BOUND" && !demoBound ? old.decision?.decidedAt ?? null : null };
    state.auditEvents = [...state.auditEvents, createAuditEvent({
      eventId: `${id}-r${state.revision}-QuoteLifecycleMigrated`, treatyId: state.treatyId,
      correlationId: state.currentDraft.correlationId, type: "QuoteLifecycleMigrated",
      actor: { type: "system", name: "quote-lifecycle-migration" },
      payload: { previousStatus: old.status, status: state.status, termsHash: state.approvedTermsHash,
        reason: demoBound ? "Legacy demo bind is quote approval only; underwriter release and firm order are required." : "Quote lifecycle schema migration." },
    })];
    await this.commit(state, saved.etag);
    return this.readStoredState(id, partitionKey);
  }

  async readStoredState(id, partitionKey) {
    validId(id);
    if (this.container) {
      try {
        const { resource } = await this.container.item(id, partitionKey).read();
        if (!resource) return null;
        if (!resource._etag) throw new BindError(503, "The bind store did not provide a concurrency token.");
        return { document: clean(resource), etag: resource._etag };
      } catch (error) { if (!missing(error)) throw error; return null; }
    }
    const journal = await this.journal(id);
    if (!journal) return null;
    return journal.state.partitionKey === partitionKey ? { document: journal.state, etag: journal.etag } : null;
  }

  async readApproval(id, partitionKey) {
    const stateId = approvalStateId(id);
    if (this.container) {
      try {
        const { resource } = await this.container.item(id, partitionKey).read();
        return resource?.docType === "BindApproval" ? { ...clean(resource), schemaVersion: "1.13.0" } : null;
      } catch (error) { if (!missing(error)) throw error; return null; }
    }
    const journal = await this.journal(stateId);
    if (!journal) return null;
    const approval = journal.state.partitionKey === partitionKey ? journal.approvals[id] : null;
    return approval ? { ...approval, schemaVersion: "1.13.0" } : null;
  }

  async commit(state, expectedEtag, approval = null, createApproval = false) {
    validId(state.id);
    validateContract("treaty-bind-state", state);
    validateContract("terms-draft", state.currentDraft);
    if (approval) validateContract("bind-approval", approval);
    if (this.container) {
      const operations = [{ operationType: expectedEtag ? "Replace" : "Create", resourceBody: state,
        ...(expectedEtag ? { id: state.id, ifMatch: expectedEtag } : {}) }];
      if (approval) operations.push({ operationType: createApproval ? "Create" : "Replace",
        resourceBody: approval, ...(!createApproval ? { id: approval.id } : {}) });
      const documents = [state, ...(approval ? [approval] : [])];
      if (Buffer.byteLength(JSON.stringify(operations)) > 1_800_000) {
        throw new BindError(409, "The atomic bind write exceeds the safe Cosmos batch size.");
      }
      for (const document of documents) {
        if (Buffer.byteLength(JSON.stringify(document)) > 1_800_000) throw new BindError(409, "The bind audit record exceeds the safe Cosmos document size.");
      }
      let response;
      try { response = await this.container.items.batch(operations, state.partitionKey); }
      catch (error) {
        if ([409, 412, 424].includes(error.code) || [409, 412, 424].includes(error.statusCode)) throw conflict();
        throw error;
      }
      if (response.code >= 400 || response.result?.some(item => item.statusCode >= 400)) {
        if ([409, 412, 424].includes(response.code) || response.result?.some(item => [409, 412, 424].includes(item.statusCode))) throw conflict();
        throw new BindError(503, `The atomic bind write failed (HTTP ${response.code}).`);
      }
      return;
    }
    if (this.blobs) {
      const journal = await this.journal(state.id);
      if ((journal?.etag ?? null) !== (expectedEtag ?? null)) throw conflict();
      const approvals = { ...journal?.approvals, ...(approval ? { [approval.id]: approval } : {}) };
      try {
        await this.blobs.getBlockBlobClient(`binding/${state.id}.json`).uploadData(Buffer.from(JSON.stringify({ state, approvals })), {
          blobHTTPHeaders: { blobContentType: "application/json" },
          conditions: expectedEtag ? { ifMatch: expectedEtag } : { ifNoneMatch: "*" },
        });
      } catch (error) {
        if ([409, 412].includes(error.statusCode)) throw conflict();
        throw error;
      }
      return;
    }
    await mkdir(this.directory, { recursive: true });
    const lockPath = join(this.directory, `${state.id}.lock`);
    let lock;
    for (let attempt = 0; !lock; attempt++) {
      try { lock = await open(lockPath, "wx"); }
      catch (error) {
        if (error.code !== "EEXIST") throw error;
        if (attempt === 5) throw conflict();
        await new Promise(resolve => setTimeout(resolve, 10 * (attempt + 1)));
      }
    }
    const temporary = join(this.directory, `${state.id}.${randomUUID()}.tmp`);
    try {
      const journal = await this.journal(state.id);
      if ((journal?.etag ?? null) !== (expectedEtag ?? null)) throw conflict();
      const approvals = { ...journal?.approvals, ...(approval ? { [approval.id]: approval } : {}) };
      await writeFile(temporary, JSON.stringify({ state, approvals }));
      await rename(temporary, join(this.directory, `${state.id}.json`));
    } finally {
      await lock.close();
      await rm(lockPath);
      await rm(temporary, { force: true });
    }
  }

  async pendingApprovals(upn, continuation = undefined) {
    if (this.container) {
      const response = await this.container.items.query({
        query: "SELECT * FROM c WHERE c.docType = @type AND c.status = @status AND c.assignedApprover.normalizedUpn = @upn",
        parameters: [{ name: "@type", value: "BindApproval" }, { name: "@status", value: "PENDING" },
          { name: "@upn", value: normalizeUpn(upn) }],
      }, { maxItemCount: 20, ...(continuation ? { continuationToken: continuation } : {}) }).fetchNext();
      return { approvals: response.resources.map(item => ({ ...clean(item), schemaVersion: "1.13.0" })), continuation: response.continuationToken ?? null };
    }
    const approvals = [];
    if (this.blobs) {
      for await (const blob of this.blobs.listBlobsFlat({ prefix: "binding/" })) {
        if (!blob.name.endsWith(".json")) continue;
        const id = blob.name.slice("binding/".length, -".json".length);
        const journal = await this.journal(id);
        approvals.push(...Object.values(journal?.approvals ?? {}));
      }
    } else {
      let files;
      try { files = await readdir(this.directory); }
      catch (error) { if (!missing(error)) throw error; files = []; }
      for (const file of files.filter(name => name.endsWith(".json"))) {
        const journal = await this.journal(file.slice(0, -".json".length));
        approvals.push(...Object.values(journal?.approvals ?? {}));
      }
    }
    const pending = approvals.filter(item => item.status === "PENDING" &&
      normalizeUpn(item.assignedApprover.upn) === normalizeUpn(upn))
      .sort((left, right) => right.requestedAt.localeCompare(left.requestedAt));
    const offset = continuation === undefined ? 0 : Number(continuation);
    if (!Number.isSafeInteger(offset) || offset < 0) throw new BindError(400, "Invalid approval continuation.");
    return { approvals: pending.slice(offset, offset + 20), continuation: pending.length > offset + 20 ? String(offset + 20) : null };
  }
}
