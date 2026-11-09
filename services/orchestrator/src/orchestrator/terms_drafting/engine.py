from __future__ import annotations

from collections.abc import Mapping
from copy import deepcopy
from dataclasses import dataclass
from datetime import date
from hashlib import sha256
from io import BytesIO
import json
import re
import threading
from typing import Any, Protocol
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from exposure_reconstruction.repository import TreatyDataRepository

from .document import build_docx, build_terms_draft

_docx_render_lock = threading.Lock()


class DraftingPreconditionError(RuntimeError):
    def __init__(self, failures: list[str]) -> None:
        self.failures = failures
        super().__init__("; ".join(failures))


class DraftingGuardrailError(RuntimeError):
    def __init__(self, governance_request: dict[str, Any]) -> None:
        self.governance_request = governance_request
        super().__init__("LLM output attempted to alter controlled clause wording")


class DraftingSupplementAdapter(Protocol):
    def __call__(
        self, payload: Mapping[str, Any]
    ) -> Mapping[str, Any]: ...


@dataclass(frozen=True)
class TermsDraftResult:
    document: dict[str, Any]
    idempotent_replay: bool = False

    def to_dict(self) -> dict[str, Any]:
        return deepcopy(self.document)


def validate_preconditions(
    request: Mapping[str, Any],
    clause_library: Mapping[str, Any],
    drafting_rules: Mapping[str, Any],
) -> None:
    failures: list[str] = []
    decisions = request.get("layerDecisions")
    if not isinstance(decisions, list) or not decisions:
        failures.append("TermsDraftingRequest.layerDecisions must not be empty")
    elif any(
        not decision.get("underwriterAction")
        or decision.get("agreedRateOnLine") is None
        for decision in decisions
    ):
        failures.append(
            "Every layer requires underwriterAction and agreedRateOnLine"
        )
    expected_library = str(request.get("clauseLibraryRef", "")).rsplit(
        "-v", 1
    )[-1]
    expected_rules = str(request.get("draftingRulesRef", "")).rsplit(
        "-v", 1
    )[-1]
    if clause_library.get("version") != expected_library:
        failures.append("Requested clause library version does not exist")
    if drafting_rules.get("version") != expected_rules:
        failures.append("Requested drafting rules version does not exist")
    if drafting_rules.get("clauseLibraryRef") != clause_library.get("id"):
        failures.append("Drafting rules do not reference the clause library")
    effective_from = clause_library.get("effectiveFrom")
    if not effective_from or date.fromisoformat(str(effective_from)[:10]) > date.fromisoformat(
        str(request["createdAt"])[:10]
    ):
        failures.append("Clause library is not effective for the request")
    if failures:
        raise DraftingPreconditionError(failures)


def guard_llm_supplement(
    draft: Mapping[str, Any],
    supplement: Mapping[str, Any],
    *,
    occurred_at: str,
) -> dict[str, Any]:
    proposed = supplement.get("clauses")
    canonical = {
        clause["clauseId"]: clause["text"] for clause in draft["clauses"]
    }
    if proposed is not None:
        proposed_map = {
            clause["clauseId"]: clause["text"] for clause in proposed
        }
        if proposed_map != canonical:
            governance = {
                "id": f"mgr-{draft['id']}",
                "docType": "ModelGovernanceRequest",
                "partitionKey": draft["partitionKey"],
                "schemaVersion": "1.0.0",
                "treatyId": draft["treatyId"],
                "correlationId": draft["correlationId"],
                "createdAt": occurred_at,
                "status": "OPEN",
                "reason": "CLAUSE_WORDING_ALTERATION_ATTEMPT",
                "modelUse": "comments_and_cover_note_only",
            }
            raise DraftingGuardrailError(governance)
    return {
        "coverNote": str(supplement.get("coverNote", "")),
        "comments": deepcopy(list(supplement.get("comments", []))),
    }


