import { createHash } from "node:crypto";
import { brokerSourceLabel, safeSourceUrl, validateBrokerSummary } from "./broker-context.mjs";

export const brokerContextKey = (submissionId, tenantId, userId) =>
  createHash("sha256").update(JSON.stringify([submissionId, tenantId, userId])).digest("hex");
export const brokerContextBasis = metadata => createHash("sha256").update(JSON.stringify(["grounding-v3", metadata])).digest("hex");

export function cacheableBrokerContext(value) {
  if (!Number.isInteger(value.emailCount) || value.emailCount < 0 || value.emailCount > 100 ||
      (value.lastContact !== null && !Number.isFinite(Date.parse(value.lastContact))) ||
      !Number.isFinite(Date.parse(value.retrievedAt)) || !Array.isArray(value.sources) || value.sources.length > 30) {
    throw new Error("Invalid broker context summary.");
  }
  const sources = value.sources.map(source => {
    if (!["email", "teams", "meeting"].includes(source.type) || typeof source.id !== "string" ||
        typeof source.title !== "string" || source.title.length > 200 || !safeSourceUrl(source.url) ||
        (source.date !== null && !Number.isFinite(Date.parse(source.date))) ||
        !["Broker", "Internal"].includes(brokerSourceLabel(source)) ||
        (source.type !== "email" && brokerSourceLabel(source) !== "Internal") ||
        (source.sender !== undefined && source.sender !== null && (typeof source.sender !== "string" || source.sender.length > 200))) {
      throw new Error("Invalid broker context source.");
    }
    return { id: source.id, type: source.type, title: source.title, url: source.url, date: source.date,
      ...(source.label !== undefined ? { label: source.label } : {}),
      ...(source.sender !== undefined ? { sender: source.sender } : {}) };
  });
  return { emailCount: value.emailCount, lastContact: value.lastContact,
    bullets: validateBrokerSummary(value, sources), sources, retrievedAt: value.retrievedAt };
}

export class BrokerContextCache {
  constructor({ container = null, blobs = null } = {}) { this.container = container; this.blobs = blobs; }
  async read(key, basis) {
    let record;
    try {
      if (this.container) {
        record = (await this.container.item("latest", `broker-context:${key}`).read()).resource;
      } else {
        if (!this.blobs) throw new Error("Broker context storage is unavailable.");
        const bytes = await this.blobs.getBlobClient(`broker-context/${key}.json`).downloadToBuffer();
        record = JSON.parse(bytes.toString("utf8"));
      }
    } catch (error) {
      if (error.code === 404 || error.statusCode === 404) return null;
      throw error;
    }
    return record?.basis === basis ? cacheableBrokerContext(record.body) : null;
  }
  async write(key, basis, value) {
    const body = cacheableBrokerContext(value);
    const document = { id: "latest", partitionKey: `broker-context:${key}`, docType: "BrokerRelationshipContext", schemaVersion: "1", basis, body };
    if (this.container) await this.container.items.upsert(document);
    else {
      if (!this.blobs) throw new Error("Broker context storage is unavailable.");
      await this.blobs.getBlockBlobClient(`broker-context/${key}.json`).uploadData(Buffer.from(JSON.stringify(document)), {
        blobHTTPHeaders: { blobContentType: "application/json" },
      });
    }
    return body;
  }
}
