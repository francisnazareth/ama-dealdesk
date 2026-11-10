"""Lossless intake-to-engine adaptation; never substitute reference financial data."""

from __future__ import annotations

from copy import deepcopy
from hashlib import sha256
from typing import Any

from .repository import (
    CosmosTreatyDataRepository,
    DocumentValidationError,
)


def materialize_handoff(
    repository: CosmosTreatyDataRepository,
    handoff: dict[str, Any],
    artifacts: dict[str, dict[str, Any]],
) -> str:
    treaty = next(
        (row for row in repository.lineage["treaties"]
         if row["treatyId"] == handoff["treatyId"]),
        None,
    )
    if treaty is None or not treaty.get("priorTreatyId"):
        raise DocumentValidationError(
            f"No prior bound lineage for treaty {handoff['treatyId']}"
        )
    prior_id = treaty["priorTreatyId"]
    prior_treaty = next(
        (row for row in repository.lineage["treaties"]
         if row["treatyId"] == prior_id), None,
    )
    if prior_treaty is None or prior_treaty["status"] != "bound":
        raise DocumentValidationError(f"Prior treaty {prior_id} is not bound")
    for kind in (
        "BoundTreatyTerms", "CanonicalExposureDataset", "LossHistory", "CatModelResults"
    ):
        matches = [
            row for row in repository.find_by_partition_and_doc_type(
                repository.lineage["partitionKey"], kind
            ) if row.get("treatyId") == prior_id
        ]
        if len(matches) != 1:
            raise DocumentValidationError(
                f"Expected one prior bound {kind} for {prior_id}, found {len(matches)}"
            )

    identity = {
        "partitionKey": repository.treaty_lineage_id,
        "treatyLineageId": repository.treaty_lineage_id,
        "treatyId": handoff["treatyId"],
        "underwritingYear": treaty["underwritingYear"],
        "schemaVersion": "1.0.0",
    }
    if (
        artifacts["treatyTerms"]["period"]["start"] != treaty["inception"]
        or artifacts["treatyTerms"]["period"]["end"] != treaty["expiry"]
    ):
        raise DocumentValidationError("Normalized treaty period does not match selected lineage")
    try:
        mapped = _map_artifacts(identity, handoff, artifacts, repository.lineage, treaty)
    except (KeyError, ValueError, TypeError) as error:
        raise DocumentValidationError(
            f"Unsupported normalized financial input shape: {error}"
        ) from error
    evidence = _select_evidence(repository, handoff, artifacts, treaty)
    if evidence is not None:
        mapped["supportingEvidence"] = evidence
        _apply_evidence(mapped, evidence)
    failures: list[str] = []
    for name, document in mapped.items():
        try:
            repository.validate_document(document)
        except DocumentValidationError as error:
            failures.append(f"{name}: {error}")
    if failures:
        raise DocumentValidationError(
            "Normalized intake artifacts cannot losslessly supply required engine "
            "financial fields; reference current-year values were not substituted. "
            + " | ".join(failures)
        )
    request = {
        **identity,
        "id": handoff["requestId"],
        "docType": "ExposureReconstructionRequest",
        "requestId": handoff["requestId"],
        "submissionId": handoff["submissionId"],
        "intakeResultId": handoff["intakeResultId"],
        "intakeResultVersion": handoff["intakeResultVersion"],
        "correlationId": handoff["correlationId"],
        "createdAt": handoff["requestedAt"],
        "treatyTermsRef": mapped["treatyTerms"]["id"],
        "exposureRef": mapped["exposure"]["id"],
        "lossHistoryRef": mapped["lossHistory"]["id"],
        "catModelResultsRef": mapped["catModelResults"]["id"],
        "priorYear": {
            "treatyId": prior_id,
            "exposureDatasetId": handoff["priorYear"]["exposureDatasetId"],
            "lookup": "resolve via TreatyLineage.priorTreatyId",
        },
        "exposureSummary": {
            "tivTotal": artifacts["exposure"]["totals"]["tivTotal"],
            "tivTotalBrokerStatedPrior": artifacts["exposure"]["totals"]["priorTivTotal"],
            "granularity": artifacts["exposure"]["granularity"],
        },
        "issuesCarriedForward": [
            row["id"] for row in handoff.get("issuesCarriedForward", [])
        ],
        "escalationThresholds": deepcopy(handoff["escalationThresholds"]),
        "confidence": deepcopy(handoff["confidence"]),
        "provenance": deepcopy(handoff["provenance"]),
    }
    repository.validate_document(request)
    for document in mapped.values():
        repository.save(document)
    repository.save(request)
    return request["id"]


