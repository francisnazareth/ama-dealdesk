import { cacheableMarketNews } from "./market-news.mjs";

export const NEWS_REFRESH_MS = 6 * 60 * 60 * 1000;
const id = "latest";
const partitionKey = "market-news:swiss-reinsurance";
const blobName = "market-news/swiss-reinsurance.json";

export class MarketNewsCache {
  constructor({ container = null, blobs = null } = {}) {
    this.container = container;
    this.blobs = blobs;
  }

  async read() {
    try {
      let document, etag;
      if (this.container) {
        const { resource } = await this.container.item(id, partitionKey).read();
        if (!resource) return null;
        document = resource;
        etag = resource._etag;
      } else {
        if (!this.blobs) throw new Error("Market news storage is unavailable.");
        const response = await this.blobs.getBlobClient(blobName).download();
        const chunks = [];
        for await (const chunk of response.readableStreamBody) chunks.push(Buffer.from(chunk));
        document = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        etag = response.etag;
      }
      if (!etag || !Number.isFinite(Date.parse(document.lastAttemptAt))) throw new Error("Invalid market-news cache state.");
      return { etag, lastAttemptAt: document.lastAttemptAt,
        body: document.body === null ? null : cacheableMarketNews(document.body) };
    } catch (error) {
      if (error.code === 404 || error.statusCode === 404) return null;
      throw error;
    }
  }

  async save(previous, body, lastAttemptAt) {
    const document = { id, partitionKey, docType: "MarketNewsCache", schemaVersion: "1",
      lastAttemptAt, body: body === null ? null : cacheableMarketNews(body) };
    let etag;
    if (this.container) {
      const result = previous
        ? await this.container.item(id, partitionKey).replace(document, {
          accessCondition: { type: "IfMatch", condition: previous.etag },
        })
        : await this.container.items.create(document);
      etag = result.resource?._etag ?? result.etag;
    } else {
      if (!this.blobs) throw new Error("Market news storage is unavailable.");
      const result = await this.blobs.getBlockBlobClient(blobName).uploadData(Buffer.from(JSON.stringify(document)), {
        conditions: previous ? { ifMatch: previous.etag } : { ifNoneMatch: "*" },
        blobHTTPHeaders: { blobContentType: "application/json" },
      });
      etag = result.etag;
    }
    if (!etag) throw new Error("Market-news cache write was not confirmed.");
    return { etag, lastAttemptAt, body: document.body };
  }

  async claim(record, now) {
    if (record && now.getTime() - Date.parse(record.lastAttemptAt) < NEWS_REFRESH_MS) return null;
    try {
      // Persist the attempt before searching, so failures and multiple instances share the six-hour limit.
      return await this.save(record, record?.body ?? null, now.toISOString());
    } catch (error) {
      if ([409, 412].includes(error.code) || [409, 412].includes(error.statusCode)) return null;
      throw error;
    }
  }

  async complete(claim, value) {
    return (await this.save(claim, value, claim.lastAttemptAt)).body;
  }
}
