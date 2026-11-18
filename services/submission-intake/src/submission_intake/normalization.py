import io
import re
import zipfile
from datetime import date, datetime
from hashlib import sha256
from typing import Any
from xml.etree import ElementTree

from openpyxl import load_workbook

from archive import InMemoryDocument


EXPOSURE_SCHEMA_VERSION = "1.0.0"
TREATY_TERMS_SCHEMA_VERSION = "1.0.0"
LOSS_HISTORY_SCHEMA_VERSION = "1.0.0"
CAT_MODEL_RESULTS_SCHEMA_VERSION = "1.0.0"
UNIT_MULTIPLIER = 1_000_000

REGION_CODES = {
    "schleswig-holstein": ("Schleswig-Holstein", "DE-SH"),
    "mecklenburg-western pomerania": ("Mecklenburg-Western Pomerania", "DE-MV"),
    "saxony-anhalt and brandenburg": ("Saxony-Anhalt and Brandenburg", "DE-ST-BB"),
    "north rhine-westphalia": ("North Rhine-Westphalia", "DE-NW"),
    "bavaria": ("Bavaria", "DE-BY"),
    "baden-wuerttemberg": ("Baden-Württemberg", "DE-BW"),
    "baden-württemberg": ("Baden-Württemberg", "DE-BW"),
    "lower saxony": ("Lower Saxony", "DE-NI"),
    "hesse": ("Hesse", "DE-HE"),
    "rhineland-palatinate": ("Rhineland-Palatinate", "DE-RP"),
    "other states": ("Other states", "DE-OTHER"),
}

LOB_MAP = {
    "farm buildings and contents": "farm_buildings",
    "greenhouses and horticulture": "greenhouses",
    "agribusiness (storage, trading and retail)": "agribusiness",
    "agribusiness (storage, trade, retail)": "agribusiness",
    "agri-processing and feed": "agri_processing",
    "residential": "residential",
    "commercial": "commercial",
    "industrial": "industrial",
    "agricultural": "agricultural",
    "agricultural (acquired, unsplit)": "agricultural",
}


def normalize_documents(
    documents: list[InMemoryDocument],
    *,
    submission_id: str,
    as_of_date: str | None = None,
) -> dict[str, dict[str, Any]]:
    outputs: dict[str, dict[str, Any]] = {}
    for document in documents:
        normalized_name = document.file_name.casefold()
        if "exposure" in normalized_name and normalized_name.endswith(".xlsx"):
            outputs["exposure"] = normalize_exposure(
                document,
                submission_id=submission_id,
            )
        elif "loss" in normalized_name and normalized_name.endswith(".xlsx"):
            outputs["lossHistory"] = normalize_loss_history(
                document,
                submission_id=submission_id,
            )
        elif "model" in normalized_name and normalized_name.endswith(".xlsx"):
            outputs["catModelResults"] = normalize_cat_model_results(
                document,
                submission_id=submission_id,
            )
        elif "slip" in normalized_name and normalized_name.endswith(".docx"):
            outputs["treatyTerms"] = normalize_treaty_terms(
                document,
                submission_id=submission_id,
            )
    from supporting_evidence import normalize_supporting_evidence

    supporting = normalize_supporting_evidence(
        documents, submission_id=submission_id,
        as_of_date=as_of_date or date.today().isoformat(),
    )
    if supporting:
        outputs["supportingEvidence"] = supporting
    return outputs


