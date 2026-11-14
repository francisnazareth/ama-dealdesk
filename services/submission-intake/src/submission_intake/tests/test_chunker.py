import io
import json
from pathlib import Path
from unittest.mock import Mock

import pytest
from openpyxl import Workbook

from archive import InMemoryDocument
from chunker import Chunker
from document_intelligence import DocumentExtractor


SAMPLES = Path(__file__).resolve().parents[5] / "sample-documents" / "nordmarsch-inputs"
FILES = {
    "slip": "Weserstein Agri 2027 - Broker Slip.docx",
    "exposure_schedule": "Weserstein Agri 2027 - Exposure Schedule.xlsx",
    "cat_loss_triangles": "Weserstein Agri 2027 - Cat Loss Triangles.xlsx",
    "cat_model_outputs": "Weserstein Agri 2027 - Cat Model Outputs.xlsx",
    "survey": "NMA-007 Risk Survey Report - Feed Mill Emmerich.docx",
}


@pytest.fixture(scope="module")
def extracted() -> dict[str, dict[str, object]]:
    extractor = DocumentExtractor.__new__(DocumentExtractor)
    extractor._client = Mock()
    result = {
        role: extractor.extract(InMemoryDocument(
            file_name=name, content_type="application/octet-stream",
            content=(SAMPLES / name).read_bytes(),
        ))
        for role, name in FILES.items()
    }
    extractor._client.begin_analyze_document.assert_not_called()
    # Exercise the real extraction artifact serialization boundary.
    return json.loads(json.dumps(result))


@pytest.fixture(scope="module")
def chunker() -> Chunker:
    return Chunker()


def test_slip_preserves_hours_reinstatements_and_library_references(extracted: dict, chunker: Chunker) -> None:
    chunks = chunker.chunk(extracted["slip"], submission_id="SUB-TEST", doc_role="slip")
    hours = next(chunk for chunk in chunks if "168 consecutive hours for flood" in chunk.content)
    assert "Section 1: Risk Details" in hours.section
    assert "Hours clause" in hours.content
    assert "72 consecutive hours for windstorm" in hours.content
    assert "row" in hours.locator and "table" in hours.locator
    assert any("One full reinstatement per layer at 100% additional premium" in chunk.content for chunk in chunks)
    sanctions = next(chunk for chunk in chunks if "Sanctions limitation and exclusion clause" in chunk.content)
    assert "CL-REG-001" in sanctions.content
    assert "Section 3: Conditions and Clauses" in sanctions.section
    assert "CL-GEN-003" not in sanctions.content
    layers = [
        chunk for chunk in chunks
        if ", row " in chunk.locator and chunk.content.split("\n\n")[-1].startswith("Layer ")
    ]
    assert len(layers) == 4
    assert "Limit 90.0" in layers[3].content
    assert "Excess of 120.0" in layers[3].content
    assert "Deposit premium 2.52" in layers[3].content


@pytest.mark.parametrize("role", list(FILES))
def test_real_demo_roles_have_chunks_and_reproducible_ids(role: str, extracted: dict, chunker: Chunker) -> None:
    chunks = chunker.chunk(extracted[role], submission_id="SUB-TEST", doc_role=role, umr="B9999MRB2701401")
    repeated = chunker.chunk(extracted[role], submission_id="SUB-TEST", doc_role=role, umr="B9999MRB2701401")
    other = chunker.chunk(extracted[role], submission_id="SUB-OTHER", doc_role=role)
    assert chunks
    assert chunks == repeated
    assert not {chunk.id for chunk in chunks} & {chunk.id for chunk in other}
    assert len({chunk.id for chunk in chunks}) == len(chunks)
    assert [chunk.chunk_index for chunk in chunks] == list(range(len(chunks)))
    assert all(
        chunk.file_name == FILES[role] and chunk.doc_role == role
        and chunk.submission_id == "SUB-TEST" and not chunk.is_reference
        and chunk.section and chunk.locator and 0 < chunk.token_count <= 500
        and chunk.umr == "B9999MRB2701401"
        for chunk in chunks
    )


