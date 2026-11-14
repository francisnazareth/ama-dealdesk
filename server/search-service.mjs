import { createHash } from "node:crypto";
import { DefaultAzureCredential } from "@azure/identity";
import { getEncoding } from "js-tiktoken";

export const searchDocRoles = new Set([
  "slip", "exposure_schedule", "cat_loss_triangles", "cat_model_outputs",
  "survey", "email", "clause_library", "prior_treaty", "guideline", "supporting",
]);
export class SearchError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function searchSettings(environment = process.env) {
  const required = name => {
    const value = environment[name]?.trim();
    if (!value) throw new Error(`Missing required application setting ${name}.`);
    return value;
  };
  const endpoint = name => {
    const url = new URL(required(name));
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
      throw new Error(`${name} must be an HTTPS resource endpoint without credentials, query or fragment.`);
    }
    return url;
  };
  const search = endpoint("AZURE_SEARCH_ENDPOINT"), openai = endpoint("AZURE_OPENAI_ENDPOINT");
  if (search.pathname !== "/" || !["/", "/openai", "/openai/", "/openai/v1", "/openai/v1/"].includes(openai.pathname)) {
    throw new Error("Search and OpenAI endpoints must identify resource roots.");
  }
  const index = environment.AZURE_SEARCH_INDEX?.trim() ?? "atlas-submissions";
  const dimensions = Number(environment.EMBEDDING_DIMENSIONS ?? 1536);
  if (!/^[a-z0-9](?:[a-z0-9-]{0,126}[a-z0-9])?$/.test(index) || index.includes("--")) throw new Error("Invalid AZURE_SEARCH_INDEX.");
  if (!Number.isSafeInteger(dimensions) || dimensions < 1) throw new Error("EMBEDDING_DIMENSIONS must be a positive integer.");
  return { endpoint: search.origin, openaiEndpoint: openai.origin, index, dimensions,
    deployment: required("AZURE_OPENAI_EMBEDDING_DEPLOYMENT") };
}
export function validateSearchInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
    typeof input.submissionId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(input.submissionId) ||
    typeof input.query !== "string" || !input.query.trim() || input.query.length > 8000 ||
    (input.top !== undefined && (!Number.isInteger(input.top) || input.top < 1 || input.top > 50)) ||
    (input.includeReference !== undefined && typeof input.includeReference !== "boolean") ||
    (input.docRoles !== undefined && (!Array.isArray(input.docRoles) || !input.docRoles.length || input.docRoles.some(role => !searchDocRoles.has(role))))) {
    throw new SearchError(400, "Provide a valid submissionId, non-empty query, top (1–50), includeReference and supported docRoles.");
  }
}
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
export async function retrySearch(operation, wait = sleep) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try { return await operation(); }
    catch (error) {
      if (![429, 503].includes(error.status) || attempt === 4) throw error;
      await wait(Math.max(2 ** attempt * 1000 + Math.random() * 500, error.retryAfterMs ?? 0));
    }
  }
}
export function cleanEmailBody(body) {
  return body.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(?:br|\/p|\/div|\/tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (_, entity) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " })[entity.toLowerCase()])
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (original, code) => {
      const value = code[0].toLowerCase() === "x" ? parseInt(code.slice(1), 16) : Number(code);
      return value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : original;
    })
    .split(/^\s*(?:kind regards|best regards|regards|yours sincerely|confidentiality notice|disclaimer|this e-?mail (?:and|is)|--\s*$)/mi)[0].trim();
}