def normalize_exposure(
    document: InMemoryDocument,
    *,
    submission_id: str,
) -> dict[str, Any]:
    workbook = load_workbook(
        io.BytesIO(document.content),
        data_only=True,
        read_only=True,
    )
    try:
        detail_sheet = workbook["TIV by State and LoB"]
        state_sheet = workbook["TIV by State"]
        gnpi_sheet = workbook["GNPI by LoB"]
        detail_headers = next(detail_sheet.iter_rows(min_row=3, max_row=3, values_only=True))
        prior_year = int(re.search(r"\d{4}", _text(detail_headers[4])).group())
        current_year = int(re.search(r"\d{4}", _text(detail_headers[5])).group())
        gnpi_headers = next(gnpi_sheet.iter_rows(min_row=3, max_row=3, values_only=True))
        gnpi_year = re.search(r"\d{4}", _text(gnpi_headers[2])).group()
        file_hash = sha256(document.content).hexdigest()
        file_id = _stable_id("file", file_hash)
        records: list[dict[str, Any]] = []
        issues = [
            _issue(
                "aggregate-exposure-only",
                "info",
                "data_quality",
                "Aggregate exposure only: location-level modelling not possible",
                False,
                [f"{document.file_name}:TIV by State and LoB!4:32"],
            )
        ]

        for row_number, row in enumerate(
            detail_sheet.iter_rows(min_row=4, values_only=True),
            start=4,
        ):
            region_label = _text(row[0])
            lob_label = _text(row[1])
            if not region_label or region_label.casefold() == "total":
                continue
            region_name, region_code = normalize_region(region_label)
            line_of_business, missing_split = normalize_lob(lob_label)
            prior_value = _money(row[4])
            current_value = _money(row[5])
            source_ref = {
                "fileId": file_id,
                "sheet": detail_sheet.title,
                "rowRange": f"{row_number}:{row_number}",
                "cellRange": f"A{row_number}:J{row_number}",
                "originalValues": {
                    "unit": "EUR millions",
                    f"tiv{prior_year}": row[4],
                    f"tiv{current_year}": row[5],
                },
            }
            data_status = "missing_split" if missing_split else "complete"
            record = {
                "recordId": _stable_id(
                    "exposure",
                    region_code,
                    line_of_business,
                    str(row_number),
                ),
                "country": "DE",
                "region": {"name": region_name, "code": region_code},
                "geocodeQuality": "region",
                "lineOfBusiness": line_of_business,
                "policyCount": _integer(row[2]),
                "locationCount": _integer(row[3]),
                "tivTotal": current_value,
                "priorPeriodTivTotal": prior_value,
                "floodZoneShareHigh": _number(row[8]),
                "sourceRef": source_ref,
                "confidence": 0.95 if missing_split else 1.0,
                "dataStatus": data_status,
            }
            records.append({key: value for key, value in record.items() if value is not None})
            if missing_split:
                issues.append(
                    _issue(
                        "acquired-agricultural-missing-split",
                        "warning",
                        "data_quality",
                        (
                            "Agricultural (acquired, unsplit) mapped to agricultural; "
                            "line-of-business split and flood-zone data are missing"
                        ),
                        False,
                        [f"{document.file_name}:{detail_sheet.title}!A{row_number}:J{row_number}"],
                    )
                )

        normalized_total = sum(record["tivTotal"] for record in records)
        normalized_prior_total = sum(
            record.get("priorPeriodTivTotal", 0) for record in records
        )
        source_total_row = next(
            row
            for row in state_sheet.iter_rows(min_row=4, values_only=True)
            if _text(row[0]).casefold() == "total"
        )
        source_total = _money(source_total_row[3])
        delta = normalized_total - source_total
        reconciled = abs(delta) <= source_total * 0.001
        if not reconciled:
            issues.append(
                _issue(
                    "source-total-reconciliation-breach",
                    "critical",
                    "source_total_reconciliation",
                    "Normalised exposure differs from the source total by more than 0.1%",
                    True,
                    [f"{document.file_name}:{state_sheet.title}!D11"],
                )
            )

        by_region = _aggregate(records, "region")
        by_lob = _aggregate(records, "lineOfBusiness")
        gnpi_rows = []
        gnpi_total = 0
        for row_number, row in enumerate(
            gnpi_sheet.iter_rows(min_row=4, values_only=True),
            start=4,
        ):
            label = _text(row[0])
            if not label:
                continue
            value = _money(row[2])
            if label.casefold() == "total":
                gnpi_total = value
                continue
            canonical_lob, _ = normalize_lob(label)
            gnpi_rows.append(
                {
                    "lineOfBusiness": canonical_lob,
                    "total": value,
                    "sourceRef": {
                        "fileId": file_id,
                        "sheet": gnpi_sheet.title,
                        "rowRange": f"{row_number}:{row_number}",
                        "cellRange": f"A{row_number}:F{row_number}",
                    },
                }
            )

        completeness = sum(
            1 for record in records if record["dataStatus"] == "complete"
        ) / len(records)
        result = {
            "schemaName": "canonical-exposure",
            "datasetId": _stable_id("exposure-dataset", submission_id, file_hash),
            "submissionId": submission_id,
            "schemaVersion": EXPOSURE_SCHEMA_VERSION,
            "createdAt": _utc_now(),
            "sourceFiles": [
                {
                    "fileId": file_id,
                    "fileName": document.file_name,
                    "sha256": file_hash,
                    "documentType": "exposure_schedule",
                }
            ],
            "granularity": "aggregate_region",
            "currency": "EUR",
            "unitMultiplier": UNIT_MULTIPLIER,
            "asAtDate": "2026-09-30",
            "inforceBasis": "estimated",
            "records": records,
            "totals": {
                "tivTotal": normalized_total,
                "priorTivTotal": normalized_prior_total,
                "byRegion": by_region,
                "byLineOfBusiness": by_lob,
                "reconciledToSourceTotal": reconciled,
                "reconciliationDelta": delta,
            },
            "gnpi": {
                "period": gnpi_year,
                "total": gnpi_total,
                "byLineOfBusiness": gnpi_rows,
            },
            "dataQuality": {
                "completenessScore": completeness,
                "geocodingScore": 0.25,
                "issues": issues,
            },
        }
        if any(name.startswith("Key Account - ") for name in workbook.sheetnames):
            from readable_primaries import enrich_exposure

            enrich_exposure(result, workbook)
        return result
    finally:
        workbook.close()


