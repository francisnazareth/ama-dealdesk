"""Deterministic, source-grounded submission facts and a plain-language brief.

Money is in currency base units; percentages ending in ``Pct`` are percentage
points, while rates and shares are fractions. Missing facts remain ``None``.
No clock, external service, or sample/seed data is consulted.
"""

import calendar
import copy
import math
import re
from datetime import date
from decimal import Decimal, InvalidOperation


def _dict(value):
    return value if isinstance(value, dict) else {}


def _list(value):
    return value if isinstance(value, list) else []


def _number(value):
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = Decimal(str(value).strip().replace(",", ""))
        return float(number) if number.is_finite() else None
    except (InvalidOperation, ValueError):
        return None


def _money(value, multiplier):
    number = _number(value)
    return round(number * multiplier) if number is not None and multiplier is not None else None


def _rate(value):
    text = str(value or "").strip()
    return _number(text[:-1]) / 100 if text.endswith("%") and _number(text[:-1]) is not None else _number(value)


def _sum(values):
    values = list(values)
    return sum(values) if values and all(_number(v) is not None for v in values) else None


def _change(current, prior):
    return round((current / prior - 1) * 100, 1) if _number(current) is not None and _number(prior) not in (None, 0) else None


def _difference(current, prior):
    return current - prior if _number(current) is not None and _number(prior) is not None else None


def _first(*values):
    return next((v for v in values if v is not None and v != ""), None)


def _date(value):
    text = str(value or "").strip()
    match = re.search(r"\b(\d{4}-\d{2}-\d{2})\b", text)
    if match:
        try:
            return date.fromisoformat(match[1]).isoformat()
        except ValueError:
            return None
    match = re.search(r"\b(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\b", text)
    if match:
        months = {name.casefold(): i for i, name in enumerate(calendar.month_name) if name}
        months.update({name.casefold(): i for i, name in enumerate(calendar.month_abbr) if name})
        try:
            return date(int(match[3]), months[match[2].casefold()], int(match[1])).isoformat()
        except (KeyError, ValueError):
            return None
    return None


class _Evidence:
    def __init__(self, extractions):
        self.blocks = []
        self.fields = {}
        self.source_refs = []
        for extraction in extractions:
            file_name = extraction.get("file_name")
            context = ""
            blocks = _list(extraction.get("blocks"))
            if not blocks and extraction.get("content"):
                blocks = [{"text": extraction["content"], "locator": "content"}]
            for block in blocks:
                ref = {"fileName": file_name, "locator": block.get("locator")}
                text = str(block.get("text") or "")
                rows = _list(block.get("rows"))
                indices = _list(block.get("row_indices"))
                combined = "\n".join([context, text, *("\t".join(map(str, r)) for r in rows[:3])])
                multiplier = 1_000_000 if re.search(r"(?:EUR\s*m\b|millions)", combined, re.I) else (
                    1 if re.search(r"\b(?:EUR|USD|GBP)\b", combined, re.I) else None
                )
                entry = {"text": text, "rows": rows, "indices": indices, "sourceRef": ref, "multiplier": multiplier}
                self.blocks.append(entry)
                self.source_refs.append(ref)
                for i, row in enumerate(rows):
                    if len(row) == 2 and row[0] and row[1]:
                        self.fields.setdefault(str(row[0]).casefold(), (
                            str(row[1]), self.row_ref(entry, i),
                        ))
                if text:
                    context = text

    def field(self, name):
        return self.fields.get(name.casefold(), (None, None))[0]

    def refs(self, name):
        ref = self.fields.get(name.casefold(), (None, None))[1]
        return [ref] if ref else []

    def row_ref(self, block, index):
        ref = dict(block["sourceRef"])
        indices = block["indices"]
        row = indices[index] if index < len(indices) else index + 1
        ref["locator"] = f"{ref['locator'] or 'table'}, row {row}"
        return ref

    def tables(self, *headers):
        for block in self.blocks:
            for index, row in enumerate(block["rows"]):
                labels = [str(v).strip().casefold() for v in row]
                if all(h.casefold() in labels for h in headers):
                    for offset, values in enumerate(block["rows"][index + 1:], index + 1):
                        yield (
                            dict(zip(labels, values)),
                            self.row_ref(block, offset),
                            block["multiplier"],
                        )
                    break


