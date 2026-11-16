from __future__ import annotations

from collections.abc import Mapping
from copy import deepcopy
from dataclasses import dataclass
from typing import Any

from .repository import (
    DocumentNotFoundError,
    TreatyDataRepository,
)
from .rules import (
    rule_r1_broker_vs_bound,
    rule_r2_exposure_delta,
    rule_r3_model_vs_schedule_tiv,
    rule_r4_modelled_loss_delta,
    rule_r5_model_version_change,
    rule_r6_layer_structure_change,
    rule_r7_loss_development,
    rule_r8_backfill_missing_year,
    rule_r9_rate_vs_exposure,
)


class ReconstructionError(RuntimeError):
    pass


@dataclass(frozen=True)
class ReconstructionResult:
    document: dict[str, Any]
    pricing_request: dict[str, Any] | None = None
    raw_findings: tuple[dict[str, Any], ...] = ()
    reconstructed_loss_history: dict[str, Any] | None = None
    idempotent_replay: bool = False

    @property
    def findings(self) -> list[dict[str, Any]]:
        return deepcopy(self.document["findings"])

    @property
    def escalations(self) -> list[dict[str, Any]]:
        return [
            finding
            for finding in deepcopy(self.document["findings"])
            if finding["escalate"]
        ]

    def to_dict(self) -> dict[str, Any]:
        return deepcopy(self.document)


