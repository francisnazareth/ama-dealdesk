"""Preserve source metadata needed by canonical reconstruction."""

import re
from calendar import monthrange
from datetime import date, datetime, timedelta

from normalization import _iso_date, _money, _text, normalize_region


VERSION = "1.6.0"


def _agricultural(workbook):
    return any("agricultural" in _text(cell).lower()
               for row in workbook["README"].values for cell in row)


def enrich_terms(result, paragraphs):
    def field(name):
        return paragraphs[paragraphs.index(name) + 1]

    text = "\n".join(paragraphs)
    period = field("Period")
    dates = [datetime.strptime(value, "%d %B %Y").date()
             for value in re.findall(r"\b\d{1,2}\s+[A-Za-z]+\s+\d{4}\b", period)]
    if not dates:
        raise ValueError("Slip period must include an inception date")
    start = dates[0]
    if len(dates) > 1:
        end = dates[1]
    else:
        duration = re.search(r"\b([1-9]\d*)\s+months?\b", period, re.I)
        if not duration:
            raise ValueError("Slip period must include an expiry date or duration in months")
        year, month = divmod(start.year * 12 + start.month - 1 + int(duration[1]), 12)
        end = date(year, month + 1, min(start.day, monthrange(year, month + 1)[1])) - timedelta(days=1)
    if end < start:
        raise ValueError("Slip expiry must not precede inception")
    result["period"].update(start=start.isoformat(), end=end.isoformat())
    if "Agricultural" not in text:
        return
    result["schemaVersion"] = VERSION
    result["umr"] = field("Unique Market Reference")
    broker = field("Broker").rsplit(", ", 1)
    result["broker"] = {"name": broker[0], "city": broker[1]}
    result["perilsWording"] = field("Perils")
    for row in result["layers"]:
        index = paragraphs.index(row["name"])
        row["depositPremium100Pct"] = _money(paragraphs[index + 7])
    for key, label in (("interest", "Interest"), ("territory", "Territory")):
        result[key] = field(label)


def enrich_exposure(result, workbook):
    result["schemaVersion"] = VERSION
    for row in [*result["records"], *result["totals"]["byRegion"]]:
        if row["region"]["code"] == "DE-OTHER":
            row["region"]["code"] = "DE-OTH"
    sheets = [name for name in workbook.sheetnames if name.startswith("Key Account - ")]
    if len(sheets) != 1:
        raise ValueError("Exposure requires exactly one key-account worksheet")
    suffix = sheets[0].removeprefix("Key Account - ").strip()
    if not re.fullmatch(r"[A-Za-z0-9]+(?:[ -][A-Za-z0-9]+)*", suffix):
        raise ValueError("Invalid key-account worksheet identity")
    sheet = workbook[sheets[0]]
    rows = list(sheet.values)
    total = next(row for row in rows if row[0] == "Total")
    account = {
        "accountId": "KA-" + re.sub(r"[ -]+", "-", suffix).upper(),
        "name": _text(rows[0][0]).split(": ", 1)[-1].split(", insured")[0],
        "description": _text(rows[1][0]), "disclaimer": _text(rows[1][0]),
        "tivTotal": _money(total[4]), "priorPeriodTivTotal": _money(total[3]),
        "locationCount": total[2], "priorLocationCount": total[1],
        "byRegion": [
            {"regionCode": normalize_region(row[0])[1].replace("DE-OTHER", "DE-OTH"), "tivTotal": _money(row[4]),
             "locationCount": row[2]}
            for row in rows[3:10]
        ],
        "topSites": [],
    }
    for row in rows:
        if not re.fullmatch(r"[A-Z][A-Z0-9]*-\d{3,}", _text(row[0])):
            continue
        location = _text(row[2])
        code = next((normalize_region(label)[1] for label in (
            "North Rhine-Westphalia", "Lower Saxony", "Schleswig-Holstein"
        ) if label in location), "DE-ST-BB")
        account["topSites"].append({
            "siteId": row[0], "siteType": row[1], "regionCode": code,
            "pdTiv": _money(row[3]), "biTiv": _money(row[4]),
            "floodZone": row[5], "geocodeQuality": {"Postcode centroid": "postcode_centroid", "Street level": "street"}[row[6]],
            "note": row[7],
        })
    other = next(row for row in rows if row[0] == "Other")
    match = re.search(r"(\d+) locations not geocoded", _text(other[6]))
    if match:
        account["ungeocodedLocations"] = int(match.group(1))
    result["keyAccounts"] = [account]