export class SearchService {
  constructor(settings, { credential = new DefaultAzureCredential(), fetcher = fetch, wait = sleep } = {}) {
    this.settings = settings; this.credential = credential; this.fetcher = fetcher; this.wait = wait;
  }
  async request(kind, path, body, { withRetry = true } = {}) {
    const operation = async () => {
      const scope = kind === "search" ? "https://search.azure.com/.default" : "https://cognitiveservices.azure.com/.default";
      const token = await this.credential.getToken(scope);
      if (!token?.token) throw new SearchError(503, "Managed identity did not provide an Azure token.");
      const response = await this.fetcher(`${kind === "search" ? this.settings.endpoint : this.settings.openaiEndpoint}${path}`, {
        method: "POST", headers: { Authorization: `Bearer ${token.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        const error = new SearchError(response.status, `${kind === "search" ? "Search" : "Embeddings"} request failed (HTTP ${response.status}).`);
        const after = response.headers.get("retry-after");
        error.retryAfterMs = Math.max(
          Number(response.headers.get("retry-after-ms")) || 0,
          after ? (Number.isFinite(Number(after)) ? Number(after) * 1000 : Math.max(0, Date.parse(after) - Date.now())) : 0,
        );
        throw error;
      }
      return response.json();
    };
    return withRetry ? retrySearch(operation, this.wait) : operation();
  }
  async embed(texts) {
    const response = await this.request("openai",
      `/openai/deployments/${encodeURIComponent(this.settings.deployment)}/embeddings?api-version=2024-10-21`,
      { input: texts, dimensions: this.settings.dimensions });
    if (!Array.isArray(response.data)) throw new SearchError(502, "Invalid embedding response.");
    const rows = [...response.data].sort((a, b) => a.index - b.index);
    if (rows.length !== texts.length || rows.some((row, index) => row.index !== index ||
      !Array.isArray(row.embedding) || row.embedding.length !== this.settings.dimensions ||
      row.embedding.some(value => typeof value !== "number" || !Number.isFinite(value)))) {
      throw new SearchError(502, "Embedding response does not match its inputs or configured dimensions.");
    }
    return rows.map(row => row.embedding);
  }
  async SearchSubmission(submissionId, query, top = 5, includeReference = false, docRoles) {
    validateSearchInput({ submissionId, query, top, includeReference, docRoles });
    let filter = `(submissionId eq '${submissionId}' and isReference eq false)`;
    if (includeReference) filter = `(${filter} or isReference eq true)`;
    if (docRoles) filter += ` and (${docRoles.map(role => `docRole eq '${role}'`).join(" or ")})`;
    const [vector] = await this.embed([query]);
    const result = await this.request("search", `/indexes/${this.settings.index}/docs/search?api-version=2024-07-01`, {
      search: query, filter, top, queryType: "semantic", semanticConfiguration: "default",
      vectorFilterMode: "preFilter", vectorQueries: [{ kind: "vector", vector, fields: "contentVector", k: 50 }],
      select: "content,fileName,section,locator,docRole",
    });
    if (!Array.isArray(result.value) || result.value.some(row =>
      ["content", "fileName", "section", "locator", "docRole"].some(field => typeof row[field] !== "string"))) {
      throw new SearchError(502, "Invalid Search response.");
    }
    return result.value.map(row => ({
      content: row.content, fileName: row.fileName, section: row.section, locator: row.locator, docRole: row.docRole,
      score: row["@search.score"] ?? null, rerankerScore: row["@search.rerankerScore"] ?? null,
    }));
  }
  async write(documents) {
    let pending = documents;
    await retrySearch(async () => {
      const result = await this.request("search", `/indexes/${this.settings.index}/docs/index?api-version=2024-07-01`, { value: pending }, { withRetry: false });
      if (!Array.isArray(result.value) || result.value.length !== pending.length ||
        new Set(result.value.map(row => row.key)).size !== pending.length) throw new SearchError(502, "Search batch omitted document results.");
      const rows = new Map(result.value.map(row => [row.key, row]));
      if (pending.some(row => !rows.has(row.id))) throw new SearchError(502, "Search batch returned unexpected keys.");
      pending = pending.filter(row => !rows.get(row.id).status);
      if (pending.length) {
        const permanent = pending.find(row => ![429, 503].includes(rows.get(row.id).statusCode));
        throw new SearchError(rows.get((permanent ?? pending[0]).id).statusCode, "Search document indexing failed.");
      }
    }, this.wait);
  }
  async indexEmail(bundle) {
    const content = `Subject: ${bundle.subject}\n\n${cleanEmailBody(bundle.emailBodyHtml ?? "")}`;
    const encoding = getEncoding("cl100k_base"), tokens = encoding.encode(content), texts = [];
    for (let start = 0; start < tokens.length;) {
      let end = Math.min(start + 500, tokens.length);
      // Keep complete Unicode code points at token boundaries.
      let text = encoding.decode(tokens.slice(start, end));
      while (text.endsWith("\uFFFD") && end > start) text = encoding.decode(tokens.slice(start, --end));
      texts.push(text);
      if (end === tokens.length) break;
      start = end - Math.floor((end - start) / 10);
      while (start < end && encoding.decode(tokens.slice(start, end)).startsWith("\uFFFD")) start++;
    }
    const vectors = [];
    for (let offset = 0; offset < texts.length; offset += 32) vectors.push(...await this.embed(texts.slice(offset, offset + 32)));
    const documents = texts.map((text, chunkIndex) => ({
      "@search.action": "mergeOrUpload",
      id: createHash("sha1").update(`${bundle.submissionId}|email.html|${chunkIndex}`).digest("hex"),
      submissionId: bundle.submissionId, umr: bundle.umr ?? "", isReference: false, docRole: "email",
      fileName: "email.html", section: bundle.subject, locator: "email body", chunkIndex,
      content: text, contentVector: vectors[chunkIndex], createdAt: bundle.receivedAt,
    }));
    for (let offset = 0; offset < documents.length; offset += 100) await this.write(documents.slice(offset, offset + 100));
    const ids = new Set(documents.map(document => document.id));
    let skip = 0;
    const stale = [];
    while (true) {
      const page = { search: "*", filter: `submissionId eq '${bundle.submissionId}' and docRole eq 'email'`, select: "id", top: 1000, skip };
      const result = await this.request("search", `/indexes/${this.settings.index}/docs/search?api-version=2024-07-01`, page);
      if (!Array.isArray(result.value)) throw new SearchError(502, "Invalid Search cleanup response.");
      stale.push(...result.value.filter(row => !ids.has(row.id)).map(row => ({ id: row.id, "@search.action": "delete" })));
      if (result.value.length < 1000) break;
      skip += result.value.length;
    }
    for (let offset = 0; offset < stale.length; offset += 100) await this.write(stale.slice(offset, offset + 100));
    return { email: documents.length };
  }
}
let service;
export function getSearchService() {
  service ??= new SearchService(searchSettings());
  return service;
}