def _layers(terms, prior, evidence):
    documented = {}
    for row, ref, multiplier in evidence.tables("Layer", "Limit", "Excess of", "Expiring ROL"):
        name = row.get("layer")
        if re.fullmatch(r"Layer\s+\d+", str(name), re.I):
            documented[name] = (row, ref, multiplier)

    amended = {}
    for block in evidence.blocks:
        match = re.search(
            r"(Layer\s+\d+)\s+limit\s+(?:increased|reduced|decreased)\s+from\s+"
            r"(?:EUR|USD|GBP)\s+([\d,.]+)\s*m.*?"
            r"(?:expiring,\s*([\d,.]+)\s*xs\s*([\d,.]+))",
            block["text"], re.I,
        )
        if match:
            amended[match[1]] = {
                "limit": _money(match[2], 1_000_000),
                "attachment": _money(match[4], 1_000_000),
                "sourceRefs": [block["sourceRef"]],
            }
    prior_layers = {r.get("name"): r for r in _list(prior.get("layers")) if isinstance(r, dict)}
    originals = _list(terms.get("layers")) or [{"name": n} for n in documented]
    result = []
    for original in originals:
        original = _dict(original)
        name = original.get("name")
        row, ref, multiplier = documented.get(name, ({}, None, None))
        limit = _first(_money(row.get("limit"), multiplier), original.get("limit"))
        attachment = _first(_money(row.get("excess of"), multiplier), original.get("attachment"))
        rol = _first(_rate(row.get("proposed rol")), original.get("rateOnLine"))
        expiring_rol = _first(prior_layers.get(name, {}).get("rateOnLine"),
                              _rate(row.get("expiring rol")), original.get("expiringRateOnLine"))
        expiring = prior_layers.get(name) or amended.get(name) or {}
        # A slip documenting the changed layer and expiring ROLs supplies the
        # comparison basis for its other, unchanged layers; ROL alone does not.
        if not expiring and amended and name in documented:
            expiring = {"limit": limit, "attachment": attachment}
        expiring_limit = _first(expiring.get("limit"), original.get("expiringLimit"))
        expiring_attachment = _first(expiring.get("attachment"), original.get("expiringAttachment"))
        premium = _first(_money(row.get("deposit premium"), multiplier),
                         original.get("depositPremium100Pct"), original.get("depositPremium"))
        expiring_premium = _first(expiring.get("depositPremium100Pct"), expiring.get("depositPremium"),
                                  original.get("expiringPremium"))
        if expiring_premium is None and _number(expiring_limit) is not None and _number(expiring_rol) is not None:
            expiring_premium = round(expiring_limit * expiring_rol)
        result.append({
            "name": name, "limit": limit, "attachment": attachment,
            "exhaustion": _sum([limit, attachment]), "rateOnLine": rol,
            "depositPremium": premium, "expiringLimit": expiring_limit,
            "expiringAttachment": expiring_attachment, "expiringRateOnLine": expiring_rol,
            "expiringPremium": expiring_premium,
            "limitChange": _difference(limit, expiring_limit),
            "rateOnLineChangePct": _change(rol, expiring_rol),
            "reinstatements": _first(evidence.field("Reinstatements"), original.get("reinstatements")),
            "sourceRefs": ([ref] if ref else copy.deepcopy(_list(original.get("sourceRefs"))))
                          + copy.deepcopy(_list(expiring.get("sourceRefs"))),
        })
    return result


