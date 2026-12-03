import { WorkIqError } from "./workiq-auth.mjs";
import Ajv from "ajv";
import Ajv2020 from "ajv/dist/2020.js";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const versions = new Set(["2025-03-26", "2025-06-18", "2025-11-25"]);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function assertReadOnlyTool(name) {
  if (!["fetch", "retrieve"].includes(name)) {
    throw new WorkIqError("tools/call", "TOOL_FORBIDDEN", "Only fetch and retrieve are permitted.", 403);
  }
}

function rpcResult(message, id, secrets) {
  if (!object(message) || message.jsonrpc !== "2.0") {
    throw new WorkIqError("mcp", "INVALID_RPC_RESPONSE", "Work IQ returned an invalid JSON-RPC response.");
  }
  if (message.id !== id) return null;
  if (message.error) {
    const code = Number.isInteger(message.error.code) ? message.error.code : "UNKNOWN";
    void secrets;
    throw new WorkIqError("mcp", `RPC_${code}`, `Work IQ returned JSON-RPC error ${code}.`);
  }
  if (!Object.hasOwn(message, "result")) throw new WorkIqError("mcp", "MISSING_RPC_RESULT", "Work IQ omitted the JSON-RPC result.");
  return { result: message.result };
}

export async function readMcpResponse(response, id, secrets = []) {
  const type = response.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const text = await response.text();
    if (Buffer.byteLength(text) > MAX_RESPONSE_BYTES) throw new WorkIqError("mcp", "RESPONSE_TOO_LARGE", "Work IQ exceeded the response size limit.");
    let message;
    try { message = JSON.parse(text); }
    catch { throw new WorkIqError("mcp", "INVALID_JSON", "Work IQ returned invalid JSON."); }
    const result = rpcResult(message, id, secrets);
    if (result) return result.result;
  } else if (type.includes("text/event-stream") && response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "", bytes = 0;
    const event = frame => {
      const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:"))
        .map(line => line.slice(5).replace(/^ /, "")).join("\n");
      if (!data || data === "[DONE]") return null;
      let message;
      try { message = JSON.parse(data); }
      catch { throw new WorkIqError("mcp", "INVALID_SSE", "Work IQ returned invalid SSE JSON."); }
      return rpcResult(message, id, secrets);
    };
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (value) {
          bytes += value.byteLength;
          if (bytes > MAX_RESPONSE_BYTES) throw new WorkIqError("mcp", "RESPONSE_TOO_LARGE", "Work IQ exceeded the response size limit.");
          buffer += decoder.decode(value, { stream: true });
        }
        if (done) buffer += decoder.decode();
        let boundary;
        while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
          const result = event(buffer.slice(0, boundary.index));
          buffer = buffer.slice(boundary.index + boundary[0].length);
          if (result) return result.result;
        }
        if (done) {
          const result = event(buffer);
          if (result) return result.result;
          break;
        }
      }
    } finally { reader.releaseLock(); }
  } else {
    throw new WorkIqError("mcp", "UNSUPPORTED_RESPONSE", "Work IQ did not return JSON or SSE.");
  }
  throw new WorkIqError("mcp", "RPC_RESPONSE_MISSING", "Work IQ did not return the matching JSON-RPC response.");
}

export class WorkIqMcpClient {
  constructor(endpoint, accessToken, { fetcher = fetch, log = console.info } = {}) {
    this.endpoint = endpoint;
    this.accessToken = accessToken;
    this.fetcher = fetcher;
    this.log = log;
    this.sequence = 0;
    this.sessionId = null;
    this.protocolVersion = null;
    this.validators = new Map();
  }