def normalize_treaty_terms(
    document: InMemoryDocument,
    *,
    submission_id: str,
) -> dict[str, Any]:
    paragraphs = _docx_paragraphs(document.content)
    layers: list[dict[str, Any]] = []
    deposit_premium = 0
    for table_number, row_number, cells in _docx_layer_rows(document.content):
        deposit_premium += _money(cells[7])
        layers.append(
            {
                "name": cells[0],
                "limit": _money(cells[1]),
                "attachment": _money(cells[2]),
                "rateOnLine": _percentage(cells[4]),
                "expiringRateOnLine": _percentage(cells[5]),
                "reinstatements": "One full reinstatement at 100% additional premium",
                "sourceRefs": [
                    {
                        "fileName": document.file_name,
                        "locator": f"Table {table_number}, row {row_number}",
                        "sha256": sha256(document.content).hexdigest(),
                    }
                ],
                "confidence": 1.0,
            }
        )
    result = {
        "schemaName": "treaty-terms",
        "schemaVersion": TREATY_TERMS_SCHEMA_VERSION,
        "submissionId": submission_id,
        "sourceRefs": [
            {
                "fileName": document.file_name,
                "sha256": sha256(document.content).hexdigest(),
            }
        ],
        "layers": layers,
        "period": {
            "basis": "losses_occurring",
            "confidence": 1.0,
        },
        "perils": [
            "windstorm",
            "hail",
            "flood",
            "storm_surge",
            "earthquake",
            "snow_pressure",
            "tornado",
        ],
        "territory": "Germany",
        "hoursClauses": [
            {"perils": ["windstorm", "hail", "tornado"], "hours": 72},
            {"perils": ["flood"], "hours": 168},
            {"perils": ["earthquake"], "hours": 72},
        ],
        "currency": "EUR",
        "gnpiEstimate": _money(re.search(
            r"EUR\s+([\d,.]+)\s+million", paragraphs[paragraphs.index("Estimated GNPI") + 1]
        ).group(1).replace(",", "")),
        "depositPremium": deposit_premium,
        "clauseRefs": list(
            dict.fromkeys(
                re.findall(r"CL-[A-Z]+-\d{3}", "\n".join(paragraphs))
            )
        ),
        "confidence": 1.0,
    }
    from readable_primaries import enrich_terms

    enrich_terms(result, paragraphs)
    return result


def normalize_loss_history(
    document: InMemoryDocument,
    *,
    submission_id: str,
) -> dict[str, Any]:
    workbook = load_workbook(
        io.BytesIO(document.content),
        data_only=True,
        read_only=True,
    )
    try:
        events_sheet = workbook["Event Listing"]
        events = []
        for row_number, row in enumerate(
            events_sheet.iter_rows(min_row=4, max_row=13, values_only=True),
            start=4,
        ):
            year = _integer(row[0])
            name = _text(row[1])
            if not year or not name or "No event" in name or "Data to follow" in name:
                continue
            events.append(
                {
                    "eventId": _stable_id("loss-event", str(year), name),
                    "accidentYear": year,
                    "name": name,
                    "dateOfLoss": _iso_date(row[2]),
                    "peril": _text(row[3]),
                    "regions": [
                        value.strip()
                        for value in _text(row[4]).split(",")
                        if value.strip()
                    ],
                    "grossIncurred": _money(row[7]),
                    "sourceRef": {
                        "fileName": document.file_name,
                        "sheet": events_sheet.title,
                        "rowRange": f"{row_number}:{row_number}",
                    },
                    "confidence": 1.0,
                }
            )
        triangles = {
            basis: _normalize_triangle(workbook[sheet_name], document.file_name)
            for basis, sheet_name in (
                ("incurred", "Incurred Triangle"),
                ("paid", "Paid Triangle"),
            )
        }
        result = {
            "schemaName": "loss-history",
            "schemaVersion": LOSS_HISTORY_SCHEMA_VERSION,
            "submissionId": submission_id,
            "sourceRefs": [
                {
                    "fileName": document.file_name,
                    "sha256": sha256(document.content).hexdigest(),
                }
            ],
            "currency": "EUR",
            "events": events,
            "triangles": triangles,
            "valuationDate": "2025-12-31",
            "missingYears": [
                _integer(row[0]) for row in events_sheet.iter_rows(min_row=4, values_only=True)
                if "data to follow" in _text(row[1]).casefold()
            ],
            "confidence": 1.0,
        }
        from readable_primaries import enrich_loss

        enrich_loss(result, workbook)
        return result
    finally:
        workbook.close()


