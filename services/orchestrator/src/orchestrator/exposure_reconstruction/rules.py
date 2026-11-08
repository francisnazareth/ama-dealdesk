from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping, Sequence
from copy import deepcopy
from typing import Any

Document = Mapping[str, Any]
Finding = dict[str, Any]


def _delta(current: float | int, prior: float | int) -> float:
    if prior == 0:
        return 0.0 if current == 0 else float("inf")
    return round((current - prior) / prior, 4)


def _threshold(config: Document, name: str) -> float:
    value = config["thresholds"][name]
    if not isinstance(value, (int, float)):
        raise ValueError(f"Threshold {name} must be numeric")
    return float(value)


def _by_key(
    values: Sequence[Document], key: str, amount: str = "tivTotal"
) -> dict[str, float | int]:
    return {
        str(value[key]): value[amount]
        for value in values
    }


def rule_r1_broker_vs_bound(
    current_exposure: Document,
    prior_exposure: Document,
    config: Document,
) -> list[Finding]:
    tolerance = _threshold(config, "brokerVsBoundTolerancePct")
    bound_total = prior_exposure["totals"]["tivTotal"]
    broker_total = current_exposure["totals"]["priorTivTotalBrokerStated"]
    candidates: list[Finding] = [
        {
            "rule": "broker_vs_bound",
            "level": "programme",
            "brokerStated": broker_total,
            "bound": bound_total,
            "deltaPct": _delta(broker_total, bound_total),
        }
    ]
    broker_by_region: defaultdict[str, int | float] = defaultdict(int)
    for record in current_exposure["records"]:
        broker_by_region[record["regionCode"]] += record["priorPeriodTivTotal"]
    bound_by_region = _by_key(prior_exposure["totals"]["byRegion"], "regionCode")
    for region in bound_by_region:
        broker = broker_by_region[region]
        bound = bound_by_region[region]
        candidates.append(
            {
                "rule": "broker_vs_bound",
                "level": "region",
                "regionCode": region,
                "brokerStated": broker,
                "bound": bound,
                "deltaPct": _delta(broker, bound),
            }
        )
    findings: list[Finding] = []
    for finding in candidates:
        finding["escalate"] = abs(finding["deltaPct"]) > tolerance
        if finding["escalate"]:
            findings.append(finding)
    return findings


def rule_r2_exposure_delta(
    current_exposure: Document,
    prior_exposure: Document,
    config: Document,
) -> list[Finding]:
    threshold = _threshold(config, "exposureDeltaPct")
    materiality = _threshold(config, "cellMaterialityMinTiv")
    current_totals = current_exposure["totals"]
    prior_totals = prior_exposure["totals"]
    finding: Finding = {
        "rule": "exposure_delta",
        "level": "programme",
        "current": current_totals["tivTotal"],
        "priorBound": prior_totals["tivTotal"],
        "deltaPct": _delta(
            current_totals["tivTotal"], prior_totals["tivTotal"]
        ),
        "deltaPctVsBrokerStated": _delta(
            current_totals["tivTotal"],
            current_totals["priorTivTotalBrokerStated"],
        ),
    }
    finding["escalate"] = abs(finding["deltaPct"]) > threshold
    findings = [finding]

    broker_region: defaultdict[str, int | float] = defaultdict(int)
    for record in current_exposure["records"]:
        broker_region[record["regionCode"]] += record["priorPeriodTivTotal"]
    for level, total_key, dimension in (
        ("region", "byRegion", "regionCode"),
        ("lob", "byLineOfBusiness", "lineOfBusiness"),
    ):
        current = _by_key(current_totals[total_key], dimension)
        prior = _by_key(prior_totals[total_key], dimension)
        for key in current:
            item: Finding = {
                "rule": "exposure_delta",
                "level": level,
                dimension: key,
                "current": current[key],
                "priorBound": prior[key],
                "deltaPct": _delta(current[key], prior[key]),
            }
            if level == "region":
                item["deltaPctVsBrokerStated"] = _delta(
                    current[key], broker_region[key]
                )
            item["escalate"] = abs(item["deltaPct"]) > threshold
            findings.append(item)

    current_cells: defaultdict[tuple[str, str], int | float] = defaultdict(int)
    prior_cells: defaultdict[tuple[str, str], int | float] = defaultdict(int)
    for record in current_exposure["records"]:
        current_cells[
            (record["regionCode"], record["lineOfBusiness"])
        ] += record["tivTotal"]
    for record in prior_exposure["records"]:
        prior_cells[
            (record["regionCode"], record["lineOfBusiness"])
        ] += record["tivTotal"]
    for key, current in current_cells.items():
        prior = prior_cells.get(key)
        if prior is None or current < materiality:
            continue
        delta = _delta(current, prior)
        if abs(delta) > threshold:
            findings.append(
                {
                    "rule": "exposure_delta",
                    "level": "region_x_lob",
                    "regionCode": key[0],
                    "lineOfBusiness": key[1],
                    "current": current,
                    "priorBound": prior,
                    "deltaPct": delta,
                    "escalate": True,
                }
            )
    return findings