def _exposure(normalized, evidence):
    totals = _dict(normalized.get("totals"))
    states = []
    for row, ref, multiplier in evidence.tables("Federal state", "CRESTA zones (2-digit postcode)"):
        if not row.get("federal state") or row["federal state"].casefold() == "total":
            continue
        current_key = next((k for k in row if re.match(r"tiv \d{4} \(estimated\)", k)), None)
        prior_key = next((k for k in row if re.match(r"tiv \d{4} \(expiring\)", k)), None)
        current = _money(row.get(current_key), multiplier)
        previous = _money(row.get(prior_key), multiplier)
        states.append({
            "name": row["federal state"], "tiv": current, "priorTiv": previous,
            "tivChangePct": _change(current, previous),
            "share": current / totals["tivTotal"] if current is not None and _number(totals.get("tivTotal")) not in (None, 0) else None,
            "sourceRefs": [ref],
        })
    if not states:
        for row in _list(totals.get("byRegion")):
            region = _dict(row.get("region"))
            states.append({"name": region.get("name"), "code": region.get("code"),
                           "tiv": row.get("tivTotal"), "priorTiv": row.get("priorPeriodTivTotal"),
                           "tivChangePct": _change(row.get("tivTotal"), row.get("priorPeriodTivTotal")),
                           "sourceRefs": copy.deepcopy(_list(row.get("sourceRefs")))})
    states.sort(key=lambda r: -(_number(r.get("tiv")) or 0))
    accounts = copy.deepcopy(_list(normalized.get("keyAccounts")))
    account = max(accounts, key=lambda r: _number(r.get("tivTotal")) or -math.inf) if accounts else None
    site = None
    if account:
        account["tivChangePct"] = _change(account.get("tivTotal"), account.get("priorPeriodTivTotal"))
        account["share"] = account["tivTotal"] / totals["tivTotal"] if _number(account.get("tivTotal")) is not None and _number(totals.get("tivTotal")) not in (None, 0) else None
        sites = account.get("topSites", [])
        for candidate in sites:
            candidate["tivTotal"] = _sum([candidate.get("pdTiv"), candidate.get("biTiv")])
            for row, ref, multiplier in evidence.tables("Site ID", "Property damage TIV"):
                if row.get("site id") == candidate.get("siteId"):
                    candidate["location"] = row.get("location")
                    candidate["sourceRefs"] = [ref]
                    break
        site = max(sites, key=lambda r: _number(r.get("tivTotal")) or -math.inf) if sites else None
    records = _list(normalized.get("records"))
    return {
        "tiv": totals.get("tivTotal"), "priorTiv": totals.get("priorTivTotal"),
        "tivChangePct": _change(totals.get("tivTotal"), totals.get("priorTivTotal")),
        "policyCount": _sum(r.get("policyCount") for r in records),
        "locationCount": _sum(r.get("locationCount") for r in records),
        "byState": states, "byLineOfBusiness": copy.deepcopy(_list(totals.get("byLineOfBusiness"))),
        "largestAccount": account, "largestSite": site,
    }


def _triangles(loss, evidence):
    result = {}
    for basis, triangle in _dict(loss.get("triangles")).items():
        rows = []
        ages = _list(triangle.get("developmentAges"))
        years = _list(triangle.get("accidentYears"))
        matrix = _list(triangle.get("values"))
        extracted = {}
        for block in evidence.blocks:
            if str(block["text"]).casefold() != f"{basis} triangle":
                continue
            for i, row in enumerate(block["rows"]):
                if row and re.fullmatch(r"\d{4}", str(row[0])) and len(row) > 1:
                    extracted.setdefault(int(row[0]), (row, evidence.row_ref(block, i), block["multiplier"]))
        for index, year in enumerate(years):
            values = matrix[index] if index < len(matrix) else []
            development = [{"months": age, "value": values[i] if i < len(values) else None}
                           for i, age in enumerate(ages)]
            known = [r for r in development if _number(r["value"]) is not None]
            last = known[-1] if known else {}
            expected_age = None
            valuation = _date(loss.get("valuationDate"))
            if valuation and _number(year) is not None:
                expected_age = (int(valuation[:4]) - int(year) + 1) * 12
            missing = [r["months"] for r in development
                       if r["value"] is None and (expected_age is None or r["months"] <= expected_age)]
            future = [r["months"] for r in development
                      if r["value"] is None and expected_age is not None and r["months"] > expected_age]
            item = {
                "accidentYear": year, "latest": last.get("value"),
                "latestDevelopmentMonths": last.get("months"),
                "development": development, "missingDevelopmentMonths": missing,
                "futureDevelopmentMonths": future, "cdfToUltimate": None,
                "projectedUltimate": None, "ibnr": None,
                "sourceRefs": [copy.deepcopy(triangle["sourceRef"])] if triangle.get("sourceRef") else [],
            }
            if year in extracted:
                raw, ref, multiplier = extracted[year]
                # Locate calculation columns by their header, not a sample offset.
                block = next(b for b in evidence.blocks if b["sourceRef"]["fileName"] == ref["fileName"]
                             and str(b["text"]).casefold() == f"{basis} triangle")
                header = next((r for r in block["rows"] if r and str(r[0]).casefold() == "accident year"), [])
                for key, label in (("cdfToUltimate", "CDF to ultimate"), ("projectedUltimate", "Projected ultimate"), ("ibnr", "IBNR")):
                    if label in header:
                        offset = header.index(label)
                        value = raw[offset] if offset < len(raw) else None
                        item[key] = _number(value) if key == "cdfToUltimate" else _money(value, multiplier)
                item["sourceRefs"] = [ref]
            rows.append(item)
        result[basis] = {"developmentAges": copy.deepcopy(ages), "rows": rows}
    return result