def enrich_loss(result, workbook):
    if not _agricultural(workbook):
        return
    result["schemaVersion"] = VERSION
    readme = "\n".join(_text(cell) for row in workbook["README"].values for cell in row)
    result["indexBasisYear"] = int(re.search(r"indexed to (\d{4})", readme).group(1))
    result["eventThreshold"] = _money(re.search(r"above EUR ([\d.]+)m", readme).group(1))
    result["lossBasis"] = "gross_indexed"
    result["yearsWithNoEventAboveThreshold"] = []
    rows = list(workbook["Event Listing"].values)[3:]
    for event in result["events"]:
        row = next(row for row in rows if _text(row[1]) == event["name"])
        event["grossIncurredNominal"] = _money(row[5])
        event["grossIncurredIndexed"] = _money(row[7])
        event["indexFactor"] = row[6]
        event["keyAccountShareIndexed"] = _money(row[8])
    for row in rows:
        if "no event" in _text(row[1]).lower():
            result["yearsWithNoEventAboveThreshold"].append(int(row[0]))
    headers = list(workbook["Incurred Triangle"].values)[2]
    year = headers[headers.index("Valuation year") + 1]
    result["valuationDate"] = f"{year}-12-31"


def enrich_cat(result, workbook):
    if not _agricultural(workbook):
        return
    result["schemaVersion"] = VERSION
    metadata = {_text(row[0]): row[1:] for row in list(workbook["Run Metadata"].values)[3:]}
    result["lossPerspective"] = metadata["Loss perspective"][0]
    for index, run in enumerate(result["runs"]):
        def value(label):
            return metadata[label][index]

        run.update(
            product=_text(value("Model vendor and product")).split(":", 1)[1].strip(),
            runDate=_iso_date(value("Run date")),
            exposureSnapshot=value("Exposure snapshot"),
            demandSurge=_text(value("Demand surge")).lower() == "on",
            secondaryUncertainty=_text(value("Secondary uncertainty")).lower() == "on",
            businessInterruptionModelled=not _text(value("Business interruption")).lower().startswith("not"),
            stochasticCatalogueYears=int(re.search(r"[\d,]+", value("Stochastic event set")).group().replace(",", "")),
        )
        dropped = _text(value("Unmatched or dropped locations"))
        run["locationsDropped"] = int(re.match(r"[\d,]+", dropped).group().replace(",", ""))
        run["droppedNote"] = dropped
        if match := re.search(r"EUR ([\d,]+)m", dropped):
            run["tivDropped"] = _money(match.group(1).replace(",", ""))
        if match := re.search(r"EUR ([\d,]+)m", _text(value("Business interruption"))):
            run["biTivExcluded"] = _money(match.group(1).replace(",", ""))
    curve_rows = list(workbook["OEP and AEP"].values)
    weight = next(row[10] for row in curve_rows if row[9] == "Weight on model A")
    result["blendWeightVendorA"] = weight
    for normalized, row in zip(result["aalByPeril"], list(workbook["AAL by Peril"].values)[3:], strict=False):
        normalized["vendorBBasis"] = _text(row[4])
    for normalized, row in zip(result["layerLossCost"], list(workbook["Layer Loss Cost"].values)[3:], strict=False):
        normalized.update(dict(zip(
            ("probAttachVendorA", "probAttachVendorB", "probExhaustVendorA", "probExhaustVendorB"),
            row[8:12], strict=True,
        )))