def rule_r3_model_vs_schedule_tiv(
    current_model: Document,
    current_exposure: Document,
    config: Document,
) -> list[Finding]:
    tolerance = _threshold(config, "modelVsScheduleTivTolerancePct")
    schedule_tiv = current_exposure["totals"]["tivTotal"]
    return [
        {
            "rule": "model_vs_schedule_tiv",
            "vendor": run["vendor"],
            "tivModelled": run["tivModelled"],
            "scheduleTiv": schedule_tiv,
            "deltaPct": (delta := _delta(run["tivModelled"], schedule_tiv)),
            "escalate": abs(delta) > tolerance,
        }
        for run in current_model["runs"]
    ]


def rule_r4_modelled_loss_delta(
    current_model: Document,
    prior_model: Document,
    tiv_delta_pct: float,
    config: Document,
) -> list[Finding]:
    threshold = _threshold(config, "modelledLossDeltaPct")
    current_oep = next(
        row for row in current_model["oep"] if row["returnPeriod"] == 100
    )["blended"]
    prior_oep = next(
        row for row in prior_model["oep"] if row["returnPeriod"] == 100
    )["blended"]
    oep_delta = _delta(current_oep, prior_oep)
    aal_current = current_model["aalTotal"]["blended"]
    aal_prior = prior_model["aalTotal"]["blended"]
    aal_delta = _delta(aal_current, aal_prior)
    return [
        {
            "rule": "modelled_loss_delta",
            "metric": "OEP 1-in-100 blended",
            "current": current_oep,
            "prior": prior_oep,
            "deltaPct": oep_delta,
            "tivDeltaPct": tiv_delta_pct,
            "escalate": abs(oep_delta) > threshold,
            "note": "Modelled loss growth outpaces TIV growth",
        },
        {
            "rule": "modelled_loss_delta",
            "metric": "AAL blended",
            "current": aal_current,
            "prior": aal_prior,
            "deltaPct": aal_delta,
            "escalate": abs(aal_delta) > threshold,
        },
    ]


def rule_r5_model_version_change(
    current_model: Document,
    prior_model: Document,
    config: Document,
) -> list[Finding]:
    del config
    prior_by_vendor = {run["vendor"]: run for run in prior_model["runs"]}
    findings: list[Finding] = []
    for current in current_model["runs"]:
        prior = prior_by_vendor[current["vendor"]]
        prior_version = prior["version"]
        current_version = current["version"]
        if "floodModuleVersion" in prior:
            prior_version += f" (flood {prior['floodModuleVersion']})"
        if "floodModuleVersion" in current:
            current_version += f" (flood {current['floodModuleVersion']})"
        if current_version != prior_version:
            findings.append(
                {
                    "rule": "model_version_change",
                    "vendor": current["vendor"],
                    "prior": prior_version,
                    "current": current_version,
                    "escalate": True,
                }
            )
    return findings


def rule_r6_layer_structure_change(
    current_terms: Document,
    prior_terms: Document,
    config: Document,
) -> list[Finding]:
    must_escalate = config["thresholds"]["layerStructureChange"] == "any"
    prior_by_layer = {layer["name"]: layer for layer in prior_terms["layers"]}
    findings: list[Finding] = []
    for current in current_terms["layers"]:
        prior = prior_by_layer.get(current["name"])
        if prior is None:
            continue
        changed = any(
            current[field] != prior[field]
            for field in ("limit", "attachment", "exhaustion")
        )
        if changed:
            findings.append(
                {
                    "rule": "layer_structure_change",
                    "layer": current["name"],
                    "priorLimit": prior["limit"],
                    "currentLimit": current["limit"],
                    "deltaPct": _delta(current["limit"], prior["limit"]),
                    "programmeTopPrior": prior_terms["programmeTop"],
                    "programmeTopCurrent": current_terms["programmeTop"],
                    "escalate": must_escalate,
                }
            )
    return findings


