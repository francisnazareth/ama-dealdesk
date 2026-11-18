import type { DecisionTrailEvent, ReviewActor, ReviewModel } from "../../contracts/generated/typescript/v1_14_0/review_evidence";

export const NOT_CAPTURED = "Source not captured";

export function evidenceText(value: unknown): string {
  if (value === null || value === undefined || value === "") return NOT_CAPTURED;
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

export function modelName(model: ReviewModel) {
  return model.kind === "DETERMINISTIC" ? "none - deterministic" :
    model.kind === "MODEL" ? evidenceText(model.deployment) : NOT_CAPTURED;
}

export function actorName(actor: ReviewActor) {
  const name = evidenceText(actor.name ?? actor.upn);
  const upn = actor.name && actor.upn && actor.name !== actor.upn ? ` (${actor.upn})` : "";
  return `${name}${upn} · ${actor.roles.length ? actor.roles.join(", ") : NOT_CAPTURED} · ${actor.type}`;
}

export function decisionSummary(event: DecisionTrailEvent): string | null {
  const actor = event.actor.name ?? event.actor.upn ?? NOT_CAPTURED;
  const details = event.after && typeof event.after === "object" ? event.after : null;
  if (event.action === "PricingDecisionRecorded" && details && "decision" in details &&
    "quotedRol" in details && typeof details.quotedRol === "number") {
    const action = details.decision === "ACCEPT_BROKER_TERMS" ? "accepted the broker's rate for" :
      details.decision === "COUNTER_OFFER" ? "countered" : details.decision === "DECLINE" ? "declined" : null;
    return action ? `${actor} ${action} ${event.objectId ?? NOT_CAPTURED} at ${(details.quotedRol * 100).toFixed(2)}%.` : null;
  }
  if (event.action === "FourEyesRequested" && details && "breaches" in details && Array.isArray(details.breaches)) {
    return `${actor} requested four-eyes approval. ${details.breaches.map(item =>
      item && typeof item === "object" && "message" in item ? evidenceText(item.message) : NOT_CAPTURED).join("; ")}`;
  }
  if (event.action === "FourEyesApproved") return `${actor} approved the quote.`;
  if (event.action === "FourEyesRejected") return `${actor} rejected the quote.`;
  if (event.action === "QuoteReleased" && details && "channel" in details) {
    return details.channel === "outlook-draft" ? `${actor} prepared the quote in Outlook for review and sending to the broker.` :
      details.channel === "clipboard" ? `${actor} copied the quote for release to the broker.` : null;
  }
  return null;
}