def _map_artifacts(
    identity: dict[str, Any],
    handoff: dict[str, Any],
    artifacts: dict[str, dict[str, Any]],
    lineage: dict[str, Any],
    treaty: dict[str, Any],
) -> dict[str, dict[str, Any]]:
    def base(name: str, kind: str) -> dict[str, Any]:
        reference = handoff["inputs"][name]
        return {
            **identity, "docType": kind,
            "schemaVersion": "1.5.0" if artifacts[name]["schemaVersion"] == "1.6.0" else identity["schemaVersion"],
            "id": f"live-{handoff['requestId']}-{name}-{reference['sha256']}",
        }

    exposure = artifacts["exposure"]
    exposure_doc = {
        **base("exposure", "CanonicalExposureDataset"),
        **{key: deepcopy(exposure[key]) for key in (
            "datasetId", "granularity", "currency", "unitMultiplier", "asAtDate",
            "inforceBasis", "sourceFiles", "dataQuality",
        )},
        "source": "verified_submission_intake",
        "records": [
            {
                **{key: deepcopy(value) for key, value in row.items()
                   if key not in {"region", "sourceRef"}},
                "region": row["region"]["name"],
                "regionCode": row["region"]["code"],
            } for row in exposure["records"]
        ],
        "totals": {
            **{key: deepcopy(value) for key, value in exposure["totals"].items()
               if key not in {"priorTivTotal", "byRegion"}},
            "priorTivTotalBrokerStated": exposure["totals"]["priorTivTotal"],
            "byRegion": [
                {"regionCode": row["region"]["code"], "tivTotal": row["tivTotal"]}
                for row in exposure["totals"]["byRegion"]
            ],
        },
        "gnpi": {
            "period": int(exposure["gnpi"]["period"]),
            "total": exposure["gnpi"]["total"],
            "byLineOfBusiness": [
                {"lineOfBusiness": row["lineOfBusiness"], "gnpi": row["total"]}
                for row in exposure["gnpi"]["byLineOfBusiness"]
            ],
        },
    }
    if exposure["schemaVersion"] == "1.6.0":
        exposure_doc["sourceFiles"] = [
            {key: value for key, value in row.items() if key != "fileId"}
            for row in exposure_doc["sourceFiles"]
        ]
        exposure_doc["dataQuality"]["issues"] = [
            {"id": row["id"], "severity": row["severity"], "category": row["category"],
             "message": row["message"], "documentRefs": row.get("evidenceRefs", [])}
            for row in exposure_doc["dataQuality"]["issues"]
        ]
        if "keyAccounts" in exposure:
            exposure_doc["keyAccounts"] = deepcopy(exposure["keyAccounts"])
    terms = artifacts["treatyTerms"]
    terms_doc = {
        **base("treatyTerms", "TreatyTerms"),
        "umr": treaty["umr"],
        "cedent": deepcopy(lineage["cedent"]),
        "status": treaty["status"],
        "period": {
            "inception": terms["period"]["start"], "expiry": terms["period"]["end"],
            "basis": terms["period"]["basis"],
        },
        "currency": terms["currency"],
        "layers": [
            {
                **{key: row[key] for key in ("name", "limit", "attachment", "reinstatements")},
                "exhaustion": row["limit"] + row["attachment"],
                "proposedRateOnLine": row["rateOnLine"],
                "expiringRateOnLineBrokerStated": row["expiringRateOnLine"],
            } for row in terms["layers"]
        ],
        "programmeLimit": sum(row["limit"] for row in terms["layers"]),
        "programmeAttachment": min(row["attachment"] for row in terms["layers"]),
        "programmeTop": max(row["attachment"] + row["limit"] for row in terms["layers"]),
        "gnpiEstimate": terms["gnpiEstimate"],
        "depositPremiumTotal100Pct": terms["depositPremium"],
        "hoursClauses": deepcopy(terms["hoursClauses"]),
        "sourceRef": {
            "fileName": terms["sourceRefs"][0]["fileName"],
            "section": terms["sourceRefs"][0].get("locator", "normalized treaty terms"),
        },
    }
    if terms["schemaVersion"] == "1.6.0":
        if terms["umr"] != treaty["umr"]:
            raise ValueError("Uploaded UMR does not match selected programme lineage")
        terms_doc["broker"] = deepcopy(terms["broker"])
        terms_doc["schemaVersion"] = "1.8.0"
        terms_doc["clauseRefs"] = deepcopy(terms["clauseRefs"])
        terms_doc["hoursClauses"] = {
            peril: row["hours"] for row in terms["hoursClauses"] for peril in row["perils"]
        }
        for target, source in zip(terms_doc["layers"], terms["layers"], strict=True):
            target["depositPremium100Pct"] = source["depositPremium100Pct"]
        for name in ("interest", "territory"):
            if name in terms:
                terms_doc[name] = deepcopy(terms[name])
        terms_doc["perils"] = terms["perilsWording"]
    loss = artifacts["lossHistory"]
    loss_doc = {
        **base("lossHistory", "LossHistory"),
        "valuationDate": loss["valuationDate"],
        "currency": loss["currency"],
        "events": [
            {
                **{key: row[key] for key in ("accidentYear", "dateOfLoss", "peril")},
                "event": row["name"], "grossIncurredNominal": row["grossIncurred"],
            } for row in loss["events"]
        ],
        "developmentAgesMonths": loss["triangles"]["incurred"]["developmentAges"],
    }
    for source, target in (("incurred", "incurredTriangle"), ("paid", "paidTriangle")):
        triangle = loss["triangles"][source]
        loss_doc[target] = [
            {"accidentYear": year, "cumulative": values}
            for year, values in zip(triangle["accidentYears"], triangle["values"], strict=True)
        ]
    if loss["schemaVersion"] == "1.6.0":
        accounts = exposure_doc.get("keyAccounts", [])
        if len(accounts) != 1:
            raise DocumentValidationError("Uploaded loss shares require exactly one exposure key account")
        account_id = accounts[0]["accountId"]
        for name in ("indexBasisYear", "lossBasis", "eventThreshold", "yearsWithNoEventAboveThreshold"):
            loss_doc[name] = deepcopy(loss[name])
        loss_doc["missingAccidentYears"] = deepcopy(loss["missingYears"])
        for target, source in zip(loss_doc["events"], loss["events"], strict=True):
            for name in ("grossIncurredNominal", "grossIncurredIndexed"):
                target[name] = source[name]
            target["keyAccountShareIndexed"] = {account_id: source["keyAccountShareIndexed"]}
        for name in ("incurredTriangle", "paidTriangle"):
            for row in loss_doc[name]:
                row["cumulative"] = _canonical_cumulative(row["cumulative"])
                if row["cumulative"] is None:
                    row["status"] = "missing"
    cat = artifacts["catModelResults"]
    cat_doc = {
        **base("catModelResults", "CatModelResults"),
        "usedForPricing": False,
        "currency": cat["currency"],
        "runs": [
            {key: deepcopy(value) for key, value in row.items()
             if key not in {"sourceRefs", "confidence"}}
            for row in cat["runs"]
        ],
    }
    for name in ("oep", "aep", "aalByPeril", "layerLossCost"):
        cat_doc[name] = [
            {
                **{key: value for key, value in row.items() if key not in {"modelA", "modelB"}},
                "vendorA": row["modelA"], "vendorB": row["modelB"],
                **({"exceedanceProbability": 1 / row["returnPeriod"]}
                   if name in {"oep", "aep"} else {}),
            }
            for row in cat[name]
        ]
    if cat["aalByPeril"]:
        cat_doc["aalTotal"] = {
            vendor: sum(row[vendor] for row in cat_doc["aalByPeril"])
            for vendor in ("vendorA", "vendorB", "blended")
        }
    if cat["schemaVersion"] == "1.6.0":
        for name in ("lossPerspective", "blendWeightVendorA"):
            cat_doc[name] = cat[name]
        cat_doc["layerLossCost"] = [
            {
                "layer": row["layer"], "limit": row["limit"], "attachment": row["attachment"],
                "expectedLossVendorA": row["modelA"], "expectedLossVendorB": row["modelB"],
                "expectedLossBlended": row["blended"], "lossOnLineBlended": row["lossOnLine"],
                **{name: row[name] for name in (
                    "probAttachVendorA", "probAttachVendorB", "probExhaustVendorA", "probExhaustVendorB",
                )},
            } for row in cat["layerLossCost"]
        ]
    return {
        "exposure": exposure_doc, "treatyTerms": terms_doc,
        "lossHistory": loss_doc, "catModelResults": cat_doc,
    }