def test_spreadsheet_percentages_and_sheet_row_citations(extracted: dict, chunker: Chunker) -> None:
    chunks = chunker.chunk(extracted["exposure_schedule"], submission_id="SUB-TEST", doc_role="exposure_schedule")
    nrw = next(chunk for chunk in chunks if chunk.section == "TIV by State" and "North Rhine-Westphalia:" in chunk.content)
    assert "12,400" in nrw.content and "13,500" in nrw.content
    assert "Change +8.9%" in nrw.content
    assert nrw.locator == "sheet TIV by State, row 5"
    assert "EUR millions" in nrw.content
    summary = next(chunk for chunk in chunks if chunk.locator == "sheet TIV by State")
    assert "Columns:" in summary.content and "TIV 2027 (estimated)" in summary.content
    assert "0.088709677" not in nrw.content
    # The existing agent input retains raw cached numeric text unchanged.
    assert "0.088709677" in extracted["exposure_schedule"]["content"]


def test_workbook_limits_table_rows_to_200(chunker: Chunker) -> None:
    book = Workbook()
    sheet = book.active
    sheet.title = "State growth"
    sheet.append(["State growth (EUR millions)"])
    sheet.append(["State", "TIV", "Change"])
    for index in range(220):
        sheet.append([f"State {index}", index + 100, 0.089])
        sheet.cell(sheet.max_row, 3).number_format = "0.0%"
    source = io.BytesIO()
    book.save(source)
    extractor = DocumentExtractor.__new__(DocumentExtractor)
    extractor._client = Mock()
    extraction = extractor.extract(InMemoryDocument("growth.xlsx", "application/octet-stream", source.getvalue()))
    chunks = chunker.chunk(extraction, submission_id="SUB-TEST", doc_role="exposure_schedule")
    assert len([chunk for chunk in chunks if ", row " in chunk.locator]) == 200
    assert any("State 199:" in chunk.content for chunk in chunks)
    assert not any("State 200:" in chunk.content for chunk in chunks)


def test_sparse_rows_also_obey_the_sheet_limit(chunker: Chunker) -> None:
    chunks = chunker.chunk({
        "file_name": "sparse.xlsx", "content": "Extracted years",
        "blocks": [{
            "kind": "sheet", "text": "Years", "locator": "sheet Years",
            "rows": [["Accident year", "Incurred"]] + [[str(year)] for year in range(1800, 2020)],
            "row_indices": list(range(1, 222)),
        }],
    }, submission_id="SUB-TEST", doc_role="cat_loss_triangles")
    assert len([chunk for chunk in chunks if ", row " in chunk.locator]) == 200


@pytest.mark.parametrize("role", ["survey", "supporting", "guideline"])
def test_survey_and_narrative_roles_keep_heading_paths_and_markdown_tables(role: str, extracted: dict, chunker: Chunker) -> None:
    chunks = chunker.chunk(extracted["survey"], submission_id="SUB-TEST", doc_role=role)
    natcat = next(chunk for chunk in chunks if chunk.section == "Natural catastrophe findings" and "| " in chunk.content)
    assert "River flood" in natcat.content
    assert "| ---" in natcat.content
    assert natcat.locator.startswith("table ")
    assert any(chunk.section == "Recommendations" for chunk in chunks)


@pytest.mark.parametrize("role", ["clause_library", "prior_treaty", "guideline"])
def test_reference_roles_are_explicit_and_carry_the_reference_partition(role: str, extracted: dict, chunker: Chunker) -> None:
    chunks = chunker.chunk(
        extracted["slip"], submission_id="reference", is_reference=True, doc_role=role,
    )
    assert chunks
    assert all(chunk.submission_id == "reference" and chunk.is_reference and chunk.doc_role == role for chunk in chunks)
    with pytest.raises(ValueError, match="Reference chunks"):
        chunker.chunk(extracted["slip"], submission_id="reference", doc_role=role)


def test_email_is_cleaned_without_waiting_for_document_extraction(chunker: Chunker) -> None:
    chunks = chunker.chunk_email(
        submission_id="SUB-TEST", subject="Weserstein 2027 renewal",
        body="<html><head><style>invisible-style</style></head><body>"
        "<p>Demo renewal submission. Please review the attachments.</p>"
        "<p>Kind regards,<br>Broker signature<img src='cid:signature'></p>"
        "<p>This email and any attachments are confidential.</p></body></html>",
    )
    assert len(chunks) == 1
    assert chunks[0].doc_role == "email"
    assert "Subject: Weserstein 2027 renewal" in chunks[0].content
    assert "Please review the attachments." in chunks[0].content
    assert "signature" not in chunks[0].content
    assert "confidential" not in chunks[0].content
    assert "invisible-style" not in chunks[0].content
    assert "<" not in chunks[0].content


