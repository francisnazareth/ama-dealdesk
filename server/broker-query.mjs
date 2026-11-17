import { getNow } from "./clock.mjs";
import {
  brokerWarningsHash, collectBrokerWarnings, prepareBrokerIssues,
} from "./broker-query-consolidation.mjs";
import { brokerQueryTemplate, renderBrokerQueryBody } from "./broker-query-template.mjs";

export class BrokerQueryError extends Error {
  constructor(status, code, message, draft) {
    super(message);
    this.status = status;
    this.code = code;
    this.draft = draft;
  }
}

const production = environment => environment.NODE_ENV === "production" || Boolean(environment.WEBSITE_INSTANCE_ID);
const header = (request, name) => typeof request.headers[name] === "string" ? request.headers[name] : "";

export function principal(request) {
  const encoded = header(request, "x-ms-client-principal");
  if (!encoded) return null;
  let value;
  try { value = JSON.parse(Buffer.from(encoded, "base64").toString("utf8")); }
  catch { throw new BrokerQueryError(401, "INVALID_PRINCIPAL", "The Entra sign-in information is invalid. Sign in again."); }
  if (!value || !Array.isArray(value.claims) || value.claims.some(claim =>
    typeof claim?.typ !== "string" || typeof claim.val !== "string")) {
    throw new BrokerQueryError(401, "INVALID_PRINCIPAL", "The Entra sign-in information is invalid. Sign in again.");
  }
  const claim = (...names) => names.map(name => value.claims.find(item => item.typ === name)?.val).find(Boolean) || "";
  const displayName = claim("http://schemas.microsoft.com/identity/claims/displayname", "name") ||
    [claim("given_name", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname"),
      claim("family_name", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname")].filter(Boolean).join(" ") ||
    claim("http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name");
  return {
    displayName,
    userId: claim("oid", "http://schemas.microsoft.com/identity/claims/objectidentifier",
      "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier"),
    email: claim("preferred_username", "email", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
      "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name"),
  };
}

export function graphDraftAvailability(request, environment = process.env) {
  if (environment.ATLAS_GRAPH_DRAFTS?.trim().toLowerCase() === "false") {
    return { available: false, reason: "Outlook drafts are disabled by ATLAS_GRAPH_DRAFTS." };
  }
  if (!production(environment) || !principal(request)) {
    return { available: false, reason: "Outlook drafts require an Entra sign-in in production. You can still copy this query." };
  }
  if (!header(request, "x-ms-token-aad-access-token")) {
    return { available: false, reason: "No delegated Outlook token is available. Configure Easy Auth or copy this query." };
  }
  return { available: true, reason: "" };
}

function recipients(value, required) {
  if (typeof value !== "string" || value.length > 10_000 || /[\r\n]/.test(value)) {
    throw new BrokerQueryError(400, "INVALID_RECIPIENT", "Use plain email addresses in To and Cc, separated by commas or semicolons.");
  }
  const addresses = value.split(/[,;]/).map(address => address.trim()).filter(Boolean);
  if ((required && !addresses.length) || addresses.length > 50 ||
    addresses.some(address => address.length > 254 || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(address))) {
    throw new BrokerQueryError(400, "INVALID_RECIPIENT", "Provide valid email addresses in To and Cc.");
  }
  return addresses.map(address => ({ emailAddress: { address } }));
}

function tokenExpired(request, now) {
  const expires = header(request, "x-ms-token-aad-expires-on");
  if (expires && Number.isFinite(Date.parse(expires)) && Date.parse(expires) <= now.getTime()) return true;
  // Easy Auth owns token validation; reading expiry here only avoids a predictably failing Graph call.
  const payload = header(request, "x-ms-token-aad-access-token").split(".")[1];
  if (!payload) return false;
  let claims;
  try { claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); }
  catch { return false; }
  return typeof claims.exp === "number" && claims.exp * 1000 <= now.getTime();
}

function validateOutlookLink(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password &&
      ["outlook.office.com", "outlook.office365.com", "outlook.cloud.microsoft"].includes(url.hostname);
  } catch { return false; }
}

export async function createOutlookBrokerDraft(request, input, metadata, {
  environment = process.env, fetcher = fetch, now = getNow(),
} = {}) {
  const graph = graphDraftAvailability(request, environment);
  if (!graph.available) throw new BrokerQueryError(403, "GRAPH_UNAVAILABLE", graph.reason);
  if (tokenExpired(request, now)) {
    throw new BrokerQueryError(401, "GRAPH_TOKEN_EXPIRED", "Your Outlook token expired. Refresh your sign-in and retry.");
  }
  if (typeof input.subject !== "string" || !input.subject.trim() || input.subject.length > 998 ||
    /[\r\n]/.test(input.subject) || typeof input.body !== "string" || !input.body.trim() || input.body.length > 200_000) {
    throw new BrokerQueryError(400, "INVALID_MESSAGE", "Provide a subject and a plain-text body within the supported size limits.");
  }
  const message = {
    subject: input.subject,
    body: { contentType: "Text", content: input.body },
    toRecipients: recipients(input.to, true),
    ccRecipients: recipients(input.cc ?? "", false),
    ...(metadata.umr ? {
      internetMessageHeaders: [{ name: "X-Atlas-UMR", value: metadata.umr.replace(/[\r\n]/g, " ").slice(0, 128) }],
    } : {}),
  };
  let attachmentNote = "";
  if (metadata.attachment) {
    const attachment = metadata.attachment;
    if (typeof attachment.name !== "string" || !/^[^\\/\r\n]{1,200}\.pdf$/i.test(attachment.name) ||
      typeof attachment.contentBytes !== "string") {
      throw new BrokerQueryError(400, "INVALID_ATTACHMENT", "Choose a valid PDF attachment.");
    }
    const bytes = Buffer.from(attachment.contentBytes, "base64");
    if (bytes.toString("base64") !== attachment.contentBytes) {
      throw new BrokerQueryError(400, "INVALID_ATTACHMENT", "Choose a valid PDF attachment.");
    }
    if (bytes.length > 3 * 1024 * 1024) attachmentNote = "Contract PDF exceeds 3 MB and was not attached. Attach it manually in Outlook.";
    else {
      if (bytes.subarray(0, 5).toString() !== "%PDF-") throw new BrokerQueryError(400, "INVALID_ATTACHMENT", "The attachment is not a PDF.");
      message.attachments = [{ "@odata.type": "#microsoft.graph.fileAttachment", name: attachment.name,
        contentType: "application/pdf", contentBytes: attachment.contentBytes }];
    }
  }
  let response;
  try {
    const save = () => fetcher("https://graph.microsoft.com/v1.0/me/messages", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: {
        Authorization: `Bearer ${header(request, "x-ms-token-aad-access-token")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(message),
    });
    response = await save();
    if (response.status === 400 && message.internetMessageHeaders) {
      const failure = await response.json();
      if (["ErrorInvalidProperty", "ErrorInvalidPropertySet", "Request_BadRequest"].includes(failure?.error?.code) &&
        /internetMessageHeaders|X-Atlas-UMR/i.test(failure?.error?.message ?? "")) {
        delete message.internetMessageHeaders;
        response = await save();
      }
    }
  } catch {
    throw new BrokerQueryError(502, "GRAPH_CONNECTION_FAILED",
      "Outlook could not confirm draft creation. Check your Outlook Drafts folder before trying again, or copy this query.");
  }
  if (response.status === 401) {
    throw new BrokerQueryError(401, "GRAPH_TOKEN_EXPIRED", "Outlook requires a refreshed sign-in.");
  }
  if (response.status === 403) {
    throw new BrokerQueryError(403, "GRAPH_UNAVAILABLE", "Outlook denied draft access. Delegated Mail.ReadWrite consent is required; you can still copy this query.");
  }
  if (!response.ok) {
    throw new BrokerQueryError(response.status < 500 ? response.status : 502,
      response.status < 500 ? "GRAPH_DRAFT_REJECTED" : "GRAPH_DRAFT_FAILED",
      `Outlook could not confirm draft creation (HTTP ${response.status}). Check your Drafts folder before trying again, or copy this query.`);
  }
  let draft;
  try { draft = await response.json(); }
  catch {
    throw new BrokerQueryError(502, "GRAPH_DRAFT_RESPONSE_INVALID", "Outlook returned an unreadable draft confirmation. Check your Drafts folder before trying again.");
  }
  if (!draft || typeof draft.id !== "string" || !draft.id || !validateOutlookLink(draft.webLink)) {
    throw new BrokerQueryError(502, "GRAPH_DRAFT_RESPONSE_INVALID", "Outlook returned an incomplete draft confirmation. Check your Drafts folder before trying again.");
  }
  return { id: draft.id, webLink: draft.webLink, ...(attachmentNote ? { attachmentNote } : {}) };
}

export function createBrokerQueryApi(deps) {
  const inFlight = new Map();
  const environment = deps.environment ?? process.env;
  const now = deps.now ?? getNow;

  async function prepareIssues(submissionId, warnings, warningsHash) {
    const key = `${submissionId}/${warningsHash}`;
    if (inFlight.has(key)) return inFlight.get(key);
    const work = (async () => {
      const cached = await deps.readCache(submissionId, warningsHash);
      if (cached) return cached;
      const result = prepareBrokerIssues(warnings);
      return deps.writeCache(submissionId, warningsHash, result);
    })();
    inFlight.set(key, work);
    try { return await work; }
    finally { inFlight.delete(key); }
  }

  async function saveOutlookDraft(request, input, metadata, submissionId, actor, auditDetails) {
    const previous = await deps.readOutlookState(submissionId, actor);
    if (previous.pending) {
      throw new BrokerQueryError(409, "OUTLOOK_DRAFT_PENDING",
        "An Outlook draft request is in progress or its outcome is unconfirmed. Check your Outlook Drafts folder before creating another draft.", previous.draft);
    }
    if (previous.draft && !input.previousDraftId) return { draft: previous.draft, status: 200 };
    if (input.previousDraftId && input.previousDraftId !== previous.draft?.id) {
      throw new BrokerQueryError(409, "OUTLOOK_DRAFT_CHANGED",
        "The saved Outlook draft changed. Review the latest draft before confirming another copy.", previous.draft);
    }
    let reservation;
    try {
      reservation = await deps.writeOutlookState(submissionId, actor,
        { draft: previous.draft ?? null, pending: true }, previous.etag);
    } catch (error) {
      if (![409, 412].includes(error.statusCode)) throw error;
      throw new BrokerQueryError(409, "OUTLOOK_DRAFT_PENDING", "Another Outlook draft request is already in progress. Reopen this query to see its result.");
    }
    let created;
    try {
      created = await createOutlookBrokerDraft(request, input, metadata, { environment, now: now(), fetcher: deps.fetcher });
    } catch (error) {
      if (error instanceof BrokerQueryError &&
        ["GRAPH_TOKEN_EXPIRED", "GRAPH_UNAVAILABLE", "INVALID_MESSAGE", "INVALID_RECIPIENT", "GRAPH_DRAFT_REJECTED"].includes(error.code)) {
        await deps.writeOutlookState(submissionId, actor,
          { draft: previous.draft ?? null, pending: false }, reservation);
      }
      throw error;
    }
    try {
      await deps.writeOutlookState(submissionId, actor,
        { draft: created, pending: false, createdAt: now().toISOString() }, reservation);
    } catch {
      throw new BrokerQueryError(502, "BROKER_QUERY_RECEIPT_FAILED",
        "Your Outlook draft was saved, but its confirmation could not be persisted. Open the saved draft; do not create another copy.", created);
    }
    try {
      await deps.appendAuditEvent(submissionId, actor, "BrokerQueryDraftCreated", {
        ...auditDetails, graphMessageId: created.id,
      });
    } catch {
      throw new BrokerQueryError(502, "BROKER_QUERY_AUDIT_FAILED",
        "Your Outlook draft was saved, but its audit event could not be recorded. Do not create another copy.", created);
    }
    return { draft: created, status: 201 };
  }

  return async function handleBrokerQuery(request, response, pathname) {
    const match = /^\/api\/submissions\/([A-Za-z0-9._-]{1,128})\/broker-query\/(draft|outlook-draft|copied)$/.exec(pathname);
    if (!match) return false;
    try {
      if (request.method !== "POST") throw new BrokerQueryError(405, "METHOD_NOT_ALLOWED", "Use POST for broker query actions.");
      const actor = deps.parseActor(request);
      const submissionId = match[1];
      const { draft, files, intake, email, brief, reconstruction, termsDraft } = await deps.loadContext(submissionId, actor);
      const details = draft.treatyDetails ?? {};
      const sender = email?.sender ?? (draft.source === "email" ? draft.sender : undefined);
      const name = [details.cedentShortName ?? details.cedent ?? brief?.parties?.cedent,
        details.programme ?? brief?.programme?.type].filter(Boolean).join(" ");
      const year = details.inceptionDate?.slice(0, 4);
      const metadata = {
        umr: details.umr || email?.umr || "",
        treatyName: details.treatyName || [name || "Submission", year && !name.endsWith(year) ? year : ""].filter(Boolean).join(" "),
        cedent: details.cedent || brief?.parties?.cedent || "",
        brokerName: sender?.displayName || "",
        brokerEmail: sender?.address || "",
        quoteDeadline: details.quoteDeadline || null,
      };
      const identity = principal(request);
      const auditActor = identity ? { userId: identity.userId || actor.userId, email: identity.email || actor.email } : actor;
      const warnings = collectBrokerWarnings(files, intake, reconstruction, termsDraft);
      const warningsHash = brokerWarningsHash(warnings);
      const input = await deps.readJsonBody(request);
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new BrokerQueryError(400, "INVALID_INPUT", "Provide a JSON object.");
      }
      if (match[2] === "draft") {
        try {
          if (typeof input.timeZone !== "string" || !input.timeZone.trim()) throw new RangeError();
          new Intl.DateTimeFormat("en-GB", { timeZone: input.timeZone }).format(now());
        } catch {
          throw new BrokerQueryError(400, "INVALID_TIME_ZONE", "Provide your IANA time zone.");
        }
        const [result, outlook] = await Promise.all([
          prepareIssues(submissionId, warnings, warningsHash),
          deps.readOutlookState(submissionId, auditActor),
        ]);
        const template = brokerQueryTemplate(metadata, {
          displayName: identity?.displayName || (!production(environment) ? environment.ATLAS_DEV_USER || deps.developmentName?.(actor) : ""),
          companyName: environment.ATLAS_COMPANY_NAME || deps.companyName,
          timeZone: input.timeZone, now: now(),
          partialList: warnings.length > result.issues.length,
        });
        const notice = !identity?.displayName && production(environment)
          ? "Your Entra display name is unavailable; complete the sign-off before copying." : "";
        deps.sendJson(response, 200, {
          warningsHash, warnings, issues: result.issues, template,
          body: renderBrokerQueryBody(template, result.issues),
          graph: graphDraftAvailability(request, environment), notice,
          ...(outlook.draft ? { outlookDraft: outlook.draft } : {}),
          outlookPending: Boolean(outlook.pending),
        });
      } else {
        if (input.warningsHash !== warningsHash) {
          throw new BrokerQueryError(409, "BROKER_QUERY_STALE", "Intake warnings changed. Close and reopen the broker query to review the latest issues.");
        }
        const cached = await deps.readCache(submissionId, warningsHash);
        const allowed = new Set((cached?.issues ?? []).filter(issue => issue.category === "ask_broker").map(issue => issue.id));
        if (!cached || !Array.isArray(input.issueIds) || input.issueIds.some(id => !allowed.has(id)) ||
          new Set(input.issueIds).size !== input.issueIds.length) {
          throw new BrokerQueryError(400, "INVALID_ISSUE_SELECTION", "Select broker issues from the current draft.");
        }
        const recipient = recipients(input.to, match[2] === "outlook-draft").map(item => item.emailAddress.address).join("; ");
        const cc = recipients(input.cc ?? "", false).map(item => item.emailAddress.address).join("; ");
        const auditDetails = { umr: metadata.umr, issueIds: input.issueIds, recipient, cc, warningsHash };
        if (match[2] === "copied") {
          await deps.appendAuditEvent(submissionId, auditActor, "BrokerQueryCopied", auditDetails);
          deps.sendJson(response, 200, { recorded: true });
        } else {
          if (input.previousDraftId !== undefined &&
            (typeof input.previousDraftId !== "string" || !input.previousDraftId || input.previousDraftId.length > 2048)) {
            throw new BrokerQueryError(400, "INVALID_PREVIOUS_DRAFT", "Confirm the current Outlook draft before creating another.");
          }
          const result = await saveOutlookDraft(request, input, metadata, submissionId, auditActor, auditDetails);
          deps.sendJson(response, result.status, result.draft);
        }
      }
    } catch (error) {
      if (!(error instanceof BrokerQueryError)) throw error;
      deps.sendJson(response, error.status, { error: error.message, code: error.code, ...(error.draft ? { draft: error.draft } : {}) });
    }
    return true;
  };
}
