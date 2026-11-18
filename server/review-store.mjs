import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, open, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { canonicalJson } from "./governance-workflow.mjs";
import { validateContract } from "./contract-validator.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");
const key = value => digest(String(value));
const clean = value => JSON.parse(JSON.stringify(value));
const GENESIS = "";

export class ReviewError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function eventHash(event) {
  const { eventHash: ignored, ...body } = event;
  void ignored;
  return `sha256:${digest(event.previousHash + canonicalJson(body))}`;
}

export function verifyTrail(events, head) {
  let previousHash = GENESIS;
  let brokenAt = null;
  const ids = new Set();
  for (let index = 0; index < events.length; index++) {
    const event = events[index];
    if (event.sequence !== index + 1 || event.previousHash !== previousHash ||
        event.eventHash !== eventHash(event) || ids.has(event.eventId)) {
      brokenAt = index + 1;
      break;
    }
    ids.add(event.eventId);
    previousHash = event.eventHash;
  }
  if (brokenAt === null && ((head?.sequence ?? 0) !== events.length || (head?.hash ?? GENESIS) !== previousHash)) {
    brokenAt = events.length + 1;
  }
  return {
    verified: brokenAt === null, eventCount: events.length, headHash: head?.hash ?? GENESIS,
    brokenAt, legacyEventCount: events.filter(event => event.legacy).length,
    scope: "Integrity since capture; imported history is not retroactively attested.",
  };
}

// Each event is immutable. Only the small head is conditionally replaced.
export class ReviewStore {
  constructor({ container = null, blobs = null, directory = join("data", "runs"), now = () => new Date().toISOString() } = {}) {
    this.container = container;
    this.blobs = blobs;
    this.directory = join(directory, "review");
    this.now = now;
  }

  partition(treatyId) { return `review:${treatyId}`; }
  blobName(treatyId, id) { return `review/${key(treatyId)}/${id}.json`; }
  fileName(treatyId, id) { return join(this.directory, key(treatyId), `${id}.json`); }

  async read(treatyId, id) {
    try {
      if (this.container) {
        const { resource } = await this.container.item(id, this.partition(treatyId)).read();
        return resource ? { body: resource.body, etag: resource._etag } : null;
      }
      if (this.blobs) {
        const response = await this.blobs.getBlobClient(this.blobName(treatyId, id)).download();
        const chunks = [];
        for await (const chunk of response.readableStreamBody) chunks.push(Buffer.from(chunk));
        return { body: JSON.parse(Buffer.concat(chunks).toString("utf8")), etag: response.etag };
      }
      return { body: JSON.parse(await readFile(this.fileName(treatyId, id), "utf8")), etag: null };
    } catch (error) {
      if (error.code === "ENOENT" || error.code === 404 || error.statusCode === 404) return null;
      throw error;
    }
  }

  async create(treatyId, id, type, body) {
    try {
      if (this.container) {
        await this.container.items.create({ id, partitionKey: this.partition(treatyId), docType: type, body });
      } else if (this.blobs) {
        await this.blobs.getBlockBlobClient(this.blobName(treatyId, id)).uploadData(Buffer.from(JSON.stringify(body)), {
          conditions: { ifNoneMatch: "*" }, blobHTTPHeaders: { blobContentType: "application/json" },
        });
      } else {
        await mkdir(join(this.directory, key(treatyId)), { recursive: true });
        const temporary = this.fileName(treatyId, `${id}-${randomUUID()}.tmp`);
        try {
          await writeFile(temporary, JSON.stringify(body), { flag: "wx" });
          await link(temporary, this.fileName(treatyId, id));
        } finally { await rm(temporary, { force: true }); }
      }
    } catch (error) {
      if (error.code !== "EEXIST" && ![409, 412].includes(error.code) && ![409, 412].includes(error.statusCode)) throw error;
      const saved = await this.read(treatyId, id);
      if (!saved || canonicalJson(saved.body) !== canonicalJson(body)) {
        throw new ReviewError(409, "An immutable review record conflicts with its previously captured content.");
      }
    }
  }

