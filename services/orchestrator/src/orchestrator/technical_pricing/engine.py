from __future__ import annotations

from collections.abc import Mapping
from copy import deepcopy
from dataclasses import dataclass
from datetime import date
from hashlib import sha256
import json
from typing import Any

from exposure_reconstruction.repository import TreatyDataRepository

from .core import calculate_price, calculate_rate_change, canonical_peril, vendor_b_models_flood
from .narrative import NarrativeAdapter, build_narrative


class PricingPreconditionError(RuntimeError):
    def __init__(self, failures: list[str]) -> None:
        self.failures = failures
        super().__init__("; ".join(failures))


@dataclass(frozen=True)
class PricingResult:
    document: dict[str, Any]
    idempotent_replay: bool = False

    def to_dict(self) -> dict[str, Any]:
        return deepcopy(self.document)


def validate_preconditions(
    request: Mapping[str, Any],
    assumptions: Mapping[str, Any],
    cat_model: Mapping[str, Any],
) -> None:
    failures = []
    if request.get("blockingIssues"):
        failures.append("TechnicalPricingRequest.blockingIssues must be empty")
    resolutions = request.get("escalationResolutions", [])
    if not resolutions or any(
        not resolution.get("underwriterAction") or resolution.get("underwriterAction") == "OPEN"
        for resolution in resolutions
    ):
        failures.append("Every escalation requires an underwriter action")
    created = date.fromisoformat(str(request["createdAt"])[:10])
    effective = date.fromisoformat(str(assumptions["effectiveFrom"])[:10])
    if (
        not assumptions.get("approvedBy")
        or not assumptions.get("approvalRef")
        or effective > created
    ):
        failures.append("Pricing assumptions are not approved and effective")
    model_resolution = [
        resolution
        for resolution in resolutions
        if resolution.get("rule") == "model_version_change"
    ]
    model_actions = {"ACCEPT", "OVERRIDE"}
    if request.get("exposureBasis"):
        model_actions |= {"NOTED", "LOAD_IN_PRICING", "ASK_BROKER", "SUBJECTIVITY"}
    if not model_resolution or not all(
        resolution.get("underwriterAction") in model_actions
        for resolution in model_resolution
    ):
        failures.append("Model versions are not approved")
    if not cat_model.get("runs"):
        failures.append("Cat model has no approved model runs")
    perils = [canonical_peril(row["peril"]) for row in cat_model.get("aalByPeril", [])]
    if len(set(perils)) != len(perils):
        failures.append("Cat model AAL has duplicate peril labels after case normalization.")
    if (request["adjustmentsFromExposureReconstruction"]["vendorBFloodReplacement"]["apply"]
            and not vendor_b_models_flood(cat_model)):
        if "flood" not in perils:
            failures.append("Vendor B flood replacement requires an explicit flood AAL row.")
        if sum(row["vendorB"] for row in cat_model.get("aalByPeril", [])) <= 0:
            failures.append("Vendor B flood replacement requires positive total Vendor B AAL.")
    vendor_b = next((run for run in cat_model.get("runs", []) if run["vendor"] == "Vendor B"), None)
    if vendor_b and vendor_b.get("businessInterruptionModelled") is False and vendor_b.get("biTivExcluded", 0) > 0:
        adjustment = request.get("adjustmentsFromExposureReconstruction", {}).get("vendorBBiGrossUp")
        approved = any(
            resolution.get("rule") == "model_coverage_gap"
            and "business interruption" in resolution.get("scope", "").lower()
            and resolution.get("underwriterAction") == "OVERRIDE"
            for resolution in resolutions
        )
        if not (
            adjustment and adjustment.get("apply") and approved
            and adjustment.get("modelledTiv") == vendor_b["tivModelled"]
            and adjustment.get("biTivExcluded") == vendor_b["biTivExcluded"]
        ):
            failures.append("Vendor B excluded business interruption requires an explicitly approved BI adjustment matching the live model.")
    if failures:
        raise PricingPreconditionError(failures)