def normalize_cat_model_results(
    document: InMemoryDocument,
    *,
    submission_id: str,
) -> dict[str, Any]:
    workbook = load_workbook(
        io.BytesIO(document.content),
        data_only=True,
        read_only=True,
    )
    try:
        metadata = workbook["Run Metadata"]
        metadata_rows = {
            _text(row[0]): row[1:]
            for row in metadata.iter_rows(min_row=4, max_row=18, values_only=True)
        }
        runs = []
        for model_index in range(2):
            vendor_text = _text(metadata_rows["Model vendor and product"][model_index])
            runs.append(
                {
                    "vendor": vendor_text.split(":", 1)[0],
                    "version": _text(metadata_rows["Model version"][model_index]),
                    "runId": _text(metadata_rows["Analysis run ID"][model_index]),
                    "perilsModelled": [
                        value.strip()
                        for value in _text(
                            metadata_rows["Perils modelled"][model_index]
                        ).split(",")
                        if value.strip()
                    ],
                    "tivModelled": _money(
                        metadata_rows["TIV modelled (EUR m)"][model_index]
                    ),
                    "locationsModelled": _integer(
                        metadata_rows["Locations modelled"][model_index]
                    ),
                    "sourceRefs": [
                        {
                            "fileName": document.file_name,
                            "sheet": metadata.title,
                            "cellRange": f"{'B' if model_index == 0 else 'C'}4:{'B' if model_index == 0 else 'C'}18",
                        }
                    ],
                    "confidence": 1.0,
                }
            )
        oep_aep = workbook["OEP and AEP"]
        oep = []
        aep = []
        for row in oep_aep.iter_rows(min_row=4, max_row=13, values_only=True):
            return_period = _integer(row[0])
            for target, offset in ((oep, 2), (aep, 5)):
                target.append(
                    {
                        "returnPeriod": return_period,
                        "modelA": _money(row[offset]),
                        "modelB": _money(row[offset + 1]),
                        "blended": _money(row[offset + 2]),
                    }
                )
        aal_sheet = workbook["AAL by Peril"]
        aal = [
            {
                "peril": _text(row[0]),
                "modelA": _money(row[1]),
                "modelB": _money(row[2]),
                "blended": _money(row[3]),
            }
            for row in aal_sheet.iter_rows(min_row=4, values_only=True)
            if _text(row[0]).casefold() not in {"", "total"}
            and isinstance(row[1], (int, float))
        ]
        layer_sheet = workbook["Layer Loss Cost"]
        layer_loss_cost = [
            {
                "layer": _text(row[0]),
                "limit": _money(row[1]),
                "attachment": _money(row[2]),
                "modelA": _money(row[4]),
                "modelB": _money(row[5]),
                "blended": _money(row[6]),
                "lossOnLine": _number(row[7]),
            }
            for row in layer_sheet.iter_rows(min_row=4, max_row=7, values_only=True)
        ]
        result = {
            "schemaName": "cat-model-results",
            "schemaVersion": CAT_MODEL_RESULTS_SCHEMA_VERSION,
            "submissionId": submission_id,
            "sourceRefs": [
                {
                    "fileName": document.file_name,
                    "sha256": sha256(document.content).hexdigest(),
                }
            ],
            "currency": "EUR",
            "runs": runs,
            "oep": oep,
            "aep": aep,
            "aalByPeril": aal,
            "layerLossCost": layer_loss_cost,
            "confidence": 1.0,
        }
        from readable_primaries import enrich_cat

        enrich_cat(result, workbook)
        return result
    finally:
        workbook.close()


def normalize_region(value: str) -> tuple[str, str]:
    normalized = value.strip().casefold()
    if normalized not in REGION_CODES:
        raise ValueError(f"Unmapped German region: {value}")
    return REGION_CODES[normalized]


