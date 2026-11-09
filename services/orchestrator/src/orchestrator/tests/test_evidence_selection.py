from copy import deepcopy

import pytest

from exposure_reconstruction.live import _select_evidence, supporting_evidence_record
from exposure_reconstruction.repository import (
    CosmosTreatyDataRepository,
    DocumentValidationError,
)


TREATY = {"umr": "B9999MRB2701301", "treatyId": "TR-2027-RMV-AGR-001", "underwritingYear": 2027}
CONTEXT = {
    "treaty_id": TREATY["treatyId"], "treaty_lineage_id": "RMV-AGRI-CAT-XOL",
    "scenario_id": "agri-agravis", "underwriting_year": 2027,
}


def artifact(digest):
    return {
        "schemaName": "supporting-evidence", "schemaVersion": "1.6.0",
        "submissionId": "test", "umr": TREATY["umr"], "asOfDate": "2026-11-09",
        "usage": "demonstration", "reviewStatus": "pending_review",
        "sourceFiles": [{"fileName": "sites.csv", "sha256": digest * 64, "contentType": "text/csv"}],
        "siteGeocodes": [], "hailResistance": [], "lossConfirmation": None,
        "riskSurveys": [], "issues": [],
    }


def selection(record, identifier="selection-v1", predecessor=None):
    return {
        **{key: record[key] for key in [
            "partitionKey", "scenarioId", "treatyLineageId", "treatyId", "umr", "underwritingYear",
        ]},
        "id": identifier, "docType": "SupportingEvidenceSelection", "schemaVersion": "1.0.0",
        "evidenceId": record["id"], "supersedesSelectionId": predecessor,
        "selectedAt": "2026-11-09T19:00:00Z", "selectedBy": "demo-data-maintenance",
        "reason": "Correct AGX-001 site value; not underwriting approval.", "usage": "demonstration",
    }


class Repository:
    scenario_id = CONTEXT["scenario_id"]
    treaty_lineage_id = CONTEXT["treaty_lineage_id"]

    def __init__(self, rows):
        self.rows = rows
        self.validator = CosmosTreatyDataRepository()

    def find_by_partition_and_doc_type(self, partition, kind):
        return [deepcopy(row) for row in self.rows if row["partitionKey"] == partition and row["docType"] == kind]

    def validate_document(self, document):
        self.validator.validate_document(document)


@pytest.fixture
def records():
    return [supporting_evidence_record(artifact(digest), **CONTEXT) for digest in ["a", "b"]]


def test_no_selection_retains_conflict_and_single_record_behavior(records):
    assert _select_evidence(Repository(records[:1]), {"inputs": {}}, {}, TREATY) == records[0]
    with pytest.raises(DocumentValidationError, match="Conflicting applicable"):
        _select_evidence(Repository(records), {"inputs": {}}, {}, TREATY)


def test_explicit_selection_preserves_both_immutable_versions(records):
    repo = Repository([*records, selection(records[1])])
    assert _select_evidence(repo, {"inputs": {}}, {}, TREATY) == records[1]
    assert len(repo.rows) == 3
    assert all(row["reviewStatus"] == "pending_review" for row in records)


def test_supersession_chain_has_one_explicit_head(records):
    rows = [*records, selection(records[0]), selection(records[1], "selection-v2", "selection-v1")]
    assert _select_evidence(Repository(rows), {"inputs": {}}, {}, TREATY) == records[1]


@pytest.mark.parametrize("failure", ["fork", "missing-parent", "cycle", "disconnected-cycle", "missing-record", "wrong-scope", "invalid"])
def test_selection_failures_never_silently_choose_another_record(records, failure):
    selected = selection(records[1])
    rows = [*records, selected]
    if failure == "fork":
        rows.append(selection(records[0], "fork"))
    elif failure == "missing-parent":
        selected["supersedesSelectionId"] = "missing"
    elif failure == "cycle":
        selected["supersedesSelectionId"] = selected["id"]
    elif failure == "disconnected-cycle":
        rows.append(selection(records[0], "cycle", "cycle"))
    elif failure == "missing-record":
        selected["evidenceId"] = "supporting-evidence-" + "0" * 64
    elif failure == "wrong-scope":
        records[1]["umr"] = "OTHER"
    else:
        selected["unsafe"] = True
    with pytest.raises(DocumentValidationError):
        _select_evidence(Repository(rows), {"inputs": {}}, {}, TREATY)


def test_explicit_uploaded_evidence_takes_precedence_over_preloaded_selection(records):
    repo = Repository([*records, selection(records[0])])
    result = _select_evidence(
        repo, {"inputs": {"supportingEvidence": {}}},
        {"supportingEvidence": artifact("b")}, TREATY,
    )
    assert result == records[1]