class ExposureReconstructionEngine:
    """Runs the R1-R9 comparison without changing source documents."""

    def __init__(self, repository: TreatyDataRepository) -> None:
        self._repository = repository

    def reconstruct(self, request_id: str) -> ReconstructionResult:
        request = self._repository.get_by_id(request_id)
        if request.get("docType") != "ExposureReconstructionRequest":
            raise ReconstructionError(
                f"{request_id} is not an ExposureReconstructionRequest"
            )
        result_id = _result_id(request)
        try:
            existing = self._repository.get_by_id(result_id)
        except DocumentNotFoundError:
            existing = None
        if existing is not None:
            pricing_request = None
            if existing.get("pricingHandoffRef"):
                pricing_request = self._repository.get_by_id(
                    existing["pricingHandoffRef"]
                )
            return ReconstructionResult(
                existing,
                pricing_request=pricing_request,
                idempotent_replay=True,
            )

        config = self._repository.get_by_id("config-exposure-reconstruction")
        _validate_config(config)
        try:
            inputs = self._resolve_inputs(request)
        except ReconstructionError as error:
            return self._blocked_missing_prior_result(
                request=request,
                config=config,
                reason=str(error),
            )

        findings: list[dict[str, Any]] = []
        findings.extend(
            rule_r1_broker_vs_bound(
                inputs["current_exposure"],
                inputs["prior_exposure"],
                config,
            )
        )
        exposure_findings = rule_r2_exposure_delta(
            inputs["current_exposure"],
            inputs["prior_exposure"],
            config,
        )
        findings.extend(exposure_findings)
        findings.extend(
            rule_r3_model_vs_schedule_tiv(
                inputs["current_model"],
                inputs["current_exposure"],
                config,
            )
        )
        programme_exposure = next(
            item
            for item in exposure_findings
            if item["level"] == "programme"
        )
        model_findings = rule_r4_modelled_loss_delta(
            inputs["current_model"],
            inputs["prior_model"],
            programme_exposure["deltaPct"],
            config,
        )
        findings.extend(model_findings)
        findings.extend(
            rule_r5_model_version_change(
                inputs["current_model"], inputs["prior_model"], config
            )
        )
        findings.extend(
            rule_r6_layer_structure_change(
                inputs["current_terms"], inputs["prior_terms"], config
            )
        )
        findings.extend(
            rule_r7_loss_development(
                inputs["current_loss"], inputs["prior_loss"], config
            )
        )
        backfill_findings, reconstructed_loss, backfill_actions = (
            rule_r8_backfill_missing_year(
                inputs["current_loss"], inputs["prior_loss"], config
            )
        )
        findings.extend(backfill_findings)
        oep_finding = next(
            item
            for item in model_findings
            if item["metric"] == "OEP 1-in-100 blended"
        )
        findings.extend(
            rule_r9_rate_vs_exposure(
                inputs["current_terms"],
                programme_exposure["deltaPct"],
                oep_finding["deltaPct"],
                config,
            )
        )

        previous_results = self._repository.find_by_partition_and_doc_type(
            request["partitionKey"], "ExposureReconstructionResult"
        )
        previous_results = sorted(
            (
                result
                for result in previous_results
                if result.get("treatyId") == request["treatyId"]
                and result.get("requestId") != request["id"]
            ),
            key=lambda result: result["resultVersion"],
        )
        superseded = previous_results[-1] if previous_results else None
        result_version = (
            superseded["resultVersion"] + 1 if superseded is not None else 1
        )
        created_at = request["createdAt"]
        contract_findings = _contract_findings(
            findings, config, inputs["current_exposure"]["currency"]
        )
        actions = [
            {
                "actionId": "A-001",
                "rule": "R7",
                "actionType": "RESTATED",
                "description": (
                    "Restated prior-year loss values from index basis "
                    f"{inputs['prior_loss']['indexBasisYear']} to "
                    f"{inputs['current_loss']['indexBasisYear']} using factor "
                    f"{config['indexing']['lossIndexFactor2026to2027']:g}."
                ),
                "sourceRef": inputs["prior_loss"]["id"],
            },
            *[
                {
                    "actionId": f"A-{index + 2:03d}",
                    "rule": "R8",
                    "actionType": "IMPUTED",
                    "description": (
                        f"Backfilled accident year {action['accidentYear']} "
                        "from prior-year records and flagged it as imputed."
                    ),
                    "sourceRef": inputs["prior_loss"]["id"],
                }
                for index, action in enumerate(backfill_actions)
            ],
        ]
        actions.extend(
            [
                {
                    "actionId": f"A-{len(actions) + 1:03d}",
                    "rule": "R3",
                    "actionType": "RECONCILED",
                    "description": (
                        "Reconciled each vendor modelled TIV to schedule TIV."
                    ),
                    "sourceRef": inputs["current_model"]["id"],
                },
                {
                    "actionId": f"A-{len(actions) + 2:03d}",
                    "rule": "R1",
                    "actionType": "COMPUTED",
                    "description": (
                        "Computed deterministic R1-R9 findings and routed "
                        "threshold breaches for underwriter review."
                    ),
                    "sourceRef": request["id"],
                },
            ]
        )
        audit = _audit_events(
            request=request,
            findings=contract_findings,
            actions=actions,
            occurred_at=created_at,
        )
        escalation_count = sum(
            1 for finding in contract_findings if finding["escalate"]
        )
        input_refs = {
            name: value["id"]
            for name, value in inputs.items()
            if isinstance(value, Mapping) and "id" in value
        }
        result = {
            "id": result_id,
            "docType": "ExposureReconstructionResult",
            "partitionKey": request["partitionKey"],
            "schemaVersion": "1.9.0",
            "resultId": result_id,
            "resultVersion": result_version,
            "requestId": request["id"],
            "treatyId": request["treatyId"],
            "underwritingYear": request["underwritingYear"],
            "submissionId": request.get("submissionId"),
            "intakeResultId": request["intakeResultId"],
            "intakeResultVersion": request["intakeResultVersion"],
            "createdAt": created_at,
            "completedAt": created_at,
            "status": (
                "AWAITING_UNDERWRITER_REVIEW"
                if escalation_count
                else "COMPLETED_NO_ESCALATIONS"
            ),
            "supersedesResultId": (
                superseded["resultId"] if superseded is not None else None
            ),
            "inputRefs": input_refs,
            "summary": {
                "currency": inputs["current_exposure"]["currency"],
                "currentTiv": inputs["current_exposure"]["totals"]["tivTotal"],
                "priorBoundTiv": inputs["prior_exposure"]["totals"]["tivTotal"],
                "brokerStatedPriorTiv": inputs["current_exposure"]["totals"][
                    "priorTivTotalBrokerStated"
                ],
                "deltaPct": programme_exposure["deltaPct"],
                "findingCount": len(contract_findings),
                "escalationCount": escalation_count,
                "openEscalationCount": escalation_count,
            },
            "findings": contract_findings,
            "actions": actions,
            "auditEvents": audit,
            "pricingHandoffRef": None,
        }
        persisted = self._repository.save(result)
        return ReconstructionResult(
            persisted,
            raw_findings=tuple(deepcopy(findings)),
            reconstructed_loss_history=deepcopy(reconstructed_loss),
        )

    def _blocked_missing_prior_result(
        self,
        *,
        request: Mapping[str, Any],
        config: Mapping[str, Any],
        reason: str,
    ) -> ReconstructionResult:
        current_exposure = self._repository.get_by_id(request["exposureRef"])
        current_model = self._repository.get_by_id(
            request["catModelResultsRef"]
        )
        raw_findings = rule_r3_model_vs_schedule_tiv(
            current_model,
            current_exposure,
            config,
        )
        findings = _contract_findings(
            raw_findings,
            config,
            current_exposure["currency"],
        )
        actions = [
            {
                "actionId": "A-001",
                "rule": "R3",
                "actionType": "RECONCILED",
                "description": (
                    "Reconciled modelled TIV to schedule TIV while checks "
                    "requiring prior-year records remained blocked."
                ),
                "sourceRef": current_model["id"],
            }
        ]
        audit = _audit_events(
            request=request,
            findings=findings,
            actions=actions,
            occurred_at=request["createdAt"],
        )
        audit = [
            event for event in audit
            if event["eventType"] != "prior_resolved"
        ]
        for event in audit:
            if (
                event["eventType"] == "rule_evaluated"
                and event["details"]["rule"] != "R3"
            ):
                event["details"]["skippedReason"] = "missing prior data"
        result_id = _result_id(request)
        result = {
            "id": result_id,
            "docType": "ExposureReconstructionResult",
            "partitionKey": request["partitionKey"],
            "schemaVersion": "1.9.0",
            "resultId": result_id,
            "resultVersion": 1,
            "requestId": request["id"],
            "treatyId": request["treatyId"],
            "underwritingYear": request["underwritingYear"],
            "submissionId": request.get("submissionId"),
            "intakeResultId": request["intakeResultId"],
            "intakeResultVersion": request["intakeResultVersion"],
            "createdAt": request["createdAt"],
            "completedAt": request["createdAt"],
            "status": "BLOCKED_MISSING_PRIOR_DATA",
            "blockedReason": reason,
            "supersedesResultId": None,
            "inputRefs": {
                "current_exposure": current_exposure["id"],
                "current_model": current_model["id"],
            },
            "summary": {
                "currency": current_exposure["currency"],
                "currentTiv": current_exposure["totals"]["tivTotal"],
                "priorBoundTiv": 0,
                "brokerStatedPriorTiv": current_exposure["totals"].get(
                    "priorTivTotalBrokerStated"
                ),
                "deltaPct": 0,
                "findingCount": len(findings),
                "escalationCount": sum(
                    1 for finding in findings if finding["escalate"]
                ),
                "openEscalationCount": sum(
                    1 for finding in findings if finding["escalate"]
                ),
            },
            "findings": findings,
            "actions": actions,
            "auditEvents": audit,
            "pricingHandoffRef": None,
        }
        return ReconstructionResult(
            self._repository.save(result),
            raw_findings=tuple(deepcopy(raw_findings)),
        )

    def _resolve_inputs(
        self, request: Mapping[str, Any]
    ) -> dict[str, dict[str, Any]]:
        lineage = self._repository.get_by_id(
            f"lineage-{request['treatyLineageId']}"
        )
        current_lineage = next(
            (
                treaty
                for treaty in lineage["treaties"]
                if treaty["treatyId"] == request["treatyId"]
            ),
            None,
        )
        if current_lineage is None or not current_lineage.get("priorTreatyId"):
            raise ReconstructionError(
                f"No prior treaty lineage for {request['treatyId']}"
            )
        prior_treaty_id = current_lineage["priorTreatyId"]
        partition = request["partitionKey"]

        def prior(doc_type: str) -> dict[str, Any]:
            matches = [
                document
                for document in self._repository.find_by_partition_and_doc_type(
                    partition, doc_type
                )
                if document.get("treatyId") == prior_treaty_id
            ]
            if len(matches) != 1:
                raise ReconstructionError(
                    f"Expected one prior {doc_type} for {prior_treaty_id}, "
                    f"found {len(matches)}"
                )
            return matches[0]

        return {
            "lineage": lineage,
            "current_terms": self._repository.get_by_id(
                request["treatyTermsRef"]
            ),
            "current_exposure": self._repository.get_by_id(
                request["exposureRef"]
            ),
            "current_loss": self._repository.get_by_id(
                request["lossHistoryRef"]
            ),
            "current_model": self._repository.get_by_id(
                request["catModelResultsRef"]
            ),
            "prior_terms": prior("BoundTreatyTerms"),
            "prior_exposure": prior("CanonicalExposureDataset"),
            "prior_loss": prior("LossHistory"),
            "prior_model": prior("CatModelResults"),
        }


