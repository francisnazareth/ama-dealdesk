"""Render only approved seed inputs as citation-bearing Search references."""

import json
import re
from pathlib import Path

from chunker import DocRole
from document_intelligence import ExtractedBlock


REFERENCE_INPUTS: tuple[tuple[str, str, DocRole], ...] = (
    ("10_prior_2026_bound_treaty_terms.json", "BoundTreatyTerms", "prior_treaty"),
    ("71_clause_library.json", "ClauseLibrary", "clause_library"),
    ("72_drafting_rules.json", "DraftingRules", "guideline"),
)
RETIRED_WESERSTEIN_SEED = "SUB-20261110-7C3D90E2"


def _label(key: str) -> str:
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", key).replace("_", " ")


def _sections(value: object, title: str, pointer: str, level: int = 1) -> list[ExtractedBlock]:
    locator = pointer or "$"
    heading: ExtractedBlock = {"kind": "heading", "level": min(level, 9), "text": title, "locator": locator}
    if isinstance(value, dict):
        prose = []
        children = []
        for key, item in value.items():
            path = f"{pointer}/{key.replace('~', '~0').replace('/', '~1')}"
            if isinstance(item, (dict, list)):
                children.extend(_sections(item, _label(key), path, level + 1))
            elif item is not None:
                prose.append(f"{_label(key)}: {item}")
        return [heading, *([{"kind": "paragraph", "text": "\n".join(prose), "locator": locator}] if prose else []), *children]
    if isinstance(value, list):
        blocks = [heading]
        for index, item in enumerate(value):
            name = str(item.get("title") or item.get("name") or item.get("rule") or index + 1) if isinstance(item, dict) else str(index + 1)
            if isinstance(item, dict) and item.get("clauseId"):
                name = f"{item['clauseId']} - {name}"
            blocks.extend(_sections(item, name, f"{pointer}/{index}", level + 1))
        return blocks
    return [heading, {"kind": "paragraph", "text": str(value), "locator": locator}]


def seed_reference_extractions(directory: Path) -> list[tuple[dict[str, object], DocRole]]:
    extractions = []
    for file_name, doc_type, role in REFERENCE_INPUTS:
        path = directory / file_name
        document = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(document, dict) or document.get("docType") != doc_type:
            raise ValueError(f"{file_name} must contain a {doc_type} input document.")
        blocks = _sections(document, doc_type, "")
        extractions.append(({
            "file_name": f"nordmarsch-seed-data/{file_name}",
            "content": "\n".join(str(block.get("text", "")) for block in blocks),
            "blocks": blocks, "umr": document.get("umr", ""),
        }, role))
    return extractions