def supporting_evidence_record(artifact, *, treaty_id, treaty_lineage_id, scenario_id, underwriting_year):
    """Canonical identity shared with the explicit demo evidence import."""
    digest = sha256("|".join([
        treaty_id, artifact["schemaVersion"], artifact["asOfDate"],
        *sorted(row["sha256"] for row in artifact["sourceFiles"]),
    ]).encode("utf-8")).hexdigest()
    return {
        **{key: deepcopy(value) for key, value in artifact.items()
           if key not in {"schemaName", "submissionId"}},
        "id": f"supporting-evidence-{digest}", "docType": "SupportingEvidence",
        "partitionKey": treaty_lineage_id, "treatyLineageId": treaty_lineage_id,
        "treatyId": treaty_id, "scenarioId": scenario_id, "underwritingYear": underwriting_year,
    }


def _select_evidence(repository, handoff, artifacts, treaty):
    def matches_programme(row):
        return (
            row.get("umr") == treaty["umr"] and row.get("treatyId") == treaty["treatyId"]
            and row.get("underwritingYear") == treaty["underwritingYear"]
            and row.get("treatyLineageId") == repository.treaty_lineage_id
            and row.get("partitionKey") == repository.treaty_lineage_id
            and row.get("scenarioId") == repository.scenario_id
        )

    if "supportingEvidence" in handoff["inputs"]:
        if "supportingEvidence" not in artifacts:
            raise DocumentValidationError("Referenced supporting evidence was not verified")
        row = supporting_evidence_record(
            artifacts["supportingEvidence"], treaty_id=treaty["treatyId"],
            treaty_lineage_id=repository.treaty_lineage_id,
            scenario_id=repository.scenario_id, underwriting_year=treaty["underwritingYear"],
        )
        candidates = [row]
    else:
        candidates = repository.find_by_partition_and_doc_type(
            repository.treaty_lineage_id, "SupportingEvidence",
        )
        selections = [
            row for row in repository.find_by_partition_and_doc_type(
                repository.treaty_lineage_id, "SupportingEvidenceSelection",
            ) if matches_programme(row)
        ]
        if selections:
            for selection in selections:
                repository.validate_document(selection)
            ids = {row["id"] for row in selections}
            superseded = {
                row["supersedesSelectionId"] for row in selections
                if row["supersedesSelectionId"] is not None
            }
            if not superseded <= ids:
                raise DocumentValidationError("Supporting evidence selection has a missing predecessor")
            active = [row for row in selections if row["id"] not in superseded]
            if len(active) != 1:
                raise DocumentValidationError("Conflicting active supporting evidence selections")
            by_id = {row["id"]: row for row in selections}
            visited = set()
            current = active[0]["id"]
            while current is not None and current not in visited:
                visited.add(current)
                current = by_id[current]["supersedesSelectionId"]
            if current is not None or visited != ids:
                raise DocumentValidationError("Disconnected or cyclic supporting evidence selections")
            candidates = [row for row in candidates if row["id"] == active[0]["evidenceId"]]
            if not candidates or not all(matches_programme(row) for row in candidates):
                raise DocumentValidationError("Selected supporting evidence is missing or belongs to another programme")
    applicable = {}
    for row in candidates:
        if not matches_programme(row):
            if "supportingEvidence" in handoff["inputs"]:
                raise DocumentValidationError("Supporting evidence does not match confirmed UMR/programme")
            continue
        repository.validate_document(row)
        if row["id"] in applicable and applicable[row["id"]] != row:
            raise DocumentValidationError("Conflicting content for identical supporting evidence id")
        applicable[row["id"]] = row
    if len(applicable) > 1:
        raise DocumentValidationError("Conflicting applicable supporting evidence versions; explicit selection required")
    return next(iter(applicable.values()), None)