class TechnicalPricingEngine:
    VERSION = "1.0.0"

    def __init__(
        self,
        repository: TreatyDataRepository,
        narrative_adapter: NarrativeAdapter | None = None,
        *,
        strict_errors: bool = False,
    ) -> None:
        self._repository = repository
        self._narrative_adapter = narrative_adapter
        self._strict_errors = strict_errors

    def price(self, request_id: str) -> PricingResult:
        if self._strict_errors:
            return self._price(request_id)
        try:
            return self._price(request_id)
        except Exception as error:
            request = self._repository.getTechnicalPricingRequest(request_id)
            existing = [
                row
                for row in self._repository.find_by_partition_and_doc_type(
                    request["partitionKey"], "TechnicalPricingResult"
                )
                if row.get("requestId") == request["id"]
            ]
            if existing:
                raise
            previous = sorted(
                (
                    row
                    for row in self._repository.find_by_partition_and_doc_type(
                        request["partitionKey"], "TechnicalPricingResult"
                    )
                    if row.get("treatyId") == request["treatyId"]
                ),
                key=lambda row: row["resultVersion"],
            )
            version = previous[-1]["resultVersion"] + 1 if previous else 1
            result_id = f"pricing-result-{request['treatyId']}-v{version}"
            assumptions_version = request["pricingAssumptionsRef"].rsplit(
                "-v", 1
            )[-1]
            config = self._repository.get_by_id("config-technical-pricing")
            document = self._build_error(
                request,
                result_id,
                version,
                previous[-1]["resultId"] if previous else None,
                assumptions_version,
                config,
                str(error),
            )
            return PricingResult(self._repository.savePricingResult(document))

    def _price(self, request_id: str) -> PricingResult:
        request = self._repository.getTechnicalPricingRequest(request_id)
        previous = sorted(
            (
                row
                for row in self._repository.find_by_partition_and_doc_type(
                    request["partitionKey"], "TechnicalPricingResult"
                )
                if row.get("treatyId") == request["treatyId"]
            ),
            key=lambda row: row["resultVersion"],
        )
        existing = next(
            (
                row
                for row in previous
                if row.get("requestId") == request["id"]
            ),
            None,
        )
        if existing:
            return PricingResult(existing, idempotent_replay=True)
        result_version = previous[-1]["resultVersion"] + 1 if previous else 1
        result_id = (
            f"pricing-result-{request['treatyId']}-v{result_version}"
        )

        assumptions_version = request["pricingAssumptionsRef"].rsplit(
            "-v", 1
        )[-1]
        config = self._repository.get_by_id("config-technical-pricing")
        assumptions = self._repository.getPricingAssumptions(
            assumptions_version
        )
        terms = self._repository.get_by_id(request["treatyTermsRef"])
        cat_model = self._repository.get_by_id(request["catModelResultsRef"])
        loss_history = self._repository.get_by_id(request["lossHistoryRef"])
        prior_terms = self._repository.get_by_id(request["priorTreatyTermsRef"])
        prior_cat = self._repository.get_by_id(
            request["priorCatModelResultsRef"]
        )
        try:
            validate_preconditions(request, assumptions, cat_model)
        except PricingPreconditionError as error:
            blocked = self._build_blocked(
                request,
                result_id,
                result_version,
                previous[-1]["resultId"] if previous else None,
                assumptions_version,
                config,
                error.failures,
            )
            return PricingResult(self._repository.savePricingResult(blocked))

        base = calculate_price(
            request, terms, cat_model, loss_history, assumptions
        )
        rate_change = calculate_rate_change(
            terms, prior_terms, cat_model, prior_cat
        )
        sensitivities = []
        for sensitivity in assumptions["sensitivities"]:
            scenario = calculate_price(
                request,
                terms,
                cat_model,
                loss_history,
                assumptions,
                sensitivity["overrides"],
            )
            sensitivities.append(
                {
                    "id": sensitivity["id"],
                    "label": sensitivity["label"],
                    "technicalRateOnLine": {
                        layer["layer"]: layer["technicalRateOnLine"]
                        for layer in scenario["layers"]
                    },
                    "recommendation": {
                        layer["layer"]: layer["recommendation"]
                        for layer in scenario["layers"]
                    },
                    "programmeAdequacyRatio": scenario["programme"][
                        "adequacyRatio"
                    ],
                }
            )
        flags = _build_flags(
            base, rate_change, sensitivities, request, assumptions
        )
        numeric = {
            "development": {
                "incurredAgeToAgeFactors": base["ldfs"],
                "cumulativeToUltimate": base["cdfs"],
            },
            "eventsUsed": base["events"],
            "exposureAdjustments": base["adjustmentFactors"],
            "layers": base["layers"],
            "programme": base["programme"],
            "rateChangeVsPrior": rate_change,
            "sensitivities": sensitivities,
            "flags": flags,
        }
        narrative, rejected = build_narrative(
            numeric, self._narrative_adapter
        )
        audit = _audit_events(
            request,
            assumptions_version,
            rejected,
            request["createdAt"],
        )
        document = {
            "id": result_id,
            "docType": "TechnicalPricingResult",
            "partitionKey": request["partitionKey"],
            "schemaVersion": "1.0.0",
            "resultId": result_id,
            "resultVersion": result_version,
            "supersedesResultId": (
                previous[-1]["resultId"] if previous else None
            ),
            "requestId": request["id"],
            "correlationId": request["correlationId"],
            "treatyId": request["treatyId"],
            "underwritingYear": request["underwritingYear"],
            "createdAt": request["createdAt"],
            "completedAt": request["createdAt"],
            "status": "PRICED",
            "underwriterDecision": None,
            "engineVersion": self.VERSION,
            "assumptionsVersion": assumptions_version,
            "inputRefs": {
                "terms": _content_ref(terms),
                "catModel": _content_ref(cat_model),
                "lossHistory": _content_ref(loss_history),
                "priorTerms": _content_ref(prior_terms),
                "priorCatModel": _content_ref(prior_cat),
            },
            "provenance": _provenance(
                assumptions_version, config, request["createdAt"]
            ),
            **numeric,
            "narrative": narrative,
            "auditEvents": audit,
        }
        return PricingResult(self._repository.savePricingResult(document))

    def _build_blocked(
        self,
        request: Mapping[str, Any],
        result_id: str,
        result_version: int,
        supersedes_result_id: str | None,
        assumptions_version: str,
        config: Mapping[str, Any],
        failures: list[str],
    ) -> dict[str, Any]:
        occurred_at = request["createdAt"]
        return {
            "id": result_id,
            "docType": "TechnicalPricingResult",
            "partitionKey": request["partitionKey"],
            "schemaVersion": "1.0.0",
            "resultId": result_id,
            "resultVersion": result_version,
            "supersedesResultId": supersedes_result_id,
            "requestId": request["id"],
            "correlationId": request["correlationId"],
            "treatyId": request["treatyId"],
            "underwritingYear": request["underwritingYear"],
            "createdAt": occurred_at,
            "completedAt": occurred_at,
            "status": "BLOCKED_PRECONDITION",
            "underwriterDecision": None,
            "engineVersion": self.VERSION,
            "assumptionsVersion": assumptions_version,
            "provenance": _provenance(
                assumptions_version, config, occurred_at
            ),
            "reasons": failures,
            "preconditionFailures": failures,
            "blockedReasons": failures,
            "layers": [],
            "auditEvents": [
                _audit(
                    "PricingRequested",
                    request,
                    assumptions_version,
                    occurred_at,
                ),
                _audit(
                    "PricingPreconditionFailed",
                    request,
                    assumptions_version,
                    occurred_at,
                    {"failures": failures},
                ),
            ],
        }

    def _build_error(
        self,
        request: Mapping[str, Any],
        result_id: str,
        result_version: int,
        supersedes_result_id: str | None,
        assumptions_version: str,
        config: Mapping[str, Any],
        reason: str,
    ) -> dict[str, Any]:
        occurred_at = request["createdAt"]
        return {
            "id": result_id,
            "docType": "TechnicalPricingResult",
            "partitionKey": request["partitionKey"],
            "schemaVersion": "1.0.0",
            "resultId": result_id,
            "resultVersion": result_version,
            "supersedesResultId": supersedes_result_id,
            "requestId": request["id"],
            "correlationId": request["correlationId"],
            "treatyId": request["treatyId"],
            "underwritingYear": request["underwritingYear"],
            "createdAt": occurred_at,
            "completedAt": occurred_at,
            "status": "ERROR",
            "underwriterDecision": None,
            "engineVersion": self.VERSION,
            "assumptionsVersion": assumptions_version,
            "provenance": _provenance(
                assumptions_version, config, occurred_at
            ),
            "processingErrors": [reason],
            "blockedReasons": [reason],
            "layers": [],
            "auditEvents": [
                _audit(
                    "PricingRequested",
                    request,
                    assumptions_version,
                    occurred_at,
                ),
                _audit(
                    "PricingProcessingError",
                    request,
                    assumptions_version,
                    occurred_at,
                    {"reason": reason},
                ),
            ],
        }


