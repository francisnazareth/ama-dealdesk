from __future__ import annotations

import copy
import math
from collections.abc import Mapping
from typing import Any


def canonical_peril(label: str) -> str:
    value = label.strip().casefold()
    return "flood" if value == "river and flash flood" else value


def vendor_b_models_flood(cat_model: Mapping[str, Any]) -> bool:
    return any(
        run["vendor"] == "Vendor B"
        and any(canonical_peril(peril) == "flood" for peril in run["perilsModelled"])
        for run in cat_model["runs"]
    )


def chain_ladder_ldfs(
    triangle: list[dict[str, Any]], ages: list[int]
) -> tuple[list[float], list[float]]:
    rows = [row["cumulative"] for row in triangle if row["cumulative"]]
    factors = []
    for index in range(len(ages) - 1):
        numerator = sum(row[index + 1] for row in rows if len(row) > index + 1)
        denominator = sum(row[index] for row in rows if len(row) > index + 1)
        factors.append(numerator / denominator if denominator else 1.0)
    cumulative = [1.0] * len(ages)
    for index in range(len(ages) - 2, -1, -1):
        cumulative[index] = cumulative[index + 1] * factors[index]
    return factors, cumulative


def layer_loss(loss: float, attachment: float, limit: float) -> float:
    return max(0.0, min(loss - attachment, limit))


