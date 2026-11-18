import matrix from "../appsettings/authority-matrix.v2026.11.json" with { type: "json" };
import roleMappings from "../appsettings/entra-role-mappings.v2026.11.json" with { type: "json" };
import { principal } from "./broker-query.mjs";

export const authorityMatrix = matrix;
export const normalizeUpn = value => String(value ?? "").trim().toLowerCase();

export class BindError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function getUserRoles(request) {
  const encoded = request.headers["x-ms-client-principal"];
  if (!encoded) return [];
  principal(request);
  const decoded = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
  const types = new Set(["roles", "role", "http://schemas.microsoft.com/ws/2008/06/identity/claims/role"]);
  if (typeof decoded.role_typ === "string") types.add(decoded.role_typ);
  return [...new Set(decoded.claims.filter(claim => types.has(claim.typ)).map(claim =>
    Object.hasOwn(roleMappings.roles, claim.val) ? roleMappings.roles[claim.val] : claim.val))];
}

export function authenticatedBindUser(request) {
  const identity = principal(request);
  const encoded = request.headers["x-ms-client-principal"];
  const { claims = [] } = encoded ? JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) : {};
  if (claims.some(claim => (/(^|\/)idtyp$/.test(claim.typ) && claim.val === "app") || claim.typ === "xms_mirid")) {
    throw new BindError(403, "Quote and bind actions require a signed-in human, not a service or agent identity.");
  }
  if (!identity?.userId || !identity.email || !identity.displayName) {
    throw new BindError(401, "An Entra sign-in with object ID, UPN and display name is required.");
  }
  return { userId: identity.userId, upn: identity.email, displayName: identity.displayName, roles: getUserRoles(request) };
}

export function requireBindRole(request, role) {
  const user = authenticatedBindUser(request);
  if (!user.roles.includes(role) || (role === "Underwriter" && user.roles.includes("SeniorUnderwriter"))) {
    throw new BindError(403, `${role} authority is required. SeniorUnderwriters may only review quotes.`);
  }
  return user;
}

export function delegatedAuthority(user, configuration = matrix) {
  const candidates = configuration.authorities.filter(item => user.roles.includes(item.role));
  const specific = candidates.filter(item => item.upn && normalizeUpn(item.upn) === normalizeUpn(user.upn));
  const applicable = specific.length ? specific : candidates.filter(item => !item.upn);
  if (applicable.length !== 1) throw new BindError(403, "No unambiguous delegated authority is configured for this user.");
  return applicable[0];
}

export function configuredApprover(configuration = matrix, requester = null) {
  const candidates = configuration.approvers.filter(item => item.role === "SeniorUnderwriter" &&
    normalizeUpn(item.upn) !== normalizeUpn(requester?.upn));
  if (!candidates.length) throw new BindError(409, "A different SeniorUnderwriter approver must be configured.");
  return candidates[0];
}

export function canResetDemo(user, treatyId, configuration = matrix, environment = process.env) {
  return environment.DEMO_MODE === "true" && configuration.demoTreatyIds.includes(treatyId) &&
    configuration.demoResetAdministratorUpns.some(upn => normalizeUpn(upn) === normalizeUpn(user.upn));
}
