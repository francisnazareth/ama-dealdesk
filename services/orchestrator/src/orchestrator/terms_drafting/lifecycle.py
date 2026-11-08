from __future__ import annotations

from collections.abc import Mapping, Sequence
from copy import deepcopy
from typing import Any


class TermsDraftTransitionError(RuntimeError):
    pass


def resolve_escalation(
    draft: Mapping[str, Any],
    *,
    escalation_index: int,
    decision: str,
    actor: str,
    roles: Sequence[str],
    decided_at: str,
    reason: str | None = None,
) -> dict[str, Any]:
    if draft["status"] not in {
        "AWAITING_UNDERWRITER_APPROVAL",
        "READY_FOR_RELEASE",
    }:
        raise TermsDraftTransitionError(
            "Only an approval-stage draft can resolve escalations"
        )
    escalation = draft["escalations"][escalation_index]
    role_set = set(roles)
    if escalation["rule"] == "rate_below_technical_authority":
        required = "senior_underwriter"
    elif escalation["rule"] == "non_standard_clause":
        required = (
            "group_legal"
            if any(
                approval.get("escalationIndex") == escalation_index
                and approval.get("role") == "underwriter"
                for approval in draft.get("approvals", [])
            )
            else "underwriter"
        )
    else:
        required = "underwriter"
    if required not in role_set:
        raise TermsDraftTransitionError(
            f"Escalation requires role {required}"
        )
    if decision not in {"APPROVE", "REJECT"}:
        raise TermsDraftTransitionError(
            "Decision must be APPROVE or REJECT"
        )
    revised = _next_version(draft)
    revised.setdefault("approvals", []).append(
        {
            "escalationIndex": escalation_index,
            "rule": escalation["rule"],
            "decision": decision,
            "actor": actor,
            "role": required,
            "decidedAt": decided_at,
            "reason": reason,
        }
    )
    if decision == "REJECT":
        revised["status"] = "REJECTED"
        return revised
    revised["status"] = (
        "READY_FOR_RELEASE"
        if _all_escalations_approved(revised)
        else "AWAITING_UNDERWRITER_APPROVAL"
    )
    return revised


def revise_rejected_draft(
    draft: Mapping[str, Any],
    *,
    clauses: Sequence[Mapping[str, Any]],
    revised_by: str,
    revised_at: str,
) -> dict[str, Any]:
    if draft["status"] != "REJECTED":
        raise TermsDraftTransitionError(
            "Only a rejected draft can be revised"
        )
    expected = {
        clause["clauseId"]: clause["text"] for clause in draft["clauses"]
    }
    proposed = {
        clause["clauseId"]: clause["text"] for clause in clauses
    }
    if proposed != expected:
        raise TermsDraftTransitionError(
            "Revision cannot alter controlled clause wording"
        )
    revised = _next_version(draft)
    revised["clauses"] = deepcopy(list(clauses))
    revised["approvals"] = []
    revised["status"] = (
        "AWAITING_UNDERWRITER_APPROVAL"
        if revised["escalations"]
        else "READY_FOR_RELEASE"
    )
    revised["revision"] = {
        "revisedBy": revised_by,
        "revisedAt": revised_at,
        "reason": "REJECTION_REVISION",
    }
    return revised


def release_terms_draft(
    draft: Mapping[str, Any],
    *,
    released_by: str,
    roles: Sequence[str],
    released_at: str,
) -> dict[str, Any]:
    if draft["status"] != "READY_FOR_RELEASE":
        raise TermsDraftTransitionError(
            "Draft must be READY_FOR_RELEASE before release"
        )
    if "underwriter" not in set(roles):
        raise TermsDraftTransitionError(
            "Release requires role underwriter"
        )
    released = _next_version(draft)
    released["status"] = "RELEASED"
    released["releasedAt"] = released_at
    released["releasedBy"] = released_by
    return released


def _all_escalations_approved(draft: Mapping[str, Any]) -> bool:
    approvals = draft.get("approvals", [])
    for index, escalation in enumerate(draft["escalations"]):
        approved_roles = {
            approval["role"]
            for approval in approvals
            if approval["escalationIndex"] == index
            and approval["decision"] == "APPROVE"
        }
        required = (
            {"senior_underwriter"}
            if escalation["rule"] == "rate_below_technical_authority"
            else {"underwriter", "group_legal"}
            if escalation["rule"] == "non_standard_clause"
            else {"underwriter"}
        )
        if not required <= approved_roles:
            return False
    return True


def _next_version(draft: Mapping[str, Any]) -> dict[str, Any]:
    revised = deepcopy(dict(draft))
    previous_id = str(draft["id"])
    major, minor = (
        int(part) for part in str(draft["draftVersion"]).split(".", 1)
    )
    sequence = int(previous_id.rsplit("-v", 1)[-1]) + 1
    revised["id"] = f"{previous_id.rsplit('-v', 1)[0]}-v{sequence}"
    revised["draftVersion"] = f"{major}.{minor + 1}"
    revised["supersedesDraftId"] = previous_id
    revised["releasedAt"] = None
    return revised
