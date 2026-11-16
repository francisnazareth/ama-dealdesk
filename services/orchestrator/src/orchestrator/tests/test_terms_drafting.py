from __future__ import annotations

from copy import deepcopy
from html import unescape
import json
from pathlib import Path
import re
from typing import Any
from zipfile import ZipFile

import pytest

from exposure_reconstruction.repository import JsonFileTreatyDataRepository
from terms_drafting import (
    DraftingGuardrailError,
    TermsDraftTransitionError,
    TermsDraftingEngine,
    guard_llm_supplement,
    release_terms_draft,
    resolve_escalation,
    revise_rejected_draft,
)

ROOT = Path(__file__).resolve().parents[5]
EXPOSURE_SEED = ROOT / "exposure-reconstruction-data-seed"
TERMS_SEED = ROOT / "terms-drafting-seed"
REQUEST_ID = "tdr-TR-2027-RMV-001-v1"


@pytest.fixture
def repository(tmp_path: Path) -> JsonFileTreatyDataRepository:
    return JsonFileTreatyDataRepository(
        [EXPOSURE_SEED, TERMS_SEED], tmp_path / "runs"
    )


@pytest.fixture
def drafted(
    repository: JsonFileTreatyDataRepository,
) -> dict[str, Any]:
    return TermsDraftingEngine(repository).draft(REQUEST_ID).to_dict()


def _golden() -> dict[str, Any]:
    return json.loads(
        (TERMS_SEED / "97_expected_terms_draft.json").read_text(
            encoding="utf-8"
        )
    )


@pytest.mark.parametrize("adequacy, escalated", [(0.94999, True), (0.95, False)])
def test_quoted_rate_reaches_terms_and_authority_uses_unrounded_values(
    adequacy: float, escalated: bool,
) -> None:
    from terms_drafting.document import build_terms_draft

    def source(directory: Path, name: str) -> dict[str, Any]:
        return json.loads((directory / name).read_text(encoding="utf-8"))

    request = source(TERMS_SEED, "70_terms_drafting_request.json")
    terms = source(EXPOSURE_SEED, "21_current_2027_treaty_terms_from_slip.json")
    layer = request["layerDecisions"][0]
    quoted_rol = layer["technicalRateOnLine"] * adequacy
    layer["agreedRateOnLine"] = quoted_rol
    layer["quotedPremium"] = quoted_rol * terms["layers"][0]["limit"]
    layer["reason"] = "Underwriter selected commercial quote."
    drafted = build_terms_draft(
        request, source(TERMS_SEED, "71_clause_library.json"),
        source(TERMS_SEED, "72_drafting_rules.json"), terms,
    )
    assert drafted["layers"][0]["agreedRateOnLine"] == quoted_rol
    assert drafted["layers"][0]["depositPremium"] == layer["quotedPremium"]
    referrals = [item for item in drafted["escalations"]
                 if item["rule"] == "rate_below_technical_authority" and item["layer"] == layer["layer"]]
    assert bool(referrals) is escalated


def test_golden_output_is_preserved_with_operational_metadata(
    drafted: dict[str, Any],
) -> None:
    golden = _golden()
    assert {key: drafted[key] for key in golden} == golden
    assert drafted["approvals"] == []
    assert drafted["releasedAt"] is None
    assert drafted["provenance"]["engineVersion"] == "1.0.0"
    assert drafted["documentId"] == "terms-doc-TR-2027-RMV-001-v1"
    assert re.fullmatch(
        r"sha256:[0-9a-f]{64}", drafted["documentHash"]
    )
    assert [event["eventType"] for event in drafted["auditEvents"]] == [
        "TermsDraftingRequested",
        "TermsDraftCreated",
        "TermsDocumentGenerated",
    ]
    for event in drafted["auditEvents"]:
        assert event["correlationId"] == "corr-7d2a1c94"
        assert event["agentVersion"] == "1.0.0"
        assert event["clauseLibraryVersion"] == "2026.4"
        assert event["draftingRulesVersion"] == "2026.4"
    generated = drafted["auditEvents"][2]
    assert generated["documentHash"] == drafted["documentHash"]
    assert generated["details"]["documentHash"] == drafted["documentHash"]