def _build_flags(
    base: Mapping[str, Any],
    rate_change: list[dict[str, Any]],
    sensitivities: list[dict[str, Any]],
    request: Mapping[str, Any],
    assumptions: Mapping[str, Any],
) -> list[dict[str, Any]]:
    flags = [
        {
            "flag": "layer_inadequate",
            "layer": layer["layer"],
            "adequacyRatio": layer["adequacyRatio"],
        }
        for layer in base["layers"]
        if layer["adequacyRatio"] < 0.95
    ]
    if base["programme"]["adequacyRatio"] < 1:
        flags.append(
            {
                "flag": "programme_inadequate",
                "adequacyRatio": base["programme"]["adequacyRatio"],
            }
        )
    flags.extend(
        {
            "flag": "rate_cut_vs_risk",
            "layer": row["layer"],
            "rolChangePct": row["rolChangePct"],
            "riskAdjustedRateChangePct": row["riskAdjustedRateChangePct"],
        }
        for row in rate_change
        if row["rolChangePct"] < 0
        and row["riskAdjustedRateChangePct"] < -0.05
    )
    issues = request["adjustmentsFromExposureReconstruction"]["openIssues"]
    flags.extend(
        {
            "flag": "data_quality_load",
            "issue": load["appliesWhen"],
            "loadPct": load["loadPct"],
        }
        for load in assumptions["exposure"]["dataQualityLoads"]
        if load["appliesWhen"] in issues
    )
    for event in base["events"]:
        if event["imputed"]:
            flags.append(
                {
                    "flag": "imputed_year_in_experience",
                    "accidentYear": event["accidentYear"],
                    "layerImpact": "none (below Layer 1 attachment)",
                }
            )
    base_recommendations = {
        layer["layer"]: layer["recommendation"] for layer in base["layers"]
    }
    for sensitivity in sensitivities:
        for layer, recommendation in sensitivity["recommendation"].items():
            if recommendation != base_recommendations[layer]:
                flags.append(
                    {
                        "flag": "sensitivity_flips_recommendation",
                        "sensitivity": sensitivity["id"],
                        "layer": layer,
                        "base": base_recommendations[layer],
                        "sensitivity_result": recommendation,
                    }
                )
    return flags