class TermsDraftingEngine:
    VERSION = "1.0.0"

    def __init__(
        self,
        repository: TreatyDataRepository,
        supplement_adapter: DraftingSupplementAdapter | None = None,
        *,
        live_identity: bool = False,
    ) -> None:
        self._repository = repository
        self._supplement_adapter = supplement_adapter
        self._live_identity = live_identity

    def draft(self, request_id: str) -> TermsDraftResult:
        request = self._repository.getTermsDraftingRequest(request_id)
        existing = [
            row
            for row in self._repository.find_by_partition_and_doc_type(
                request["partitionKey"], "TermsDraft"
            )
            if row.get("requestId") == request["id"]
        ]
        if existing:
            latest = sorted(
                existing, key=lambda row: _draft_number(row["draftVersion"])
            )[-1]
            return TermsDraftResult(latest, idempotent_replay=True)

        library_version = request["clauseLibraryRef"].rsplit("-v", 1)[-1]
        rules_version = request["draftingRulesRef"].rsplit("-v", 1)[-1]
        library = self._repository.getClauseLibrary(library_version)
        rules = self._repository.getDraftingRules(rules_version)
        terms = self._repository.get_by_id(request["treatyTermsRef"])
        config = self._repository.get_by_id("config-terms-drafting")
        try:
            validate_preconditions(request, library, rules)
        except DraftingPreconditionError as error:
            blocked = self._blocked(request, library, rules, error.failures)
            return TermsDraftResult(
                self._repository.saveTermsDraft(blocked)
            )

        draft = build_terms_draft(request, library, rules, terms)
        if self._live_identity:
            draft["id"] = f"td-{request['requestId']}-v1"
        occurred_at = request["createdAt"]
        draft.update(
            provenance={
                "agentVersion": self.VERSION,
                "engineVersion": self.VERSION,
                "clauseLibraryId": library["id"],
                "draftingRulesId": rules["id"],
                "inputRefs": {
                    "request": _content_ref(request),
                    "treatyTerms": _content_ref(terms),
                    "clauseLibrary": _content_ref(library),
                    "draftingRules": _content_ref(rules),
                },
                "llm": {
                    "deployment": config["llm"]["deployment"],
                    "promptVersion": config["llm"]["promptVersion"],
                    "use": config["llm"]["use"],
                },
                "timestamps": {
                    "requestedAt": occurred_at,
                    "completedAt": occurred_at,
                },
            },
            approvals=[],
            releasedAt=None,
        )
        if self._supplement_adapter is not None:
            try:
                draft["llmSupplement"] = guard_llm_supplement(
                    draft,
                    self._supplement_adapter(deepcopy(draft)),
                    occurred_at=occurred_at,
                )
            except DraftingGuardrailError as error:
                draft["modelGovernanceRequests"] = [
                    error.governance_request
                ]
                draft["llmSupplement"] = {
                    "coverNote": "",
                    "comments": [],
                    "rejected": True,
                }

        blob = render_docx_bytes(draft, terms)
        document_scope = request["requestId"] if self._live_identity else request["treatyId"]
        document_id = f"terms-doc-{document_scope}-v1"
        stored = self._repository.saveDocument(
            blob,
            {
                "id": document_id,
                "fileName": draft["document"]["fileName"],
                "contentType": (
                    "application/vnd.openxmlformats-officedocument."
                    "wordprocessingml.document"
                ),
                "partitionKey": request["partitionKey"],
                "treatyId": request["treatyId"],
                "draftId": draft["id"],
            },
        )
        draft["documentId"] = document_id
        draft["documentHash"] = stored["contentHash"]
        draft["auditEvents"] = [
            _audit_event(
                "TermsDraftingRequested",
                request,
                library_version,
                rules_version,
                occurred_at,
            ),
            _audit_event(
                "TermsDraftCreated",
                request,
                library_version,
                rules_version,
                occurred_at,
                {"draftId": draft["id"]},
            ),
            _audit_event(
                "TermsDocumentGenerated",
                request,
                library_version,
                rules_version,
                occurred_at,
                {
                    "documentId": document_id,
                    "documentHash": stored["contentHash"],
                },
                document_hash=stored["contentHash"],
            ),
        ]
        return TermsDraftResult(self._repository.saveTermsDraft(draft))

    def _blocked(
        self,
        request: Mapping[str, Any],
        library: Mapping[str, Any],
        rules: Mapping[str, Any],
        failures: list[str],
    ) -> dict[str, Any]:
        return {
            "id": f"td-{request['requestId'] if self._live_identity else request['treatyId']}-v1",
            "docType": "TermsDraft",
            "partitionKey": request["partitionKey"],
            "treatyId": request["treatyId"],
            "schemaVersion": "1.0.0",
            "requestId": request["requestId"],
            "correlationId": request["correlationId"],
            "status": "BLOCKED_PRECONDITION",
            "draftVersion": "0.1",
            "clauseLibraryVersion": library["version"],
            "draftingRulesVersion": rules["version"],
            "preconditionFailures": failures,
            "reasons": failures,
            "layers": [],
            "clauses": [],
            "escalations": [],
            "approvals": [],
            "releasedAt": None,
            "provenance": {
                "agentVersion": self.VERSION,
                "engineVersion": self.VERSION,
            },
            "auditEvents": [
                _audit_event(
                    "TermsDraftingRequested",
                    request,
                    str(library["version"]),
                    str(rules["version"]),
                    str(request["createdAt"]),
                ),
                _audit_event(
                    "TermsDraftingPreconditionFailed",
                    request,
                    str(library["version"]),
                    str(rules["version"]),
                    str(request["createdAt"]),
                    {"reasons": deepcopy(failures)},
                ),
            ],
        }