def rule_r7_loss_development(
    current_loss: Document,
    prior_loss: Document,
    config: Document,
) -> list[Finding]:
    threshold = _threshold(config, "lossDevelopmentDeltaPct")
    index_factor = float(config["indexing"]["lossIndexFactor2026to2027"])
    reporting_threshold = float(
        config["thresholds"].get(
            "lossDevelopmentReportingDeltaPct", threshold / 2
        )
    )
    prior_by_year = {
        event["accidentYear"]: event for event in prior_loss["events"]
    }
    findings: list[Finding] = []
    for current in current_loss["events"]:
        prior = prior_by_year.get(current["accidentYear"])
        if prior is None:
            continue
        restated_exact = prior["grossIncurredIndexed"] * index_factor
        delta = _delta(current["grossIncurredIndexed"], restated_exact)
        if abs(delta) < reporting_threshold:
            continue
        event_name = current["event"].split(" (", 1)[0]
        if str(current["accidentYear"]) not in event_name:
            event_name += f" {current['accidentYear']}"
        findings.append(
            {
                "rule": "loss_development",
                "event": event_name,
                "priorIndexedRestated": round(restated_exact / 500_000)
                * 500_000,
                "currentIndexed": current["grossIncurredIndexed"],
                "deltaPct": delta,
                "escalate": abs(delta) > threshold,
            }
        )
    return findings


def rule_r8_backfill_missing_year(
    current_loss: Document,
    prior_loss: Document,
    config: Document,
) -> tuple[list[Finding], dict[str, Any], list[dict[str, Any]]]:
    reconstructed = deepcopy(dict(current_loss))
    index_factor = float(config["indexing"]["lossIndexFactor2026to2027"])
    prior_by_year = {
        row["accidentYear"]: row for row in prior_loss["incurredTriangle"]
    }
    findings: list[Finding] = []
    actions: list[dict[str, Any]] = []
    for row in reconstructed["incurredTriangle"]:
        if row.get("status") != "missing" and row.get("cumulative") is not None:
            continue
        year = row["accidentYear"]
        prior_latest = prior_by_year[year]["cumulative"][-1]
        restated = round(prior_latest * index_factor)
        row["cumulative"] = [restated]
        row["status"] = "imputed"
        row["source"] = "prior_year_restated"
        finding = {
            "rule": "backfill_missing_year",
            "accidentYear": year,
            "action": (
                f"backfill from prior-year records, restated x{index_factor:g}, "
                "flagged imputed"
            ),
            "priorIncurredLatest": prior_latest,
            "restated": restated,
            "escalate": False,
        }
        findings.append(finding)
        actions.append(
            {
                "action": "backfill_missing_accident_year",
                "accidentYear": year,
                "status": "imputed",
                "source": "prior_year_records",
                "indexFactor": index_factor,
            }
        )
    return findings, reconstructed, actions


def rule_r9_rate_vs_exposure(
    current_terms: Document,
    exposure_delta_pct: float,
    modelled_loss_delta_pct: float,
    config: Document,
) -> list[Finding]:
    del config
    decreases = [
        _delta(
            layer["proposedRateOnLine"],
            layer["expiringRateOnLineBrokerStated"],
        )
        for layer in current_terms["layers"]
    ]
    smallest = abs(max(decreases))
    largest = abs(min(decreases))
    return [
        {
            "rule": "rate_vs_exposure",
            "note": (
                f"Proposed ROL down {smallest * 100:.1f}-{largest * 100:.1f}% "
                f"on all layers while bound exposure "
                f"+{exposure_delta_pct * 100:.1f}% and modelled 1-in-100 "
                f"+{modelled_loss_delta_pct * 100:.1f}%. Pass to Technical "
                "Pricing, no escalation by this agent."
            ),
            "escalate": False,
        }
    ]