def _display(value, currency):
    return f"{currency or 'currency unknown'} {value / 1_000_000:,.2f}m" if _number(value) is not None else "not supplied"


def _summary(brief):
    money = lambda value: _display(value, brief["currency"])
    millions = lambda value: f"{value / 1_000_000:,.2f}" if _number(value) is not None else "not supplied"
    pct = lambda value: f"{value:+.1f}%" if _number(value) is not None else "not supplied"
    rate = lambda value: f"{value * 100:g}%" if _number(value) is not None else "not supplied"
    party = lambda value: value.get("name", "not supplied") if isinstance(value, dict) else value or "not supplied"
    dates, totals, exposure, cat, loss, terms = (brief[k] for k in ("dates", "totals", "exposure", "catModel", "lossHistory", "terms"))
    lines = [
        f"SUBMISSION BRIEF — {brief['submissionId']}",
        f"Programme: {brief['programme']['name'] or brief['programme']['type'] or 'not supplied'}. UMR: {brief['umr'] or 'not supplied'}.",
        f"Cedent: {party(brief['parties']['cedent'])}. Broker: {party(brief['parties']['broker'])}. Proposed lead: {party(brief['parties']['proposedLead'])}.",
        f"Submission: {dates['submission'] or 'not supplied'}; quote deadline: {dates['quoteDeadline'] or 'not supplied'}; firm order: {dates['firmOrderDeadline'] or 'not supplied'}.",
        f"Period: {dates['inception'] or 'not supplied'} to {dates['expiry'] or 'not supplied'}; basis: {brief['programme']['periodBasis'] or 'not supplied'}. Exposure snapshot: {dates['exposureAsAt'] or 'not supplied'}.",
        f"Interest: {brief['programme']['interest'] or 'not supplied'}.",
        f"Territory: {brief['programme']['territory'] or 'not supplied'}. Perils: {brief['programme']['perils'] or 'not supplied'}.",
        f"\nLAYERS AND PREMIUM ({brief['currency'] or 'currency unknown'} millions)",
    ]
    for layer in brief["layers"]:
        same_structure = (
            layer["limit"] is not None and layer["attachment"] is not None
            and layer["limit"] == layer["expiringLimit"]
            and layer["attachment"] == layer["expiringAttachment"]
        )
        expiring = "unchanged structure" if same_structure else f"{millions(layer['expiringLimit'])} xs {millions(layer['expiringAttachment'])}"
        lines.append(f"{layer['name'] or 'Unnamed layer'}: {millions(layer['limit'])} xs {millions(layer['attachment'])}; "
                     f"deposit {millions(layer['depositPremium'])}; ROL {rate(layer['rateOnLine'])}. "
                     f"Expiring: {expiring}, premium {millions(layer['expiringPremium'])}, ROL {rate(layer['expiringRateOnLine'])} ({pct(layer['rateOnLineChangePct'])} change).")
    lines.extend([
        f"Total limit {money(totals['limit'])}, expiring {money(totals['expiringLimit'])}; change {money(totals['limitChange'])}.",
        f"Total deposit premium {money(totals['depositPremium'])}; expiring premium {money(totals['expiringPremium'])}; premium change {pct(totals['premiumChangePct'])}.",
        f"GNPI estimate {money(totals['gnpi'])}, prior actual {money(totals['priorGnpi'])}, change {pct(totals['gnpiChangePct'])}. Brokerage: {terms['brokerage'] * 100:g}%." if terms["brokerage"] is not None else
        f"GNPI estimate {money(totals['gnpi'])}, prior actual {money(totals['priorGnpi'])}; brokerage not supplied.",
        "\nEXPOSURE AND CONCENTRATIONS",
        f"TIV {money(exposure['tiv'])}, prior {money(exposure['priorTiv'])}, change {pct(exposure['tivChangePct'])}; policies {exposure['policyCount'] if exposure['policyCount'] is not None else 'not supplied'}, locations {exposure['locationCount'] if exposure['locationCount'] is not None else 'not supplied'}.",
    ])
    if exposure["byState"]:
        states = "; ".join(f"{state['name'] or 'Unknown state'} {millions(state['tiv'])} ({pct(state['tivChangePct'])})"
                           for state in exposure["byState"])
        lines.append(f"State TIV ({brief['currency'] or 'currency unknown'} millions; year-on-year change): {states}.")
    account = exposure["largestAccount"]
    if account:
        lines.append(f"Largest account: {account.get('name')}; TIV {money(account.get('tivTotal'))}, prior {money(account.get('priorPeriodTivTotal'))}, growth {pct(account.get('tivChangePct'))}; {account.get('locationCount', 'not supplied')} locations; {account.get('ungeocodedLocations', 'not supplied')} sites not geocoded.")
    site = exposure["largestSite"]
    if site:
        lines.append(f"Largest site: {site.get('siteId')}, {site.get('siteType')}, {site.get('location', site.get('regionCode'))}; PD {money(site.get('pdTiv'))} plus BI {money(site.get('biTiv'))}; {site.get('floodZone')}, geocoding {site.get('geocodeQuality')}. {site.get('note') or ''}")
    lines.append("\nCATASTROPHE MODELS")
    for run in cat["runs"]:
        lines.append(f"{run.get('vendor', 'Unknown vendor')} {run.get('version', '')} ({run.get('runDate', 'not supplied')}): "
                     f"TIV {money(run.get('tivModelled'))}, {run.get('locationsModelled', 'not supplied')} locations; "
                     f"BI modelled {run.get('businessInterruptionModelled', 'not supplied')}; "
                     f"{run.get('locationsDropped', 'not supplied')} dropped, TIV {money(run.get('tivDropped'))}.")
    for curve in ("oep", "aep"):
        for point in cat[curve]:
            if point.get("returnPeriod") in (100, 250):
                lines.append(f"Blended {curve.upper()} 1 in {point['returnPeriod']}: {money(point.get('blended'))}.")
    if cat["layerLossCost"]:
        lines.append(f"Blended layer expected losses ({brief['currency'] or 'currency unknown'} millions): "
                     + "; ".join(f"{row.get('layer')} {millions(row.get('blended'))}" for row in cat["layerLossCost"]) + ".")
    lines.extend(["\nLOSS HISTORY AND DEVELOPMENT",
                  f"Valuation {loss['valuationDate'] or 'not supplied'}; index basis {loss['indexBasisYear'] or 'not supplied'}; event threshold {money(loss['eventThreshold'])}."])
    if loss["events"]:
        lines.append(f"Indexed gross events ({brief['currency'] or 'currency unknown'} millions): "
                     + "; ".join(f"{event.get('accidentYear')} {event.get('name')} "
                                 f"{millions(_first(event.get('grossIncurredIndexed'), event.get('grossIncurred')))}"
                                 for event in loss["events"]) + ".")
    for basis, triangle in loss["triangles"].items():
        latest = []
        missing = []
        for row in triangle["rows"]:
            age = row["latestDevelopmentMonths"] if row["latestDevelopmentMonths"] is not None else "unknown"
            latest.append(f"{row['accidentYear']} {millions(row['latest'])} at {age}")
            if row["missingDevelopmentMonths"]:
                missing.append(f"AY {row['accidentYear']}: {', '.join(map(str, row['missingDevelopmentMonths']))}")
        if latest:
            lines.append(f"{basis.title()} latest by AY ({brief['currency'] or 'currency unknown'} millions at development months): "
                         + "; ".join(latest) + ".")
            last = triangle["rows"][-1]
            lines.append(f"Latest AY {last['accidentYear']} {basis} projected ultimate {money(last['projectedUltimate'])}, IBNR {money(last['ibnr'])}.")
        if missing:
            lines.append(f"Missing {basis} development months — " + "; ".join(missing) + ".")
    if loss["missingYears"]:
        lines.append("Missing loss years: " + ", ".join(map(str, loss["missingYears"])) + "; not treated as zero.")
    lines.extend(["\nTERMS", f"Hours clause: {terms['hoursClauses'] or 'not supplied'}.",
                  f"Reinstatements: {terms['reinstatements'] or 'not supplied'}.",
                  f"Premium basis: {terms['premiumBasis'] or 'not supplied'}. Minimum/deposit: {terms['minimumDepositPremium'] or 'not supplied'}.",
                  f"Payment: {terms['payment'] or 'not supplied'}. Adjustment: {terms['adjustment'] or 'not supplied'}.",
                  f"Clauses: {len(terms['clauseRefs'])} referenced conditions/exclusions; details in structured facts."
                  if terms["clauseRefs"] else "Clauses: not supplied.",
                  "\nDATA GAPS / QUALIFICATIONS"])
    covered = {"missing_loss_development", "missing_loss_year", "ungeocoded_sites", "model_locations_dropped"}
    lines.extend(f"- {gap['message']}" for gap in brief["dataGaps"] if gap["code"] not in covered)
    if not brief["dataGaps"]:
        lines.append("No gaps identified in the supplied structured facts; this is not an underwriting acceptance.")
    return "\n".join(lines)