  async list(treatyId, type, prefix) {
    if (this.container) {
      const { resources } = await this.container.items.query({
        query: "SELECT c.body FROM c WHERE c.partitionKey = @partition AND c.docType = @type",
        parameters: [{ name: "@partition", value: this.partition(treatyId) }, { name: "@type", value: type }],
      }, { partitionKey: this.partition(treatyId) }).fetchAll();
      return resources.map(row => row.body);
    }
    const names = [];
    if (this.blobs) {
      for await (const blob of this.blobs.listBlobsFlat({ prefix: `review/${key(treatyId)}/${prefix}` })) {
        if (blob.name.endsWith(".json")) names.push(blob.name.split("/").at(-1).slice(0, -5));
      }
    } else {
      try { names.push(...(await readdir(join(this.directory, key(treatyId))))
        .filter(name => name.startsWith(prefix) && name.endsWith(".json")).map(name => name.slice(0, -5))); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    return Promise.all(names.map(async id => {
      const record = await this.read(treatyId, id);
      if (!record) throw new ReviewError(409, "A captured review record is missing.");
      return record.body;
    }));
  }

  async trail(treatyId) {
    const head = await this.read(treatyId, "head");
    let events;
    if (this.container) {
      const { resources } = await this.container.items.query({
        query: "SELECT c.body FROM c WHERE c.partitionKey = @partition AND c.docType = @type AND c.body.sequence <= @head",
        parameters: [{ name: "@partition", value: this.partition(treatyId) },
          { name: "@type", value: "ReviewEvent" }, { name: "@head", value: head?.body.sequence ?? Number.MAX_SAFE_INTEGER }],
      }, { partitionKey: this.partition(treatyId) }).fetchAll();
      events = resources.map(row => row.body).sort((a, b) => a.sequence - b.sequence);
    } else if (!this.blobs) {
      const records = await this.list(treatyId, "ReviewEvent", "event-");
      const byHash = new Map(records.map(event => [event.eventHash, event]));
      events = [];
      let hash = head?.body.hash ?? GENESIS;
      const visited = new Set();
      while (hash && !visited.has(hash)) {
        visited.add(hash);
        const event = byHash.get(hash);
        if (!event) break;
        events.push(event);
        hash = event.previousHash;
      }
      events.reverse();
      if (!head && records.length) events = records;
    } else {
      events = [];
      let hash = head?.body.hash ?? GENESIS;
      const visited = new Set();
      while (hash && !visited.has(hash)) {
        visited.add(hash);
        const record = await this.read(treatyId, `event-${hash.replace("sha256:", "")}`);
        if (!record) break;
        events.push(record.body);
        hash = record.body.previousHash;
      }
      events.reverse();
      if (!head) events = await this.list(treatyId, "ReviewEvent", "event-");
    }
    return { events, verification: verifyTrail(events, head?.body), head };
  }

  async append(treatyId, input) {
    const source = clean(input);
    for (let attempt = 0; attempt < 12; attempt++) {
      let lock;
      const lockPath = this.fileName(treatyId, "head-lock");
      try {
        if (!this.container && !this.blobs) {
          await mkdir(join(this.directory, key(treatyId)), { recursive: true });
          try { lock = await open(lockPath, "wx"); }
          catch (error) {
            if (error.code !== "EEXIST") throw error;
            await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
            continue;
          }
        }
        const { events, verification, head } = await this.trail(treatyId);
        if (!verification.verified) throw new ReviewError(409, "The decision trail is broken; no event was appended.");
        const existing = events.find(event => event.eventId === source.eventId);
        if (existing) {
          const fields = ["runId", "occurredAt", "actor", "action", "objectId", "before", "after", "reason", "model", "governance", "valueIds"];
          if (fields.some(field => canonicalJson(existing[field]) !== canonicalJson(source[field]))) {
            throw new ReviewError(409, "An audit event ID was reused for a different decision.");
          }
          return existing;
        }
        const event = { ...source, schemaVersion: "1.14.0", treatyId,
          sequence: (head?.body.sequence ?? 0) + 1, recordedAt: this.now(),
          previousHash: head?.body.hash ?? GENESIS };
        event.eventHash = eventHash(event);
        validateContract("review-evidence", event, "DecisionTrailEvent");
        const nextHead = { sequence: event.sequence, hash: event.eventHash };
        const id = `event-${event.eventHash.slice(7)}`;
        if (this.container) {
          const response = await this.container.items.batch([
            { operationType: "Create", resourceBody: { id, partitionKey: this.partition(treatyId), docType: "ReviewEvent", body: event } },
            { operationType: head ? "Replace" : "Create", ...(head ? { id: "head", ifMatch: head.etag } : {}),
              resourceBody: { id: "head", partitionKey: this.partition(treatyId), docType: "ReviewHead", body: nextHead } },
          ], this.partition(treatyId));
          const statuses = [response.code, ...(response.result ?? []).map(item => item.statusCode)];
          if (statuses.some(status => [409, 412, 424].includes(status))) continue;
          if (statuses.some(status => status >= 400)) throw new ReviewError(503, "The audit transaction could not be committed.");
        } else {
          await this.create(treatyId, id, "ReviewEvent", event);
          if (this.blobs) {
            try {
              await this.blobs.getBlockBlobClient(this.blobName(treatyId, "head")).uploadData(Buffer.from(JSON.stringify(nextHead)), {
                conditions: head ? { ifMatch: head.etag } : { ifNoneMatch: "*" },
                blobHTTPHeaders: { blobContentType: "application/json" },
              });
            } catch (error) {
              if ([409, 412].includes(error.statusCode)) continue;
              throw error;
            }
          } else {
            const temporary = this.fileName(treatyId, `head-${randomUUID()}.tmp`);
            try {
              await writeFile(temporary, JSON.stringify(nextHead), { flag: "wx" });
              await rename(temporary, this.fileName(treatyId, "head"));
            } finally { await rm(temporary, { force: true }); }
          }
        }
        return event;
      } catch (error) {
        if (this.container && ([409, 412, 424].includes(error.code) || [409, 412, 424].includes(error.statusCode))) continue;
        throw error;
      } finally {
        if (lock) { await lock.close(); await rm(lockPath); }
      }
    }
    throw new ReviewError(409, "The decision trail is busy. Retry the action without changing its request.");
  }

  async saveValues(treatyId, values) {
    for (const value of values) {
      validateContract("review-evidence", value, "ValueProvenance");
      if (value.treatyId !== treatyId) throw new ReviewError(409, "Provenance belongs to a different treaty.");
      await this.create(treatyId, value.valueId, "ReviewValue", value);
    }
  }

  async values(treatyId) { return this.list(treatyId, "ReviewValue", "value-"); }

  async value(treatyId, { valueId, artifactId, path }) {
    if (valueId) {
      if (!/^value-[a-f0-9]{64}$/.test(valueId)) throw new ReviewError(400, "The value reference is invalid.");
      return (await this.read(treatyId, valueId))?.body ?? null;
    }
    if (!artifactId || typeof path !== "string" || !path.startsWith("/")) throw new ReviewError(400, "An artifact and value path are required.");
    if (this.container) {
      const { resources } = await this.container.items.query({
        query: "SELECT c.body FROM c WHERE c.partitionKey = @partition AND c.docType = @type AND c.body.artifactId = @artifact AND c.body.path = @path",
        parameters: [{ name: "@partition", value: this.partition(treatyId) }, { name: "@type", value: "ReviewValue" },
          { name: "@artifact", value: artifactId }, { name: "@path", value: path }],
      }, { partitionKey: this.partition(treatyId) }).fetchAll();
      if (resources.length > 1) throw new ReviewError(409, "The artifact has multiple captured revisions. Choose a value from the Decision trail.");
      return resources[0]?.body ?? null;
    }
    const matches = (await this.values(treatyId)).filter(value => value.artifactId === artifactId && value.path === path);
    if (matches.length > 1) throw new ReviewError(409, "The artifact has multiple captured revisions. Choose a value from the Decision trail.");
    return matches[0] ?? null;
  }
}

export function reviewCsv(events, verification = null) {
  const fields = ["schemaVersion", "eventId", "treatyId", "sequence", "occurredAt", "recordedAt", "runId", "actor", "action", "objectId", "before", "after",
    "reason", "model", "governance", "valueIds", "legacy", "previousHash", "eventHash"];
  const integrityFields = ["trailVerified", "trailHeadHash", "trailBrokenAt", "trailScope"];
  const cell = value => {
    const text = value === null || value === undefined ? "" : typeof value === "object" ? canonicalJson(value) : String(value);
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const integrity = verification ? {
    trailVerified: verification.verified, trailHeadHash: verification.headHash,
    trailBrokenAt: verification.brokenAt, trailScope: verification.scope,
  } : {};
  const columns = [...fields, ...integrityFields];
  return `\uFEFF${[columns.join(","), ...events.map(event => columns.map(field => cell({ ...event, ...integrity }[field])).join(","))].join("\r\n")}\r\n`;
}