def _audit_events(
    request: Mapping[str, Any],
    assumptions_version: str,
    narrative_rejected: bool,
    occurred_at: str,
) -> list[dict[str, Any]]:
    return [
        _audit(
            "PricingRequested",
            request,
            assumptions_version,
            occurred_at,
        ),
        _audit(
            "PricingCompleted",
            request,
            assumptions_version,
            occurred_at,
        ),
        _audit(
            "PricingNarrativeGenerated",
            request,
            assumptions_version,
            occurred_at,
            {"numericGuardFallback": narrative_rejected},
        ),
    ]


def _audit(
    event_type: str,
    request: Mapping[str, Any],
    assumptions_version: str,
    occurred_at: str,
    details: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        "eventId": f"pricing-{event_type}-{request['requestId']}",
        "eventType": event_type,
        "occurredAt": occurred_at,
        "treatyId": request["treatyId"],
        "requestId": request["requestId"],
        "correlationId": request["correlationId"],
        "agentVersion": TechnicalPricingEngine.VERSION,
        "engineVersion": TechnicalPricingEngine.VERSION,
        "assumptionsVersion": assumptions_version,
        "details": deepcopy(dict(details or {})),
    }


def _content_ref(document: Mapping[str, Any]) -> dict[str, str]:
    serialized = json.dumps(
        document,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    return {
        "id": str(document["id"]),
        "contentHash": f"sha256:{sha256(serialized).hexdigest()}",
    }


def _provenance(
    assumptions_version: str,
    config: Mapping[str, Any],
    occurred_at: str,
) -> dict[str, Any]:
    llm = config["llm"]
    return {
        "agentVersion": TechnicalPricingEngine.VERSION,
        "engineVersion": TechnicalPricingEngine.VERSION,
        "assumptionsVersion": assumptions_version,
        "narrative": {
            "llmDeployment": llm["deployment"],
            "promptVersion": llm["promptVersion"],
        },
        "timestamps": {
            "requestedAt": occurred_at,
            "completedAt": occurred_at,
        },
    }
