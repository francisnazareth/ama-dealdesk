import { randomUUID } from "node:crypto";
import { DefaultAzureCredential } from "@azure/identity";

const intervalMs = 5000;
const apiVersion = "2019-05-01";

class PollRequestError extends Error {
  constructor(message, azureStatus) { super(message); this.azureStatus = azureStatus; }
}

function workflowApiUrl(value) {
  const url = new URL(value);
  if (url.username || url.password) throw new Error("Credentials are not allowed in the Logic App URL.");
  const path = url.origin === "https://portal.azure.com"
    ? /^#(?:@[^/]+\/)?resource(\/.*)$/i.exec(url.hash)?.[1]
    : url.origin === "https://management.azure.com" ? url.pathname : undefined;
  const resource = /^\/subscriptions\/([^/]+)\/resourceGroups\/([^/]+)\/providers\/Microsoft\.Logic\/workflows\/([^/]+)(?:\/logicApp)?\/?$/i.exec(path ?? "");
  if (!resource) throw new Error("The URL must identify an Azure Logic App workflow.");
  const segments = resource.slice(1).map(segment => {
    const decoded = decodeURIComponent(segment);
    if (/[/\\?#\u0000-\u001f]/.test(decoded) || [".", ".."].includes(decoded)) throw new Error("Invalid Logic App resource segment.");
    return encodeURIComponent(decoded);
  });
  return `https://management.azure.com/subscriptions/${segments[0]}/resourceGroups/${segments[1]}/providers/Microsoft.Logic/workflows/${segments[2]}`;
}

async function armRequest(url, method, token, signal) {
  const response = await fetch(url, {
    method, headers: { Authorization: `Bearer ${token}` }, signal, redirect: "error",
  });
  if (method === "GET" ? response.status !== 200 : ![200, 202].includes(response.status)) {
    let error;
    try { error = await response.json(); }
    catch {
      console.warn("Logic App returned a malformed Azure error response", { azureStatus: response.status });
      throw new PollRequestError(`Azure returned HTTP ${response.status}.`, response.status);
    }
    throw new PollRequestError(
      typeof error?.error?.message === "string" ? error.error.message : `Azure returned HTTP ${response.status}.`,
      response.status,
    );
  }
  return response;
}

export function createIntakePoll({ getBackend, uploadJson, parseActor }) {
  let credential, trigger;
  async function reserve(signal) {
    const blob = getBackend().submissions.getBlockBlobClient(".intake/poll-now");
    let etag;
    try {
      const current = await blob.getProperties({ abortSignal: signal });
      const requestedAt = Number(current.metadata?.requestedat);
      if (!current.etag || !Number.isFinite(requestedAt)) throw new Error("Invalid poll concurrency state.");
      if (Date.now() - requestedAt < intervalMs) return false;
      etag = current.etag;
    } catch (error) {
      if (error.statusCode !== 404) throw error;
    }
    try {
      await blob.uploadData(Buffer.alloc(0), {
        metadata: { requestedat: String(Date.now()) },
        conditions: etag ? { ifMatch: etag } : { ifNoneMatch: "*" },
        abortSignal: signal,
      });
      return true;
    } catch (error) {
      if ([409, 412].includes(error.statusCode)) return false;
      throw error;
    }
  }
  async function record(actor, status, azureStatus) {
    const event = {
      id: randomUUID(), source: "system", pipelineEvent: "intake.poll_requested",
      occurredAt: new Date().toISOString(), actor,
      message: `Mailbox poll requested · HTTP ${status}`,
      details: { status, ...(azureStatus !== undefined ? { azureStatus } : {}) },
    };
    console.info("intake.poll_requested", event);
    try {
      await uploadJson(getBackend().submissions, `.intake/poll-events/${event.occurredAt}-${event.id}.json`, event,
        { conditions: { ifNoneMatch: "*" }, abortSignal: AbortSignal.timeout(4500) });
    } catch (error) {
      console.error("Intake poll timeline persistence failed", { eventId: event.id, status, code: error.code ?? error.name });
    }
  }
  return async function handleIntakePoll(request, response, pathname) {
    if (pathname !== "/api/intake/poll-now") return false;
    const respond = (status, body) => {
      response.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff", ...(status === 429 ? { "Retry-After": "5" } : {}),
      });
      response.end(JSON.stringify(body));
      return true;
    };
    if (process.env.DEMO_MODE !== "true") return respond(404, { error: "API route not found." });
    const actor = parseActor(request);
    if (request.method !== "POST") {
      response.setHeader("Allow", "POST");
      return respond(405, { error: "Method not allowed." });
    }
    const configuredUrl = process.env.LOGICAPP_WORKFLOW_URL?.trim();
    if (!configuredUrl) {
      console.warn("Intake poll is not configured", { missing: ["LOGICAPP_WORKFLOW_URL"] });
      await record(actor, 501);
      return respond(501, { error: "Immediate mailbox polling is not configured." });
    }
    let workflow;
    try { workflow = workflowApiUrl(configuredUrl); }
    catch {
      console.warn("Intake poll has an invalid LOGICAPP_WORKFLOW_URL");
      await record(actor, 501);
      return respond(501, { error: "LOGICAPP_WORKFLOW_URL must be an Azure portal or ARM Logic App workflow URL." });
    }
    let status, body, azureStatus;
    try {
      const signal = AbortSignal.timeout(10_000);
      if (!await reserve(signal)) {
        status = 429;
        body = { error: "A mailbox poll was requested recently. Retry after five seconds." };
      } else {
        credential ??= new DefaultAzureCredential();
        const token = await credential.getToken("https://management.azure.com/.default", { abortSignal: signal });
        if (!token?.token) throw new Error("Azure did not provide an access token.");
        if (!trigger || trigger.workflow !== workflow || trigger.expiresAt <= Date.now()) {
          const listed = await armRequest(`${workflow}/triggers?api-version=${apiVersion}`, "GET", token.token, signal);
          const triggers = await listed.json();
          const enabled = Array.isArray(triggers?.value)
            ? triggers.value.filter(item => item?.properties?.state === "Enabled") : [];
          if (triggers?.nextLink || enabled.length !== 1 || typeof enabled[0].name !== "string" || !enabled[0].name.trim()) {
            throw new PollRequestError("The Logic App must have exactly one enabled trigger for automatic mailbox polling.");
          }
          trigger = { workflow, name: enabled[0].name, expiresAt: Date.now() + 300_000 };
        }
        const url = `${workflow}/triggers/${encodeURIComponent(trigger.name)}/run?api-version=${apiVersion}`;
        const azure = await armRequest(url, "POST", token.token, signal);
        azureStatus = azure.status;
        status = azure.status;
        body = { status: "poll_requested" };
      }
    } catch (error) {
      azureStatus = error.azureStatus ?? azureStatus;
      if (azureStatus === 404) trigger = undefined;
      status = 502;
      body = {
        error: error instanceof PollRequestError ? error.message : "The immediate mailbox poll could not be requested.",
        ...(azureStatus !== undefined ? { azureStatus } : {}),
      };
      console.error("Logic App poll request failed", { code: error.code ?? error.name, azureStatus });
    }
    await record(actor, status, azureStatus);
    return respond(status, body);
  };
}
