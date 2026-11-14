import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

const subscribers = new Set();
const recent = [];
const seen = new Map();
const MAX_BODY_BYTES = 8192;

function json(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}

function authorizedMailbox(request) {
  const expected = process.env.DRIVE_MAILBOX_TOKEN;
  const supplied = request.headers.authorization;
  if (!expected || expected.length < 24 || typeof supplied !== "string") return false;
  const hash = (value) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(supplied), hash(`Bearer ${expected}`));
}

function eventText(event) {
  return `id: ${event.id}\nevent: mail\ndata: ${JSON.stringify(event.mail)}\n\n`;
}
export function publishDriveMail({ submissionId, sender, subject, attachmentCount }) {
  const event = {
    id: randomUUID(),
    mail: { submissionId, sender: sender.company, displayName: sender.displayName, company: sender.company, subject, attachmentCount },
  };
  recent.push(event);
  if (recent.length > 100) recent.shift();
  for (const subscriber of subscribers) if (!subscriber.write(eventText(event))) subscriber.end();
  return event.id;
}

export async function handleDriveApi(request, response, pathname, validateSession) {
  if (pathname !== "/api/demo/drive-events" && pathname !== "/api/demo/drive-mail") return false;
  if (process.env.DEMO_MODE !== "true") {
    json(response, 404, { error: "API route not found." });
    return true;
  }
  if (pathname === "/api/demo/drive-events" && request.method === "GET") {
    const session = request.headers["x-atlas-demo-session"];
    if (typeof session !== "string" || !validateSession(session)) {
      json(response, 401, { error: "An Atlas demo session is required." });
      return true;
    }
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    });
    const lastId = request.headers["last-event-id"];
    const resuming = typeof lastId === "string" && lastId.length > 0;
    const cursor = resuming ? lastId : recent.at(-1)?.id ?? "0";
    response.write(`id: ${cursor}\n: drive mail connected\n\n`);
    if (resuming) {
      const index = recent.findIndex((event) => event.id === lastId);
      recent.slice(index + 1).forEach((event) => response.write(eventText(event)));
    }
    subscribers.add(response);
    const heartbeat = setInterval(() => {
      if (!response.write(": heartbeat\n\n")) response.end();
    }, 20_000);
    const cleanup = () => { clearInterval(heartbeat); subscribers.delete(response); };
    response.once("close", cleanup);
    response.once("error", cleanup);
    return true;
  }
  if (pathname === "/api/demo/drive-mail" && request.method === "POST") {
    if (!authorizedMailbox(request)) {
      json(response, 401, { error: "A configured mailbox bearer token is required." });
      return true;
    }
    if (!request.headers["content-type"]?.startsWith("application/json")) {
      json(response, 415, { error: "Content-Type must be application/json." });
      return true;
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += Buffer.byteLength(chunk);
      if (size > MAX_BODY_BYTES) {
        json(response, 413, { error: "Mailbox notification exceeds 8 KiB." });
        return true;
      }
      chunks.push(Buffer.from(chunk));
    }
    let input;
    try { input = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch {
      json(response, 400, { error: "Mailbox notification must be valid JSON." });
      return true;
    }
    if (!input || input.source !== "broker-mailbox"
      || typeof input.messageId !== "string" || !input.messageId.trim() || input.messageId.length > 300
      || typeof input.sender !== "string" || !input.sender.trim() || input.sender.length > 200
      || typeof input.subject !== "string" || !input.subject.trim() || input.subject.length > 500
      || !Number.isInteger(input.attachmentCount) || input.attachmentCount < 0 || input.attachmentCount > 100) {
      json(response, 400, { error: "Expected broker-mailbox source, messageId, sender, subject and attachmentCount (0–100)." });
      return true;
    }
    const cutoff = Date.now() - 24 * 60 * 60_000;
    for (const [id, timestamp] of seen) if (timestamp < cutoff) seen.delete(id);
    if (seen.has(input.messageId)) {
      json(response, 200, { status: "duplicate" });
      return true;
    }
    seen.set(input.messageId, Date.now());
    if (seen.size > 1000) seen.delete(seen.keys().next().value);
    const event = {
      id: randomUUID(),
      mail: { sender: input.sender.trim(), subject: input.subject.trim(), attachmentCount: input.attachmentCount },
    };
    recent.push(event);
    if (recent.length > 100) recent.shift();
    for (const subscriber of subscribers) {
      if (!subscriber.write(eventText(event))) subscriber.end();
    }
    json(response, 202, { status: "accepted", eventId: event.id });
    return true;
  }
  response.setHeader("Allow", pathname.endsWith("drive-events") ? "GET" : "POST");
  json(response, 405, { error: "Method not allowed." });
  return true;
}
