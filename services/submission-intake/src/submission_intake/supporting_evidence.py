"""Optional, explicitly unapproved demo evidence; never a source of primary finances."""

import csv
import io
import re
from datetime import date, datetime
from hashlib import sha256

from normalization import _docx_paragraphs


SITE_NUMBERS = {
    "latitude", "longitude", "pd_tiv_eur_m", "bi_tiv_eur_m",
}
HAIL_NUMBERS = {"glasshouse_area_m2", "tiv_eur_m", "year_built"}
LOSS_NUMBERS = {
    "accident_year", "gross_incurred_nominal_eur_m", "index_factor_to_2027",
    "gross_incurred_2027_indexed_eur_m", "of_which_agravis_indexed_eur_m",
    "development_age_months", "incurred_cumulative_2027_indexed_eur_m",
    "paid_cumulative_2027_indexed_eur_m",
}


def normalize_supporting_evidence(documents, *, submission_id: str, as_of_date: str) -> dict | None:
    date.fromisoformat(as_of_date)
    result = {
        "schemaName": "supporting-evidence", "schemaVersion": "1.6.0",
        "submissionId": submission_id, "umr": "", "asOfDate": as_of_date,
        "usage": "demonstration", "reviewStatus": "pending_review",
        "sourceFiles": [], "siteGeocodes": [], "lossConfirmation": None,
        "hailResistance": [], "riskSurveys": [], "issues": [],
    }
    umrs, seen = set(), set()

    def issue(code, message, source_ref=None):
        result["issues"].append({
            "code": code, "severity": "warning", "message": message,
            **({"sourceRef": source_ref} if source_ref else {}),
        })

    for document in sorted(
        documents,
        key=lambda item: (bool(re.search(r"\(\d+\)(?=\.[^.]+$)", item.file_name)), item.file_name.casefold()),
    ):
        name = document.file_name
        digest = sha256(document.content).hexdigest()
        if digest in seen:
            continue
        seen.add(digest)
        lower = name.casefold()
        if lower.endswith(".docx"):
            paragraphs = _docx_paragraphs(document.content)
            umrs.update(re.findall(r"\bB\d{4}[A-Z0-9]+\b", "\n".join(paragraphs)))
            if "survey" not in lower:
                continue
            ref = {"fileName": name, "sha256": digest}

            def field(label):
                return paragraphs[paragraphs.index(label) + 1]

            def iso(label):
                return datetime.strptime(field(label), "%d %B %Y").date().isoformat()

            survey = {
                "siteId": field("Site ID"), "surveyDate": iso("Survey date"),
                "reportDate": iso("Report date"), "sourceRef": ref,
                "sourceStatus": field("Survey status"),
                "paragraphs": paragraphs, "recommendations": [],
                "acceptance": "subject_to_R1_R2", "reviewStatus": "pending_review",
            }
            for index, value in enumerate(paragraphs):
                if re.fullmatch(r"R\d+", value):
                    survey["recommendations"].append({
                        "reference": value, "recommendation": paragraphs[index + 1],
                        "priority": paragraphs[index + 2],
                        "dueDate": datetime.strptime(paragraphs[index + 3], "%d %B %Y").date().isoformat(),
                    })
            result["riskSurveys"].append(survey)
            issue("survey_subjectivities", "Survey acceptance is conditional on R1/R2; receipt does not approve or close recommendations.", ref)
            if survey["reportDate"] > as_of_date or survey["surveyDate"] > as_of_date:
                issue("future_dated_survey", "Survey/report is future-dated as of the evidence snapshot.", ref)
        elif lower.endswith(".csv"):
            reader = csv.DictReader(io.StringIO(document.content.decode("utf-8-sig")))
            columns = set(reader.fieldnames or [])
            if "flood_zone_zuers" in columns:
                target, numbers = result["siteGeocodes"], SITE_NUMBERS
            elif "hail_resistance_class" in columns:
                target, numbers = result["hailResistance"], HAIL_NUMBERS
            elif "record_type" in columns:
                shares = [key for key in columns if re.fullmatch(r"of_which_[a-z0-9_]+_indexed_eur_m", key)]
                if len(shares) != 1:
                    raise ValueError("Loss confirmation requires exactly one named key-account share column")
                share_column = shares[0]
                account_id = "KA-" + share_column.removeprefix("of_which_").removesuffix("_indexed_eur_m").replace("_", "-").upper()
                if share_column != "of_which_agravis_indexed_eur_m":
                    result["schemaVersion"] = "1.8.0"
                if result["lossConfirmation"] is None:
                    result["lossConfirmation"] = {"events": [], "development": []}
                target, numbers = None, LOSS_NUMBERS | {share_column}
            else:
                continue
            for index, source in enumerate(reader, 2):
                row = {key: (float(value) if value else None) if key in numbers else value
                       for key, value in source.items()}
                for key in ("accident_year", "development_age_months", "glasshouse_area_m2", "year_built"):
                    if row.get(key) is not None:
                        row[key] = int(row[key])
                row["sourceRef"] = {"fileName": name, "sha256": digest, "row": index}
                if target is None:
                    if share_column != "of_which_agravis_indexed_eur_m":
                        row["key_account_id"] = account_id
                        row["of_which_key_account_indexed_eur_m"] = row.pop(share_column)
                    kind = {"EVENT": "events", "DEVELOPMENT": "development"}.get(row["record_type"])
                    if kind is None:
                        raise ValueError(f"Unsupported confirmation row type: {row['record_type']}")
                    result["lossConfirmation"][kind].append(row)
                else:
                    target.append(row)
                if "hail_resistance_class" in row and row["hail_resistance_class"].casefold() in {"unknown", "", "not known"}:
                    issue("unknown_hail_class", f"{row['site_id']}: hail resistance remains unknown.", row["sourceRef"])
                previous = re.search(r"\bZUERS \d\b", row.get("previous_geocode", ""))
                if previous and row.get("flood_zone_zuers") != previous.group():
                    issue("flood_zone_conflict", f"{row['site_id']} evidence states {row['flood_zone_zuers']}; submitted original states {previous.group()}. Preserve both pending review.", row["sourceRef"])
        else:
            continue
        result["sourceFiles"].append({
            "fileName": name, "sha256": digest, "contentType": document.content_type,
        })
    if not result["sourceFiles"]:
        return None
    if len(umrs) != 1:
        raise ValueError("Supporting evidence requires exactly one UMR from the actual slip or survey")
    result["umr"] = umrs.pop()
    issue("demo_pending_review", "Fictitious demonstration evidence; pending ordinary underwriting review, not approved risk acceptance.")
    return result