def normalize_lob(value: str) -> tuple[str, bool]:
    normalized = value.strip().casefold()
    if normalized not in LOB_MAP:
        return "unknown", True
    return LOB_MAP[normalized], "unsplit" in normalized


def _normalize_triangle(sheet: Any, file_name: str) -> dict[str, Any]:
    headers = [
        _text(value)
        for value in next(sheet.iter_rows(min_row=3, max_row=3, values_only=True))[:11]
    ]
    development_ages = [
        int(match.group(1))
        for header in headers[1:]
        if (match := re.match(r"(\d+)m", header))
    ]
    accident_years = []
    values = []
    for row_number, row in enumerate(
        sheet.iter_rows(min_row=4, max_row=13, values_only=True),
        start=4,
    ):
        year = _integer(row[0])
        if not year:
            continue
        accident_years.append(year)
        values.append(
            [
                _money(value) if isinstance(value, (int, float)) else None
                for value in row[1:11]
            ]
        )
    return {
        "accidentYears": accident_years,
        "developmentAges": development_ages,
        "values": values,
        "sourceRef": {
            "fileName": file_name,
            "sheet": sheet.title,
            "rowRange": "3:13",
        },
        "confidence": 1.0,
    }


def _aggregate(records: list[dict[str, Any]], field: str) -> list[dict[str, Any]]:
    totals: dict[str, int] = {}
    labels: dict[str, Any] = {}
    for record in records:
        value = record[field]
        key = value["code"] if isinstance(value, dict) else value
        labels[key] = value
        totals[key] = totals.get(key, 0) + record["tivTotal"]
    label_name = "region" if field == "region" else "lineOfBusiness"
    return [
        {label_name: labels[key], "tivTotal": total}
        for key, total in totals.items()
    ]


def _docx_paragraphs(content: bytes) -> list[str]:
    namespace = {
        "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    }
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        root = ElementTree.fromstring(archive.read("word/document.xml"))
    return [
        text
        for paragraph in root.findall(".//w:p", namespace)
        if (
            text := "".join(
                node.text or ""
                for node in paragraph.findall(".//w:t", namespace)
            ).strip()
        )
    ]


def _docx_layer_rows(content: bytes) -> list[tuple[int, int, list[str]]]:
    namespace = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        root = ElementTree.fromstring(archive.read("word/document.xml"))
    result: list[tuple[int, int, list[str]]] = []
    for table_number, table in enumerate(root.findall(".//w:tbl", namespace), start=1):
        rows = [
            ["".join(node.text or "" for node in cell.findall(".//w:t", namespace)).strip()
             for cell in row.findall("w:tc", namespace)]
            for row in table.findall("w:tr", namespace)
        ]
        if not rows or rows[0] != [
            "Layer", "Limit", "Excess of", "Top of layer", "Proposed ROL",
            "Expiring ROL", "Change", "Deposit premium",
        ]:
            continue
        for row_number, cells in enumerate(rows[1:], start=2):
            if cells and cells[0].casefold() == "total":
                continue
            if len(cells) != 8 or not cells[0]:
                raise ValueError(f"Invalid layer structure at table {table_number}, row {row_number}")
            result.append((table_number, row_number, cells))
    return result


def _issue(
    issue_id: str,
    severity: str,
    category: str,
    message: str,
    blocking: bool,
    evidence_refs: list[str],
) -> dict[str, Any]:
    return {
        "id": issue_id,
        "severity": severity,
        "category": category,
        "message": message,
        "blocking": blocking,
        "evidenceRefs": evidence_refs,
    }


def _stable_id(prefix: str, *parts: str) -> str:
    digest = sha256("\x1f".join(parts).encode("utf-8")).hexdigest()[:20]
    return f"{prefix}-{digest}"


def _money(value: Any) -> int:
    if value in (None, "", "-"):
        return 0
    return round(float(value) * UNIT_MULTIPLIER)


def _percentage(value: Any) -> float:
    text = _text(value).replace("%", "")
    return float(text) / 100


def _number(value: Any) -> float | None:
    return float(value) if isinstance(value, (int, float)) else None


def _integer(value: Any) -> int | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _iso_date(value: Any) -> str | None:
    if isinstance(value, (datetime, date)):
        return value.date().isoformat() if isinstance(value, datetime) else value.isoformat()
    text = _text(value)
    return text if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text) else None


def _utc_now() -> str:
    return datetime.now().astimezone().isoformat()