def test_pdf_extracted_markdown_keeps_pages_headings_and_tables(chunker: Chunker) -> None:
    chunks = chunker.chunk({
        "file_name": "survey.pdf",
        "content": '<!-- PageNumber="2" -->\n# Survey\n## Flood risk\n'
        "Elevation and flood protection are under review.\n\n"
        "<table><tr><th>Peril</th><th>Finding</th></tr>"
        "<tr><td>Flood</td><td>Barriers required</td></tr></table>\n"
        "![inline signature](data:image/png;base64,not-indexed)",
    }, submission_id="SUB-TEST", doc_role="survey")
    assert all(chunk.section == "Survey > Flood risk" for chunk in chunks)
    table = next(chunk for chunk in chunks if "| Flood |" in chunk.content)
    assert "page 2" in table.locator
    assert "| Peril | Finding |" in table.content
    assert not any("not-indexed" in chunk.content or "inline signature" in chunk.content for chunk in chunks)


def test_long_sections_are_balanced_bounded_and_only_overlap_when_split(chunker: Chunker) -> None:
    long = " ".join(f"Sentence {index}: review the flood clause and its terms." for index in range(130))
    chunks = chunker.chunk({
        "file_name": "guideline.pdf", "content": "# Flood\n" + long + "\n# Wind\nA short wind clause.",
    }, submission_id="SUB-TEST", doc_role="guideline")
    flood = [chunk for chunk in chunks if chunk.section == "Flood"]
    wind = [chunk for chunk in chunks if chunk.section == "Wind"]
    assert len(flood) > 1 and len(wind) == 1
    assert all(150 <= chunk.token_count <= 500 for chunk in flood)
    assert wind[0].content == "Wind\n\nA short wind clause."
    combined = " ".join(chunk.content for chunk in flood)
    for index in range(130):
        assert f"Sentence {index}:" in combined
    for previous, following in zip(flood, flood[1:]):
        # The common span is the previous chunk's 10% tail (up to whitespace tokenization).
        previous_tokens = chunker._encoding.encode(previous.content.split("\n\n", 1)[1])
        overlap_tokens = max(1, len(previous_tokens) // 10 - 2)
        tail = chunker._encoding.decode(previous_tokens[-overlap_tokens:]).strip()
        assert tail in following.content


def test_unicode_splits_keep_the_original_code_points(chunker: Chunker) -> None:
    source = "# Reference\n" + " ".join(f"Z\u00fcrich \u6d2a\u6c34 {index}" for index in range(500))
    chunks = chunker.chunk({"file_name": "unicode.pdf", "content": source}, submission_id="SUB-TEST", doc_role="guideline")
    assert len(chunks) > 1
    assert all("\ufffd" not in chunk.content and chunk.token_count <= 500 for chunk in chunks)
    assert all("Z\u00fcrich" in chunk.content for chunk in chunks)


def test_empty_text_inline_images_and_invalid_metadata(chunker: Chunker, extracted: dict) -> None:
    assert chunker.chunk({"file_name": "empty.docx", "content": " \n\t "}, submission_id="SUB-TEST", doc_role="supporting") == []
    assert chunker.chunk(extracted["slip"], submission_id="SUB-TEST", doc_role="slip", is_inline=True) == []
    assert chunker.chunk_email(submission_id="SUB-TEST", subject="", body="<img src='cid:image'>") == []
    assert len(chunker.chunk_email(submission_id="SUB-TEST", subject="Renewal", body="")) == 1
    with pytest.raises(ValueError, match="Invalid extracted table row locators"):
        chunker.chunk({
            "file_name": "bad.docx", "content": "source",
            "blocks": [{"kind": "table", "rows": [["Item", "Wording"]], "row_indices": []}],
        }, submission_id="SUB-TEST", doc_role="slip")