def test_is_idempotent_immutable_and_loads_multiple_seed_dirs(
    repository: JsonFileTreatyDataRepository,
) -> None:
    engine = TermsDraftingEngine(repository)
    first = engine.draft(REQUEST_ID)
    second = engine.draft(REQUEST_ID)
    assert second.idempotent_replay
    assert first.to_dict() == second.to_dict()
    changed = first.to_dict()
    changed["clauses"][0]["text"] = "changed"
    assert second.document["clauses"][0]["text"] != "changed"
    assert repository.getClauseLibrary("2026.4")["clauses"]
    assert repository.getDraftingRules("2026.4")["mandatoryClauses"]


def test_nordmarsch_word_schedule_preserves_source_interest_territory_and_perils(drafted, tmp_path):
    from terms_drafting.document import build_docx

    terms = json.loads((ROOT / "sample-documents" / "nordmarsch-inputs" / "nordmarsch-seed-data" /
                       "21_current_2027_treaty_terms_from_slip.json").read_text(encoding="utf-8"))
    path = tmp_path / "source-schedule.docx"
    build_docx(drafted, terms, path)
    with ZipFile(path) as archive:
        text = unescape(re.sub(r"<[^>]+>", "", archive.read("word/document.xml").decode("utf-8")))
    for field in ("territory", "perils", "interest"):
        assert terms[field] in text
    assert "Weserstein Versicherung AG" in text
    assert "the Benelux" not in text


def test_docx_has_articles_tracked_changes_comments_and_verbatim_clauses(
    repository: JsonFileTreatyDataRepository,
    drafted: dict[str, Any],
) -> None:
    path = repository.data_runs_dir / drafted["document"]["fileName"]
    assert path.is_file()
    with ZipFile(path) as archive:
        document_xml = archive.read("word/document.xml").decode("utf-8")
        comments_xml = archive.read("word/comments.xml").decode("utf-8")
    assert all(
        f"Article {number}" in document_xml for number in range(1, 8)
    )
    assert "<w:ins " in document_xml
    assert "<w:del " in document_xml
    assert comments_xml.count("<w:comment ") == 8
    assert document_xml.count("<w:commentReference ") == 8
    assert "windstorm, hail and tornado 72 hours" in document_xml
    assert "within 60 days" in document_xml
    assert "downgraded below A-" in document_xml
    for clause in drafted["clauses"]:
        assert clause["text"] in unescape(document_xml)


def test_llm_clause_alteration_is_rejected_and_emits_governance_request(
    drafted: dict[str, Any],
) -> None:
    altered = deepcopy(drafted["clauses"])
    altered[0]["text"] = "A model-authored replacement."
    with pytest.raises(DraftingGuardrailError) as caught:
        guard_llm_supplement(
            drafted,
            {"coverNote": "Draft", "clauses": altered},
            occurred_at="2026-11-08T11:05:00Z",
        )
    request = caught.value.governance_request
    assert request["docType"] == "ModelGovernanceRequest"
    assert request["reason"] == "CLAUSE_WORDING_ALTERATION_ATTEMPT"
    assert request["status"] == "OPEN"


def test_engine_falls_back_when_llm_attempts_wording_change(
    repository: JsonFileTreatyDataRepository,
) -> None:
    def adapter(payload: dict[str, Any]) -> dict[str, Any]:
        clauses = deepcopy(payload["clauses"])
        clauses[0]["text"] = "unsafe"
        return {"clauses": clauses, "coverNote": "unsafe"}

    draft = TermsDraftingEngine(
        repository, supplement_adapter=adapter
    ).draft(REQUEST_ID).to_dict()
    assert draft["llmSupplement"]["rejected"]
    assert draft["modelGovernanceRequests"][0]["docType"] == (
        "ModelGovernanceRequest"
    )
    assert draft["clauses"] == _golden()["clauses"]