def render_docx_bytes(
    draft: Mapping[str, Any], terms: Mapping[str, Any]
) -> bytes:
    stream = BytesIO()
    # The renderer uses a document-local revision counter backed by module state.
    with _docx_render_lock:
        build_docx(draft, terms, stream)
    source = BytesIO(stream.getvalue())
    target = BytesIO()
    with ZipFile(source) as incoming, ZipFile(
        target, "w", ZIP_DEFLATED
    ) as outgoing:
        for name in sorted(incoming.namelist()):
            info = ZipInfo(name, (2026, 11, 8, 11, 10, 0))
            info.compress_type = ZIP_DEFLATED
            info.external_attr = incoming.getinfo(name).external_attr
            content = incoming.read(name)
            if name == "word/comments.xml":
                occurred_at = draft.get("provenance", {}).get(
                    "timestamps", {}
                ).get("requestedAt", "2026-11-08T11:10:00Z")
                content = re.sub(
                    rb'w:date="[^"]*"',
                    f'w:date="{occurred_at}"'.encode(),
                    content,
                )
            outgoing.writestr(info, content)
    return target.getvalue()


def _content_ref(document: Mapping[str, Any]) -> dict[str, str]:
    serialized = json.dumps(
        document,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    return {
        "id": str(document["id"]),
        "contentHash": f"sha256:{sha256(serialized).hexdigest()}",
    }


def _audit_event(
    event_type: str,
    request: Mapping[str, Any],
    clause_library_version: str,
    drafting_rules_version: str,
    occurred_at: str,
    details: Mapping[str, Any] | None = None,
    *,
    document_hash: str | None = None,
) -> dict[str, Any]:
    event = {
        "eventId": f"terms-{event_type}-{request['requestId']}",
        "eventType": event_type,
        "occurredAt": occurred_at,
        "treatyId": request["treatyId"],
        "requestId": request["requestId"],
        "correlationId": request["correlationId"],
        "agentVersion": TermsDraftingEngine.VERSION,
        "clauseLibraryVersion": clause_library_version,
        "draftingRulesVersion": drafting_rules_version,
        "details": deepcopy(dict(details or {})),
    }
    if document_hash is not None:
        event["documentHash"] = document_hash
    return event


def _draft_number(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in version.split("."))