def _result_id(request: Mapping[str, Any]) -> str:
    result_scope = request.get("submissionId") or request["treatyId"]
    return (
        f"reconstruction-{result_scope}-"
        f"intake-v{request['intakeResultVersion']}"
    )


def _validate_config(config: Mapping[str, Any]) -> None:
    required = {
        "exposureDeltaPct",
        "cellMaterialityMinTiv",
        "brokerVsBoundTolerancePct",
        "modelVsScheduleTivTolerancePct",
        "modelledLossDeltaPct",
        "lossDevelopmentDeltaPct",
        "layerStructureChange",
    }
    missing = required - set(config.get("thresholds", {}))
    if missing:
        raise ReconstructionError(
            f"Agent config is missing thresholds: {sorted(missing)}"
        )


_RULES = {
    "broker_vs_bound": ("R1", "baseline_integrity"),
    "exposure_delta": ("R2", "exposure_change"),
    "model_vs_schedule_tiv": ("R3", "model_reconciliation"),
    "modelled_loss_delta": ("R4", "modelled_loss_change"),
    "model_version_change": ("R5", "model_version_change"),
    "layer_structure_change": ("R6", "layer_structure_change"),
    "loss_development": ("R7", "loss_development"),
    "backfill_missing_year": ("R8", "data_completeness"),
    "rate_vs_exposure": ("R9", "pricing_context"),
}