def calculate_price(
    request: Mapping[str, Any],
    terms: Mapping[str, Any],
    cat_model: Mapping[str, Any],
    loss_history: Mapping[str, Any],
    assumptions: Mapping[str, Any],
    overrides: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    basis = copy.deepcopy(dict(assumptions))
    confirmed_basis = request.get("exposureBasis")
    if confirmed_basis:
        weights = confirmed_basis["modelWeights"]
        if (
            not all(isinstance(value, (int, float)) and not isinstance(value, bool)
                    and math.isfinite(value) and 0 <= value <= 100
                    for value in (weights["modelA"], weights["modelB"]))
            or not math.isclose(weights["modelA"] + weights["modelB"], 100, abs_tol=1e-6)
        ):
            raise ValueError("Confirmed model weights must sum to 100 percent")
        basis["exposure"]["blendWeightVendorA"] = weights["modelA"] / 100
    for path, value in (overrides or {}).items():
        current = basis
        keys = path.split(".")
        for key in keys[:-1]:
            current = current[key]
        current[keys[-1]] = value

    valuation_year = int(loss_history["valuationDate"][:4])
    ages = loss_history["developmentAgesMonths"]
    factors, cumulative = chain_ladder_ldfs(
        loss_history["incurredTriangle"], ages
    )
    years = list(
        range(
            basis["experience"]["periodStart"],
            basis["experience"]["periodEnd"] + 1,
        )
    )
    events = []
    for source in loss_history["events"]:
        age = (valuation_year - source["accidentYear"] + 1) * 12
        index = ages.index(age) if age in ages else len(ages) - 1
        development = (
            cumulative[index]
            if basis["experience"]["applyDevelopment"]
            else 1.0
        )
        events.append(
            {
                "event": source["event"],
                "accidentYear": source["accidentYear"],
                "indexed": source["grossIncurredIndexed"],
                "ageMonths": age,
                "cdf": round(development, 4),
                "ultimate": source["grossIncurredIndexed"] * development,
                "imputed": False,
            }
        )
    adjustments = request["adjustmentsFromExposureReconstruction"]
    for backfill in adjustments["lossHistoryBackfills"]:
        events.append(
            {
                "event": backfill.get("event", f"AY{backfill['accidentYear']} aggregate (imputed)"),
                "accidentYear": backfill["accidentYear"],
                "indexed": backfill["restatedIndexed"],
                "ageMonths": None,
                "cdf": 1.0,
                "ultimate": backfill["restatedIndexed"],
                "imputed": True,
            }
        )

    aal = cat_model["aalByPeril"]
    vendor_a = {canonical_peril(row["peril"]): row["vendorA"] for row in aal}
    vendor_b = {canonical_peril(row["peril"]): row["vendorB"] for row in aal}
    total_b = sum(vendor_b.values())
    factor_a = factor_b = 1.0
    adjustment_factors = []
    if adjustments["vendorBFloodReplacement"]["apply"] and vendor_b_models_flood(cat_model):
        adjustment_factors.append({
            "id": "ADJ-FLOOD-B", "vendor": "Vendor B", "factor": 1.0,
            "basis": "Flood replacement not applied: the verified Vendor B run explicitly models flood.",
        })
    elif adjustments["vendorBFloodReplacement"]["apply"]:
        new_b = (
            total_b
            - vendor_b["flood"]
            + vendor_a["flood"]
            * basis["exposure"]["vendorBFloodFromVendorAScale"]
        )
        factor = new_b / total_b
        factor_b *= factor
        adjustment_factors.append(
            {
                "id": "ADJ-FLOOD-B",
                "vendor": "Vendor B",
                "factor": round(factor, 4),
                "basis": (
                    "Replace broker flood load (12% of windstorm) with "
                    "Vendor A flood AAL"
                ),
            }
        )
    if adjustments["vendorBTivGrossUp"]["apply"]:
        factor = (
            adjustments["vendorBTivGrossUp"]["scheduleTiv"]
            / adjustments["vendorBTivGrossUp"]["modelledTiv"]
        )
        factor_b *= factor
        adjustment_factors.append(
            {
                "id": "ADJ-TIV-B",
                "vendor": "Vendor B",
                "factor": round(factor, 4),
                "basis": adjustments["vendorBTivGrossUp"].get(
                    "basis", "Gross up for dropped locations (pro rata TIV)"
                ),
            }
        )
    bi_adjustment = adjustments.get("vendorBBiGrossUp")
    if bi_adjustment and bi_adjustment["apply"]:
        modelled_tiv = bi_adjustment["modelledTiv"]
        excluded_bi = bi_adjustment["biTivExcluded"]
        if modelled_tiv <= 0 or excluded_bi < 0:
            raise ValueError("BI gross-up requires positive modelled TIV and non-negative excluded BI TIV")
        factor = (modelled_tiv + excluded_bi) / modelled_tiv
        factor_b *= factor
        adjustment_factors.append({
            "id": "ADJ-BI-B", "vendor": "Vendor B", "factor": round(factor, 4),
            "basis": "Approved pro rata gross-up for excluded business interruption TIV",
        })
    data_quality_load = sum(
        load["loadPct"]
        for load in basis["exposure"]["dataQualityLoads"]
        if load["appliesWhen"] in adjustments["openIssues"]
    )
    if confirmed_basis:
        for loading in confirmed_basis["loadings"]:
            value = loading["percentage"]
            if value is not None:
                if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not 0 <= value <= 100:
                    raise ValueError("Finding loadings must be blank or percentages between 0 and 100")
                data_quality_load += value / 100
    weight_a = basis["exposure"]["blendWeightVendorA"]
    layer_terms = {layer["name"]: layer for layer in terms["layers"]}
    loadings = basis["loadings"]
    output = []
    for loss_cost in cat_model["layerLossCost"]:
        name = loss_cost["layer"]
        layer = layer_terms[name]
        limit = layer["limit"]
        attachment = layer["attachment"]
        expected_a = loss_cost["expectedLossVendorA"] * factor_a
        expected_b = loss_cost["expectedLossVendorB"] * factor_b
        exposure_loss = (
            (weight_a * expected_a + (1 - weight_a) * expected_b)
            * (1 + data_quality_load)
            * basis["exposure"].get("shock", 1.0)
        )
        recoveries = []
        total = 0.0
        hits = 0
        for event in events:
            recovery = layer_loss(event["ultimate"], attachment, limit)
            if recovery > 0:
                hits += 1
                recoveries.append(
                    {
                        "event": event["event"],
                        "accidentYear": event["accidentYear"],
                        "recovery": round(recovery),
                    }
                )
            total += recovery
        burning_cost = total / len(years)
        credibility = basis["credibility"]
        z = (
            min(
                credibility["maxZ"],
                math.sqrt(hits / credibility["fullCredibilityEventCount"]),
            )
            if credibility["method"] == "sqrt_event_count"
            else credibility["fixedZ"][name]
        )
        expected_loss = z * burning_cost + (1 - z) * exposure_loss
        return_period = loadings["capitalReturnPeriod"]
        ground_up = next(
            row["blended"]
            for row in sorted(
                cat_model["oep"], key=lambda row: row["returnPeriod"]
            )
            if row["returnPeriod"] == return_period
        ) * basis["exposure"].get("shock", 1.0)
        capital = (
            max(0.0, layer_loss(ground_up, attachment, limit) - expected_loss)
            * loadings["diversificationFactor"]
        )
        risk_load = capital * loadings["costOfCapital"]
        net_required = expected_loss + risk_load
        gross_divisor = (
            1 - loadings["brokerage"] - loadings["internalExpense"]
        )
        reinstatement = (
            1
            + expected_loss
            / limit
            * loadings["reinstatementPremiumPct"]
            if loadings["creditReinstatementPremium"]
            else 1.0
        )
        premium = net_required / gross_divisor / reinstatement
        indicated_premium = premium
        minimum_premium = limit * loadings.get("minimumRateOnLine", 0)
        premium = max(premium, minimum_premium)
        technical_rol = premium / limit
        proposed_rol = layer["proposedRateOnLine"]
        adequacy = proposed_rol / technical_rol
        bands = basis["recommendation"]
        if adequacy >= bands["adequateMin"]:
            recommendation = "ACCEPT"
        elif adequacy >= bands["marginalMin"]:
            recommendation = "ACCEPT_WITH_NOTE"
        else:
            recommendation = "COUNTER_OFFER"
        step = bands["roundRolTo"]
        counter = (
            math.ceil(technical_rol / step - 1e-9) * step
            if recommendation == "COUNTER_OFFER"
            else None
        )
        output.append(
            {
                "layer": name,
                "limit": limit,
                "attachment": attachment,
                "exposure": {
                    "elVendorA": round(expected_a),
                    "elVendorB": round(expected_b),
                    "elBlendedAdjusted": round(exposure_loss),
                    "dataQualityLoadPct": data_quality_load,
                },
                "experience": {
                    "years": len(years),
                    "eventsHittingLayer": hits,
                    "recoveries": recoveries,
                    "burningCost": round(burning_cost),
                },
                "credibilityZ": round(z, 4),
                "expectedLoss": round(expected_loss),
                "lossOnLine": round(expected_loss / limit, 4),
                "capital": {
                    "returnPeriod": return_period,
                    "groundUpLoss": round(ground_up),
                    "layerLoss": round(layer_loss(ground_up, attachment, limit)),
                    "allocatedCapital": round(capital),
                },
                "riskLoad": round(risk_load),
                "calculation": {
                    "currency": terms["currency"],
                    "blendWeightVendorA": weight_a,
                    "exposureShock": basis["exposure"].get("shock", 1.0),
                    "exposureBase": round(
                        (weight_a * expected_a + (1 - weight_a) * expected_b)
                        * basis["exposure"].get("shock", 1.0)
                    ),
                    "dataQualityUplift": round(
                        (weight_a * expected_a + (1 - weight_a) * expected_b)
                        * data_quality_load * basis["exposure"].get("shock", 1.0)
                    ),
                    "diversificationFactor": loadings["diversificationFactor"],
                    "costOfCapital": loadings["costOfCapital"],
                    "brokerage": loadings["brokerage"],
                    "internalExpense": loadings["internalExpense"],
                    "netRequiredPremium": round(net_required),
                    "expenseGrossedPremium": round(net_required / gross_divisor),
                    "reinstatementPremiumPct": loadings["reinstatementPremiumPct"],
                    "reinstatementCreditFactor": reinstatement,
                    "indicatedPremium": round(indicated_premium),
                    "minimumRateOnLine": loadings.get("minimumRateOnLine", 0),
                    "minimumPremium": round(minimum_premium),
                    "minimumApplied": minimum_premium > indicated_premium,
                },
                "technicalPremium": round(premium),
                "technicalRateOnLine": round(technical_rol, 4),
                "proposedRateOnLine": proposed_rol,
                "proposedPremium": round(proposed_rol * limit),
                "adequacyRatio": round(adequacy, 4),
                "recommendation": recommendation,
                "counterOfferRateOnLine": (
                    round(counter, 4) if counter else None
                ),
            }
        )
    technical_total = sum(row["technicalPremium"] for row in output)
    proposed_total = sum(row["proposedPremium"] for row in output)
    return {
        "layers": output,
        "adjustmentFactors": adjustment_factors,
        "ldfs": [round(value, 4) for value in factors],
        "cdfs": [round(value, 4) for value in cumulative],
        "events": [
            dict(event, ultimate=round(event["ultimate"])) for event in events
        ],
        "programme": {
            "technicalPremium": technical_total,
            "proposedPremium": proposed_total,
            "adequacyRatio": round(proposed_total / technical_total, 4),
        },
    }


def calculate_rate_change(
    terms: Mapping[str, Any],
    prior_terms: Mapping[str, Any],
    cat_model: Mapping[str, Any],
    prior_cat_model: Mapping[str, Any],
) -> list[dict[str, Any]]:
    prior_layers = {layer["name"]: layer for layer in prior_terms["layers"]}
    prior_costs = {
        layer["layer"]: layer for layer in prior_cat_model["layerLossCost"]
    }
    output = []
    for layer, cost in zip(
        terms["layers"], cat_model["layerLossCost"], strict=True
    ):
        prior_layer = prior_layers[layer["name"]]
        prior_cost = prior_costs[layer["name"]]
        rol_change = (
            layer["proposedRateOnLine"] / prior_layer["rateOnLine"] - 1
        )
        current_lol = cost["expectedLossBlended"] / layer["limit"]
        prior_lol = (
            prior_cost["expectedLossBlended"] / prior_layer["limit"]
        )
        lol_change = current_lol / prior_lol - 1
        risk_adjusted = (1 + rol_change) / (1 + lol_change) - 1
        output.append(
            {
                "layer": layer["name"],
                "priorRateOnLine": prior_layer["rateOnLine"],
                "proposedRateOnLine": layer["proposedRateOnLine"],
                "rolChangePct": round(rol_change, 4),
                "priorLossOnLine": round(prior_lol, 4),
                "currentLossOnLine": round(current_lol, 4),
                "lossOnLineChangePct": round(lol_change, 4),
                "riskAdjustedRateChangePct": round(risk_adjusted, 4),
                "structureChanged": (
                    prior_layer["limit"] != layer["limit"]
                    or prior_layer["attachment"] != layer["attachment"]
                ),
            }
        )
    return output