def build_submission_brief(
    normalized: dict[str, dict[str, object]],
    extractions: list[dict[str, object]],
    *,
    submission_id: str,
    metadata: dict[str, object] | None = None,
) -> dict:
    """Build JSON-safe facts; optional priorYearReference must be actual evidence.

    ``metadata["priorYearReference"]`` can contain a normalized treaty-terms
    object (directly or under ``treatyTerms``). It is never loaded from seeds.
    Source references retain document/block input order.
    """
    metadata = metadata or {}
    evidence = _Evidence(extractions)
    treaty = _dict(normalized.get("treatyTerms"))
    exposure_input = _dict(normalized.get("exposure"))
    loss = _dict(normalized.get("lossHistory"))
    cat = _dict(normalized.get("catModelResults"))
    prior = _dict(_first(normalized.get("priorYearTreatyTerms"), metadata.get("priorYearReference")))
    prior = _dict(prior.get("treatyTerms")) or prior
    layers = _layers(treaty, prior, evidence)
    period = _dict(treaty.get("period"))
    inception = _first(_date(evidence.field("Period")), period.get("start"))
    expiry = period.get("end")
    if inception and not expiry and re.search(r"\b12 months\b", evidence.field("Period") or "", re.I):
        start = date.fromisoformat(inception)
        expiry = date(start.year, 12, 31).isoformat() if start.month == start.day == 1 else None
    exposure = _exposure(exposure_input, evidence)
    prior_gnpi = current_gnpi = None
    for row, ref, multiplier in evidence.tables("Line of business"):
        if str(row.get("line of business")).casefold() == "total":
            prior_column = next((key for key in row if re.fullmatch(r"gnpi \d{4} \(actual\)", key)), None)
            current_column = next((key for key in row if re.fullmatch(r"gnpi \d{4} \(estimate\)", key)), None)
            prior_gnpi = _first(_money(row.get(prior_column), multiplier), prior_gnpi)
            current_gnpi = _first(_money(row.get(current_column), multiplier), current_gnpi)
    if prior_gnpi is None:
        match = re.search(r"\(\d{4}\s+actual:\s*(?:EUR\s*)?([\d,.]+)\s+million", evidence.field("Estimated GNPI") or "", re.I)
        prior_gnpi = _money(match[1], 1_000_000) if match else prior.get("gnpiEstimate")
    match = re.search(r"\b(?:EUR|USD|GBP)\s+([\d,.]+)\s*(?:million|m\b)", evidence.field("Estimated GNPI") or "", re.I)
    gnpi = _first(treaty.get("gnpiEstimate"), _dict(exposure_input.get("gnpi")).get("total"),
                  current_gnpi, _money(match[1], 1_000_000) if match else None)
    exposure_as_at = exposure_input.get("asAtDate")
    for run in _list(cat.get("runs")):
        exposure_as_at = _first(_date(run.get("exposureSnapshot")), exposure_as_at)
    broker = _first(treaty.get("broker"), evidence.field("Broker"))
    programme_name = next((b["text"].removeprefix("Reinsurance Slip: ").strip()
                           for b in evidence.blocks if b["text"].startswith("Reinsurance Slip:")), None)
    totals = {
        "limit": _sum(r["limit"] for r in layers),
        "expiringLimit": _first(prior.get("totalLimit"), _sum(r["expiringLimit"] for r in layers)),
        "depositPremium": _first(treaty.get("depositPremium"), _sum(r["depositPremium"] for r in layers)),
        "expiringPremium": _first(prior.get("depositPremium"), _sum(r["expiringPremium"] for r in layers)),
        "gnpi": gnpi, "priorGnpi": prior_gnpi, "gnpiChangePct": _change(gnpi, prior_gnpi),
    }
    totals.update(limitChange=_difference(totals["limit"], totals["expiringLimit"]),
                  premiumChange=_difference(totals["depositPremium"], totals["expiringPremium"]),
                  premiumChangePct=_change(totals["depositPremium"], totals["expiringPremium"]))
    clauses = [{"name": r.get("clause"), "reference": r.get("library reference"), "sourceRefs": [ref]}
               for r, ref, _ in evidence.tables("Clause", "Library reference") if r.get("clause")]
    terms = {
        "hoursClauses": _first(evidence.field("Hours clause"), copy.deepcopy(treaty.get("hoursClauses"))),
        "reinstatements": _first(evidence.field("Reinstatements"), treaty.get("reinstatements")),
        "brokerage": _first(_rate((evidence.field("Brokerage") or "").split(" ", 1)[0]), treaty.get("brokerage")),
        "premiumBasis": evidence.field("Premium basis"), "payment": evidence.field("Payment"),
        "adjustment": evidence.field("Adjustment"), "minimumDepositPremium": evidence.field("Minimum and deposit premium"),
        "ultimateNetLoss": evidence.field("Ultimate net loss"), "clauses": clauses,
        "clauseRefs": copy.deepcopy(_list(treaty.get("clauseRefs"))) or [c["reference"] for c in clauses],
    }
    brief = {
        "schemaVersion": "1.0.0", "submissionId": submission_id,
        "parties": {"broker": copy.deepcopy(broker),
                    "cedent": _first(treaty.get("cedent"), evidence.field("Reinsured")),
                    "proposedLead": evidence.field("Proposed lead reinsurer")},
        "programme": {"name": programme_name, "type": evidence.field("Type"),
                      "interest": _first(treaty.get("interest"), evidence.field("Interest")),
                      "territory": _first(treaty.get("territory"), evidence.field("Territory")),
                      "perils": _first(treaty.get("perilsWording"), evidence.field("Perils"), copy.deepcopy(treaty.get("perils"))),
                      "periodBasis": period.get("basis")},
        "umr": _first(treaty.get("umr"), evidence.field("Unique Market Reference")),
        "currency": _first(treaty.get("currency"), exposure_input.get("currency"), cat.get("currency"), loss.get("currency"),
                           (evidence.field("Currency") or "").split(".", 1)[0].strip() or None),
        "dates": {"submission": _date(evidence.field("Submission date")), "quoteDeadline": _date(evidence.field("Quote deadline")),
                  "firmOrderDeadline": _date(evidence.field("Firm order deadline")),
                  "inception": inception, "expiry": expiry, "exposureAsAt": exposure_as_at,
                  "lossValuation": loss.get("valuationDate")},
        "layers": layers, "totals": totals, "exposure": exposure,
        "catModel": {key: copy.deepcopy(_list(cat.get(key))) for key in ("runs", "oep", "aep", "aalByPeril", "layerLossCost")},
        "lossHistory": {"valuationDate": loss.get("valuationDate"), "indexBasisYear": loss.get("indexBasisYear"),
                        "eventThreshold": loss.get("eventThreshold"), "events": copy.deepcopy(_list(loss.get("events"))),
                        "missingYears": copy.deepcopy(_list(loss.get("missingYears"))),
                        "yearsWithNoEventAboveThreshold": copy.deepcopy(_list(loss.get("yearsWithNoEventAboveThreshold"))),
                        "triangles": _triangles(loss, evidence)},
        "terms": terms, "dataGaps": [], "sourceRefs": evidence.source_refs,
    }
    brief["catModel"].update(blendWeightVendorA=cat.get("blendWeightVendorA"), lossPerspective=cat.get("lossPerspective"))
    gaps = brief["dataGaps"]

    def gap(code, field, message, refs=None):
        gaps.append({"code": code, "field": field, "message": message, "sourceRefs": copy.deepcopy(refs or [])})

    for field, value in (
        ("parties.cedent", brief["parties"]["cedent"]), ("parties.broker", broker),
        ("umr", brief["umr"]), ("currency", brief["currency"]),
        ("dates.inception", inception), ("dates.expiry", expiry),
        ("totals.depositPremium", totals["depositPremium"]), ("totals.expiringPremium", totals["expiringPremium"]),
        ("totals.gnpi", gnpi), ("exposure.tiv", exposure["tiv"]),
    ):
        if value is None:
            gap("missing_fact", field, f"{field} not supplied.")
    if not layers:
        gap("missing_layers", "layers", "Layer structure not supplied.")
    for i, layer in enumerate(layers):
        for key in ("limit", "attachment", "depositPremium", "expiringLimit", "expiringPremium"):
            if layer[key] is None:
                gap("missing_layer_fact", f"layers.{i}.{key}", f"{layer['name'] or 'Unnamed layer'}: {key} not supplied.", layer["sourceRefs"])
    if not brief["catModel"]["oep"]:
        gap("missing_cat_model", "catModel.oep", "Catastrophe OEP results not supplied.")
    if not brief["lossHistory"]["triangles"]:
        gap("missing_triangles", "lossHistory.triangles", "Loss development triangles not supplied.")
    for basis, triangle in brief["lossHistory"]["triangles"].items():
        for row in triangle["rows"]:
            if row["latest"] is None and row["accidentYear"] not in brief["lossHistory"]["missingYears"]:
                brief["lossHistory"]["missingYears"].append(row["accidentYear"])
            if row["missingDevelopmentMonths"]:
                gap("missing_loss_development", f"lossHistory.triangles.{basis}", f"{basis.title()} AY {row['accidentYear']} missing development at {', '.join(map(str, row['missingDevelopmentMonths']))} months.", row["sourceRefs"])
    for year in brief["lossHistory"]["missingYears"]:
        gap("missing_loss_year", "lossHistory.missingYears", f"Accident year {year} loss data missing; not treated as zero.")
    if exposure["largestAccount"] and exposure["largestAccount"].get("ungeocodedLocations"):
        count = exposure["largestAccount"]["ungeocodedLocations"]
        gap("ungeocoded_sites", "exposure.largestAccount", f"{count} sites not geocoded; location-level assessment incomplete.", evidence.refs("Open items"))
    for run in brief["catModel"]["runs"]:
        if run.get("locationsDropped"):
            gap("model_locations_dropped", "catModel.runs", f"{run.get('vendor')}: {run['locationsDropped']} locations dropped; {run.get('droppedNote', '')}", run.get("sourceRefs"))
        if run.get("businessInterruptionModelled") is False:
            gap("model_bi_excluded", "catModel.runs", f"{run.get('vendor')} excludes business interruption; blended view combines different coverage bases.", run.get("sourceRefs"))
    for key in ("exposure", "supportingEvidence"):
        artifact = _dict(normalized.get(key))
        issues = _list(_dict(artifact.get("dataQuality")).get("issues")) + _list(artifact.get("issues"))
        for issue in issues:
            if issue.get("message"):
                refs = issue.get("sourceRefs") or ([issue["sourceRef"]] if issue.get("sourceRef") else issue.get("evidenceRefs"))
                gap(issue.get("code") or issue.get("id") or "source_issue", key, issue["message"], refs)
    brief["text"] = _summary(brief)
    return brief