_THRESHOLDS = {
    "R1": "brokerVsBoundTolerancePct",
    "R2": "exposureDeltaPct",
    "R3": "modelVsScheduleTivTolerancePct",
    "R4": "modelledLossDeltaPct",
    "R7": "lossDevelopmentDeltaPct",
}

_TITLES = {
    "R1": "Broker-stated expiring exposure differs from bound records",
    "R2": "Current exposure differs from prior bound exposure",
    "R3": "Modelled TIV differs from the submitted schedule",
    "R4": "Modelled loss changed year over year",
    "R5": "Cat model version changed",
    "R6": "Treaty layer structure changed",
    "R7": "Loss developed after restatement",
    "R8": "Missing accident year backfilled",
    "R9": "Rate-on-line context passed to Technical Pricing",
}


def _contract_findings(
    findings: list[dict[str, Any]],
    config: Mapping[str, Any],
    currency: str,
) -> list[dict[str, Any]]:
    converted: list[dict[str, Any]] = []
    for index, finding in enumerate(findings, start=1):
        rule, category = _RULES[finding["rule"]]
        level, dimension = _finding_dimension(finding)
        baseline = finding.get(
            "priorBound",
            finding.get(
                "prior",
                finding.get(
                    "priorIndexedRestated",
                    finding.get("priorIncurredLatest"),
                ),
            ),
        )
        current = finding.get(
            "current",
            finding.get(
                "tivModelled",
                finding.get(
                    "currentIndexed",
                    finding.get("restated"),
                ),
            ),
        )
        if rule == "R5":
            baseline = finding["prior"]
            current = finding["current"]
        if rule == "R1":
            baseline = finding["bound"]
            current = finding["brokerStated"]
        if rule == "R6":
            baseline = finding["priorLimit"]
            current = finding["currentLimit"]
        converted.append(
            {
                "findingId": f"F-{index:03d}",
                "rule": rule,
                "category": category,
                "level": level,
                "dimension": dimension,
                "regionCode": finding.get("regionCode"),
                "lineOfBusiness": finding.get("lineOfBusiness"),
                "metric": finding.get("metric"),
                "accountName": finding.get("account"),
                "severity": "warning" if finding["escalate"] else "info",
                "title": _TITLES[rule],
                "detail": finding.get("note", finding.get("action")),
                "baseline": baseline,
                "current": current,
                "brokerStated": finding.get("brokerStated"),
                "bound": finding.get("bound"),
                "deltaPct": finding.get("deltaPct"),
                "thresholdPct": (
                    config["thresholds"][_THRESHOLDS[rule]]
                    if rule in _THRESHOLDS
                    else None
                ),
                "currency": currency
                if rule in {"R1", "R2", "R3", "R4", "R6", "R7", "R8"}
                else None,
                "escalate": finding["escalate"],
                "status": "OPEN",
                "sourceRefs": [],
            }
        )
    return converted