def _apply_evidence(mapped, evidence):
    issues = mapped["exposure"]["dataQuality"]["issues"]
    for index, row in enumerate(evidence["issues"]):
        issues.append({
            "id": f"{evidence['id']}-{index}", "severity": row["severity"],
            "category": row["code"], "message": row["message"], "documentRefs": [evidence["id"]],
        })
    confirmation = evidence["lossConfirmation"]
    if not confirmation:
        return
    loss = mapped["lossHistory"]
    # Confirmations augment only the submitted missing years, not replace uploaded events.
    missing = set(loss.get("missingAccidentYears", []))
    account_ids = {row["accountId"] for row in mapped["exposure"].get("keyAccounts", [])}
    for row in confirmation["events"]:
        if row["accident_year"] not in missing:
            continue
        indexed = round(row["gross_incurred_2027_indexed_eur_m"] * 1_000_000)
        if indexed <= loss["eventThreshold"]:
            continue
        account_id = row.get("key_account_id", "KA-AGRAVIS")
        if account_id not in account_ids:
            raise DocumentValidationError("Loss confirmation key account does not match uploaded exposure")
        if row["valuation_date"] != loss["valuationDate"]:
            raise DocumentValidationError("Loss confirmation valuation does not match uploaded loss history")
        share_column = ("of_which_key_account_indexed_eur_m" if "key_account_id" in row
                        else "of_which_agravis_indexed_eur_m")
        loss["events"].append({
            "accidentYear": row["accident_year"], "event": row["event"],
            "dateOfLoss": row["date_of_loss"], "peril": row["peril"],
            "grossIncurredNominal": round(row["gross_incurred_nominal_eur_m"] * 1_000_000),
            "grossIncurredIndexed": indexed,
            "keyAccountShareIndexed": {account_id: round(row[share_column] * 1_000_000)},
        })
    for year in sorted(missing):
        rows = [row for row in confirmation["development"] if row["accident_year"] == year]
        confirmed_events = [row for row in confirmation["events"] if row["accident_year"] == year]
        if not rows or not confirmed_events:
            continue
        if any(row["valuation_date"] != loss["valuationDate"] for row in rows + confirmed_events):
            raise DocumentValidationError("Loss confirmation valuation does not match uploaded loss history")
        for name, column in (
            ("incurredTriangle", "incurred_cumulative_2027_indexed_eur_m"),
            ("paidTriangle", "paid_cumulative_2027_indexed_eur_m"),
        ):
            triangle = next(row for row in loss[name] if row["accidentYear"] == year)
            by_age = {row["development_age_months"]: row[column] for row in rows}
            triangle["cumulative"] = _canonical_cumulative([
                round(by_age[age] * 1_000_000) if age in by_age and by_age[age] is not None else None
                for age in loss["developmentAgesMonths"]
            ])
            triangle.pop("status", None)
        loss["missingAccidentYears"].remove(year)


def _canonical_cumulative(values):
    trimmed = list(values)
    while trimmed and trimmed[-1] is None:
        trimmed.pop()
    if any(value is None for value in trimmed):
        raise ValueError("Non-trailing missing triangle development cannot be represented losslessly")
    return trimmed or None