def test_precondition_failure_is_persisted_without_a_document(
    repository: JsonFileTreatyDataRepository,
) -> None:
    repository._by_id[REQUEST_ID]["layerDecisions"][0][  # noqa: SLF001
        "underwriterAction"
    ] = None
    result = TermsDraftingEngine(repository).draft(REQUEST_ID).to_dict()
    assert result["status"] == "BLOCKED_PRECONDITION"
    assert result["preconditionFailures"] == [
        "Every layer requires underwriterAction and agreedRateOnLine"
    ]
    assert result["reasons"] == result["preconditionFailures"]
    assert repository.get_by_id(result["id"])["reasons"] == result["reasons"]
    assert not list(repository.data_runs_dir.glob("*.docx"))


def test_senior_and_legal_roles_gate_all_escalations(
    drafted: dict[str, Any],
) -> None:
    with pytest.raises(TermsDraftTransitionError, match="senior_underwriter"):
        resolve_escalation(
            drafted,
            escalation_index=0,
            decision="APPROVE",
            actor="uw.test",
            roles=["underwriter"],
            decided_at="2026-11-08T12:00:00Z",
        )
    first = resolve_escalation(
        drafted,
        escalation_index=0,
        decision="APPROVE",
        actor="suw.test",
        roles=["senior_underwriter"],
        decided_at="2026-11-08T12:00:00Z",
    )
    second = resolve_escalation(
        first,
        escalation_index=1,
        decision="APPROVE",
        actor="uw.test",
        roles=["underwriter"],
        decided_at="2026-11-08T12:01:00Z",
    )
    ready = resolve_escalation(
        second,
        escalation_index=1,
        decision="APPROVE",
        actor="legal.test",
        roles=["group_legal"],
        decided_at="2026-11-08T12:02:00Z",
    )
    assert ready["status"] == "READY_FOR_RELEASE"
    assert drafted["approvals"] == []
    assert ready["id"].endswith("-v4")
    with pytest.raises(TermsDraftTransitionError, match="underwriter"):
        release_terms_draft(
            ready,
            released_by="legal.test",
            roles=["group_legal"],
            released_at="2026-11-08T13:00:00Z",
        )
    released = release_terms_draft(
        ready,
        released_by="uw.test",
        roles=["underwriter"],
        released_at="2026-11-08T13:00:00Z",
    )
    assert released["status"] == "RELEASED"
    assert released["releasedAt"] == "2026-11-08T13:00:00Z"


def test_release_gate_and_rejection_revision_are_deterministic(
    drafted: dict[str, Any],
) -> None:
    with pytest.raises(TermsDraftTransitionError, match="READY_FOR_RELEASE"):
        release_terms_draft(
            drafted,
            released_by="uw.test",
            roles=["underwriter"],
            released_at="2026-11-08T13:00:00Z",
        )
    rejected = resolve_escalation(
        drafted,
        escalation_index=0,
        decision="REJECT",
        actor="suw.test",
        roles=["senior_underwriter"],
        decided_at="2026-11-08T12:00:00Z",
        reason="Revise commercial decision",
    )
    assert rejected["status"] == "REJECTED"
    revised = revise_rejected_draft(
        rejected,
        clauses=rejected["clauses"],
        revised_by="drafter.test",
        revised_at="2026-11-08T12:30:00Z",
    )
    assert revised["status"] == "AWAITING_UNDERWRITER_APPROVAL"
    assert revised["supersedesDraftId"] == rejected["id"]
    assert revised["clauses"] == drafted["clauses"]
    altered = deepcopy(rejected["clauses"])
    altered[0]["text"] = "not library wording"
    with pytest.raises(TermsDraftTransitionError, match="controlled"):
        revise_rejected_draft(
            rejected,
            clauses=altered,
            revised_by="drafter.test",
            revised_at="2026-11-08T12:30:00Z",
        )