def _finding_dimension(finding: Mapping[str, Any]) -> tuple[str, str | None]:
    level = finding.get("level")
    if isinstance(level, str):
        values = [
            str(finding[key])
            for key in ("regionCode", "lineOfBusiness")
            if key in finding
        ]
        return level, " / ".join(values) or None
    for key, level_name in (
        ("vendor", "vendor"),
        ("metric", "metric"),
        ("layer", "layer"),
        ("event", "event"),
        ("accidentYear", "accident_year"),
    ):
        if key in finding:
            return level_name, str(finding[key])
    return "programme", None


def _audit_events(
    *,
    request: Mapping[str, Any],
    findings: list[dict[str, Any]],
    actions: list[dict[str, Any]],
    occurred_at: str,
) -> list[dict[str, Any]]:
    events: list[tuple[str, str | None, dict[str, Any]]] = [
        ("er_request_received", None, {}),
        (
            "prior_resolved",
            None,
            {"resolution": "TreatyLineage.priorTreatyId"},
        ),
    ]
    for rule in [f"R{number}" for number in range(1, 10)]:
        events.append(
            (
                "rule_evaluated",
                None,
                {
                    "rule": rule,
                    "findingCount": sum(
                        1 for finding in findings if finding["rule"] == rule
                    ),
                },
            )
        )
    events.extend(
        (
            "action_taken",
            None,
            {
                "actionId": action["actionId"],
                "actionType": action["actionType"],
            },
        )
        for action in actions
    )
    events.extend(
        (
            "escalation_created",
            finding["findingId"],
            {"rule": finding["rule"], "status": finding["status"]},
        )
        for finding in findings
        if finding["escalate"]
    )
    events.extend(
        [
            ("result_saved", None, {}),
        ]
    )
    agent = {"name": "exposure-reconstruction", "version": "1.0.0"}
    return [
        {
            "eventId": f"AE-{index:03d}",
            "eventType": event_type,
            "occurredAt": occurred_at,
            "treatyId": request["treatyId"],
            "requestId": request["id"],
            "findingId": finding_id,
            "agent": agent,
            "details": details,
        }
        for index, (event_type, finding_id, details) in enumerate(
            events, start=1
        )
    ]
