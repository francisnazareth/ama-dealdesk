import { redactWorkIqError, WorkIqError } from "./workiq-auth.mjs";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const versions = new Set(["2025-03-26", "2025-06-18", "2025-11-25"]);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);

function rpcResult(message, id, secrets) {
  if (!object(message) || message.jsonrpc !== "2.0") {
    throw new WorkIqError("mcp", "INVALID_RPC_RESPONSE", "Work IQ returned an invalid JSON-RPC response.");
  }
  if (message.id !== id) return null;
  if (message.error) {
    const code = Number.isInteger(message.error.code) ? message.error.code : "UNKNOWN";
    const detail = typeof message.error.message === "string" ? `: ${redactWorkIqError(message.error.message, secrets)}` : ".";
    throw new WorkIqError("mcp", `RPC_${code}`, `Work IQ returned JSON-RPC error ${code}${detail}`);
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
  }

  async request(method, params, notification = false) {
    if (!["initialize", "notifications/initialized", "tools/list"].includes(method)) {
      throw new WorkIqError("mcp", "METHOD_FORBIDDEN", "The diagnostic permits initialization and tool discovery only.", 403);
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
        const detail = redactWorkIqError(await response.text(), [this.accessToken]);
        throw new WorkIqError(method, `HTTP_${response.status}`, `Work IQ ${method} returned HTTP ${response.status}${detail ? `: ${detail}` : "."}`);
      }
      if (method === "initialize") this.sessionId = response.headers.get("Mcp-Session-Id");
      const result = notification ? null : await readMcpResponse(response, id, [this.accessToken]);
      status = "ok";
      resultCount = Array.isArray(result?.tools) ? result.tools.length : 0;
      return result;
    } catch (error) {
      if (controller.signal.aborted) throw new WorkIqError(method, "MCP_TIMEOUT", `Work IQ ${method} timed out after 8 seconds.`, 504);
      if (error instanceof WorkIqError) { error.stage = method; throw error; }
      throw new WorkIqError(method, "MCP_CONNECTION_FAILED", `Work IQ ${method} failed before a valid response was received.`);
    } finally {
      clearTimeout(timer);
      controller.abort();
      this.log({ tool: method, status, durationMs: Date.now() - started, resultCount });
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
      if (!result.nextCursor) return tools;
      if (typeof result.nextCursor !== "string" || cursors.has(result.nextCursor)) break;
      cursor = result.nextCursor;
      cursors.add(cursor);
    }
    throw new WorkIqError("tools/list", "TOOL_LIST_INCOMPLETE", "Work IQ tool discovery exceeded the pagination limit or repeated a cursor.");
  }
}
