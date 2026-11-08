from __future__ import annotations

from collections.abc import Mapping, Sequence
from copy import deepcopy
from typing import Any


class HandoffNotReadyError(RuntimeError):
    pass


def build_terms_drafting_request(
    pricing_result: Mapping[str, Any],
    layer_decisions: Sequence[Mapping[str, Any]],
    *,
    decided_by: str,
    decided_at: str,
) -> dict[str, Any]:
    if pricing_result.get("status") != "PRICED":
        raise HandoffNotReadyError("Pricing result is not priced")
    expected = {layer["layer"] for layer in pricing_result["layers"]}
    decisions = {decision.get("layer"): decision for decision in layer_decisions}
    if set(decisions) != expected:
        raise HandoffNotReadyError("Every priced layer requires a decision")
    permitted = {"ACCEPT", "EDIT"}
    if any(decision.get("decision") not in permitted for decision in decisions.values()):
        raise HandoffNotReadyError(
            "Terms drafting requires ACCEPT or EDIT for every layer"
        )
    selected_terms = []
    for layer in pricing_result["layers"]:
        decision = decisions[layer["layer"]]
        selected_terms.append(
            {
                "layer": layer["layer"],
                "rateOnLine": (
                    decision["rateOnLine"]
                    if decision["decision"] == "EDIT"
                    else (
                        layer["counterOfferRateOnLine"]
                        or layer["proposedRateOnLine"]
                    )
                ),
                "decision": decision["decision"],
            }
        )
    result_id = pricing_result["resultId"]
    return {
        "id": f"terms-drafting-{result_id}",
        "docType": "TermsDraftingRequest",
        "partitionKey": pricing_result["partitionKey"],
        "treatyId": pricing_result["treatyId"],
        "pricingResultId": result_id,
        "pricingResultVersion": pricing_result["resultVersion"],
        "decidedBy": decided_by,
        "decidedAt": decided_at,
        "selectedTerms": deepcopy(selected_terms),
        "status": "READY_FOR_TERMS_DRAFTING",
    }
