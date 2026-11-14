import json
from pathlib import Path

import pytest

from chunker import Chunker
from reference_corpus import REFERENCE_INPUTS, seed_reference_extractions


SEED = Path(__file__).resolve().parents[5] / "sample-documents" / "nordmarsch-inputs" / "nordmarsch-seed-data"


def test_canonical_references_are_input_only_cited_and_repeatable():
    extractions = seed_reference_extractions(SEED)
    chunks = [chunk for extraction, role in extractions for chunk in Chunker().chunk(
        extraction, submission_id="reference", doc_role=role, is_reference=True,
    )]
    assert {chunk.doc_role for chunk in chunks} == {"prior_treaty", "clause_library", "guideline"}
    assert all(chunk.submission_id == "reference" and chunk.is_reference and chunk.locator for chunk in chunks)
    assert all(chunk.token_count <= 500 for chunk in chunks)
    assert {chunk.file_name.split("/")[-1] for chunk in chunks} == {row[0] for row in REFERENCE_INPUTS}
    assert all("expected" not in chunk.file_name for chunk in chunks)
    sanctions = next(chunk for chunk in chunks if "CL-REG-001 - " in chunk.section)
    assert sanctions.locator.startswith("/clauses/")
    assert "sanctions" in sanctions.content.lower()
    assert any("18 December 2026" in chunk.content for chunk in chunks if chunk.doc_role == "guideline")
    repeated = [chunk for extraction, role in seed_reference_extractions(SEED) for chunk in Chunker().chunk(
        extraction, submission_id="reference", doc_role=role, is_reference=True,
    )]
    assert repeated == chunks


def test_wrong_reference_types_fail_instead_of_indexing_an_expected_output(tmp_path):
    (tmp_path / REFERENCE_INPUTS[0][0]).write_text(json.dumps({"docType": "TestExpectations"}))
    with pytest.raises(ValueError, match="BoundTreatyTerms"):
        seed_reference_extractions(tmp_path)