  async request(method, params, notification = false) {
    if (!["initialize", "notifications/initialized", "tools/list", "tools/call"].includes(method)) {
      throw new WorkIqError("mcp", "METHOD_FORBIDDEN", "This MCP method is not permitted.", 403);
    }
    if (method === "tools/call") {
      assertReadOnlyTool(params?.name);
      if (!this.validators.get(params.name)?.(params.arguments)) {
        throw new WorkIqError("tools/call", "SCHEMA_MISMATCH", "Tool arguments do not match the discovered Work IQ schema.");
      }
    }
    const id = notification ? undefined : ++this.sequence;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const started = Date.now();
    let status = "error", resultCount = 0;
    try {
      const response = await this.fetcher(this.endpoint, {
        method: "POST", redirect: "error", signal: controller.signal,
        headers: {
          Authorization: `Bearer ${this.accessToken}`, "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...(this.sessionId ? { "Mcp-Session-Id": this.sessionId } : {}),
          ...(this.protocolVersion ? { "MCP-Protocol-Version": this.protocolVersion } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", ...(notification ? {} : { id }), method, ...(params ? { params } : {}) }),
      });
      if (!response.ok) {
        throw new WorkIqError(method, `HTTP_${response.status}`, `Work IQ ${method} returned HTTP ${response.status}.`);
      }
      if (method === "initialize") this.sessionId = response.headers.get("Mcp-Session-Id");
      const result = notification ? null : await readMcpResponse(response, id, [this.accessToken]);
      if (result?.isError) throw new WorkIqError(params?.name ?? method, "TOOL_ERROR", "Work IQ reported a tool error.");
      status = "ok";
      const retrieval = result?.structuredContent?.["application/vnd.ms-workiq.retrieval"];
      resultCount = result?.tools?.length ?? retrieval?.resultCount ?? result?.structuredContent?.results?.length ?? 0;
      return result;
    } catch (error) {
      const stage = method === "tools/call" ? params.name : method;
      if (controller.signal.aborted) throw new WorkIqError(stage, "MCP_TIMEOUT", `Work IQ ${stage} timed out after 8 seconds.`, 504);
      if (error instanceof WorkIqError) { error.stage = stage; throw error; }
      throw new WorkIqError(stage, "MCP_CONNECTION_FAILED", `Work IQ ${stage} failed before a valid response was received.`);
    } finally {
      clearTimeout(timer);
      controller.abort();
      this.log({ tool: method === "tools/call" ? params.name : method, status, durationMs: Date.now() - started, resultCount });
    }
  }

  async initialize() {
    const result = await this.request("initialize", {
      protocolVersion: "2025-03-26", capabilities: {},
      clientInfo: { name: "atlas-workbench", version: "0.1.0" },
    });
    if (!versions.has(result?.protocolVersion)) {
      throw new WorkIqError("initialize", "UNSUPPORTED_PROTOCOL", "Work IQ returned an unsupported MCP protocol version.");
    }
    this.protocolVersion = result.protocolVersion;
    await this.request("notifications/initialized", undefined, true);
  }

  async listTools() {
    const tools = [], cursors = new Set();
    let cursor;
    for (let page = 0; page < 10; page++) {
      const result = await this.request("tools/list", cursor ? { cursor } : undefined);
      if (!Array.isArray(result?.tools) || result.tools.some(tool =>
        !object(tool) || typeof tool.name !== "string" || !object(tool.inputSchema))) {
        throw new WorkIqError("tools/list", "INVALID_TOOL_LIST", "Work IQ returned an invalid tool list or input schema.");
      }
      tools.push(...result.tools);
      if (!result.nextCursor) {
        for (const tool of tools.filter(tool => ["fetch", "retrieve"].includes(tool.name))) {
          const Validator = tool.inputSchema.$schema?.includes("2020-12") ? Ajv2020 : Ajv;
          this.validators.set(tool.name, new Validator({ strict: false, validateFormats: false }).compile(tool.inputSchema));
        }
        return tools;
      }
      if (typeof result.nextCursor !== "string" || cursors.has(result.nextCursor)) break;
      cursor = result.nextCursor;
      cursors.add(cursor);
    }
    throw new WorkIqError("tools/list", "TOOL_LIST_INCOMPLETE", "Work IQ tool discovery exceeded the pagination limit or repeated a cursor.");
  }

  argumentsFor(name, candidates) {
    assertReadOnlyTool(name);
    const validate = this.validators.get(name);
    const argumentsValue = candidates.find(candidate => validate?.(candidate));
    if (!argumentsValue) throw new WorkIqError(name, "SCHEMA_MISMATCH", "The discovered Work IQ schema does not support the required read-only request.");
    return argumentsValue;
  }

  callTool(name, argumentsValue) {
    return this.request("tools/call", { name, arguments: argumentsValue });
  }
}
