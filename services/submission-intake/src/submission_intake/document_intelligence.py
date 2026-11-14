import csv
import io
import re
import zipfile
from collections.abc import Iterable, Sequence
from datetime import date, datetime
from pathlib import PurePosixPath
from typing import TypedDict
from xml.etree import ElementTree

from azure.ai.documentintelligence import DocumentIntelligenceClient
from azure.ai.documentintelligence.models import DocumentContentFormat
from azure.identity import DefaultAzureCredential
from openpyxl import load_workbook
import xlrd

from archive import InMemoryDocument, RejectedSubmissionError


class ExtractedBlock(TypedDict, total=False):
    kind: str
    text: str
    level: int
    locator: str
    rows: list[list[str]]
    row_indices: list[int]


class DocumentExtractor:
    def __init__(
        self,
        endpoint: str | None,
        credential: DefaultAzureCredential,
    ) -> None:
        self._client = DocumentIntelligenceClient(
            endpoint=endpoint,
            credential=credential,
        ) if endpoint else None

    def extract(self, document: InMemoryDocument) -> dict[str, object]:
        extension = PurePosixPath(document.file_name).suffix.lower()
        if extension == ".xlsx":
            return self._extract_xlsx(document)
        if extension == ".xls":
            return self._extract_xls(document)
        if extension == ".csv":
            return self._extract_csv(document)
        if extension == ".docx":
            return self._extract_docx(document)

        if self._client is None:
            raise RuntimeError("DOCUMENT_INTELLIGENCE_ENDPOINT is required to read PDFs or scanned images.")
        poller = self._client.begin_analyze_document(
            "prebuilt-layout",
            body=io.BytesIO(document.content),
            content_type=document.content_type,
            output_content_format=DocumentContentFormat.MARKDOWN,
        )
        result = poller.result()
        return {
            "file_name": document.file_name,
            "content_type": document.content_type,
            "page_count": len(result.pages or []),
            "content": result.content or "",
            "extraction_method": "azure_document_intelligence",
        }

    def _extract_xlsx(self, document: InMemoryDocument) -> dict[str, object]:
        workbook = load_workbook(
            io.BytesIO(document.content),
            data_only=True,
            read_only=True,
        )
        try:
            sheets = [
                _sheet_extraction(
                    worksheet.title,
                    (
                        [(cell.value, cell.number_format) for cell in row]
                        for row in worksheet.iter_rows()
                    ),
                )
                for worksheet in workbook.worksheets
            ]
        finally:
            workbook.close()
        return _spreadsheet_result(document, sheets)

    def _extract_xls(self, document: InMemoryDocument) -> dict[str, object]:
        workbook = xlrd.open_workbook(file_contents=document.content, formatting_info=True)
        sections = []
        for sheet in workbook.sheets():
            rows = (
                [
                    (
                        _xls_value(sheet.cell(row_index, column_index), workbook.datemode),
                        workbook.format_map[
                            workbook.xf_list[sheet.cell_xf_index(row_index, column_index)].format_key
                        ].format_str,
                    )
                    for column_index in range(sheet.ncols)
                ]
                for row_index in range(sheet.nrows)
            )
            sections.append(_sheet_extraction(sheet.name, rows))
        return _spreadsheet_result(document, sections)

    def _extract_csv(self, document: InMemoryDocument) -> dict[str, object]:
        try:
            text = document.content.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = document.content.decode("windows-1252")
        return _spreadsheet_result(
            document,
            [_sheet_extraction(
                "CSV",
                ([(value, "General") for value in row] for row in csv.reader(io.StringIO(text))),
            )],
        )

    def _extract_docx(self, document: InMemoryDocument) -> dict[str, object]:
        try:
            with zipfile.ZipFile(io.BytesIO(document.content)) as package:
                root = ElementTree.fromstring(package.read("word/document.xml"))
                body = root.find(f"{_WORD_NAMESPACE}body")
                if body is None:
                    raise RejectedSubmissionError(
                        f"{document.file_name} has no Word document body."
                    )
                sections = [_word_text(body)]
                styles = (
                    ElementTree.fromstring(package.read("word/styles.xml"))
                    if "word/styles.xml" in package.namelist() else None
                )
                blocks = _word_blocks(body, styles)
                for name in sorted(package.namelist()):
                    if re.fullmatch(
                        r"word/(?:header\d+|footer\d+|footnotes|endnotes)\.xml",
                        name,
                    ):
                        text = _word_text(ElementTree.fromstring(package.read(name)))
                        if text:
                            sections.append(f"## {PurePosixPath(name).stem}\n{text}")
                            blocks.append({
                                "kind": "heading", "level": 1,
                                "text": PurePosixPath(name).stem, "locator": name,
                            })
                            blocks.append({"kind": "paragraph", "text": text, "locator": name})
        except (zipfile.BadZipFile, KeyError, ElementTree.ParseError, RuntimeError) as error:
            raise RejectedSubmissionError(
                f"{document.file_name} is not a readable, unencrypted Word document."
            ) from error
        content = "\n\n".join(section for section in sections if section)
        if not content.strip():
            raise RejectedSubmissionError(
                f"{document.file_name} contains no readable Word text. "
                "Upload scanned pages as PDF or images for Document Intelligence."
            )
        return {
            "file_name": document.file_name,
            "content_type": document.content_type,
            # Native OpenXML does not provide authoritative pagination.
            "page_count": 0,
            "content": content,
            "extraction_method": "openxml_document",
            "blocks": blocks,
        }


_WORD_NAMESPACE = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _word_blocks(
    body: ElementTree.Element, styles: ElementTree.Element | None,
) -> list[ExtractedBlock]:
    levels: dict[str, int] = {}
    if styles is not None:
        for style in styles.findall(f"{_WORD_NAMESPACE}style"):
            outline = style.find(f"{_WORD_NAMESPACE}pPr/{_WORD_NAMESPACE}outlineLvl")
            if outline is not None and (raw := outline.get(f"{_WORD_NAMESPACE}val", "")).isdigit() and int(raw) < 9:
                levels[style.get(f"{_WORD_NAMESPACE}styleId", "")] = int(raw) + 1
    blocks: list[ExtractedBlock] = []
    paragraph_index = 0
    table_index = 0

    def visit(element: ElementTree.Element) -> None:
        nonlocal paragraph_index, table_index
        if element.tag == f"{_WORD_NAMESPACE}p":
            paragraph_index += 1
            text = _word_text(element)
            if not text:
                return
            style = element.find(f"{_WORD_NAMESPACE}pPr/{_WORD_NAMESPACE}pStyle")
            style_id = style.get(f"{_WORD_NAMESPACE}val", "") if style is not None else ""
            outline = element.find(f"{_WORD_NAMESPACE}pPr/{_WORD_NAMESPACE}outlineLvl")
            match = re.fullmatch(r"Heading(\d+)", style_id, flags=re.IGNORECASE)
            level = levels.get(style_id, int(match[1]) if match and int(match[1]) <= 9 else 0)
            if outline is not None and (raw := outline.get(f"{_WORD_NAMESPACE}val", "")).isdigit() and int(raw) < 9:
                level = int(raw) + 1
            blocks.append({
                "kind": "heading" if level else "paragraph", "text": text,
                "level": level, "locator": f"paragraph {paragraph_index}",
            })
        elif element.tag == f"{_WORD_NAMESPACE}tbl":
            table_index += 1
            rows = [
                [
                    _word_text(cell).replace("\t", " ").replace("\n", " / ")
                    for cell in row.findall(f"{_WORD_NAMESPACE}tc")
                ]
                for row in element.findall(f"{_WORD_NAMESPACE}tr")
            ]
            blocks.append({
                "kind": "table", "rows": rows, "row_indices": list(range(1, len(rows) + 1)),
                "locator": f"table {table_index}",
            })
            paragraph_index += sum(1 for _ in element.iter(f"{_WORD_NAMESPACE}p"))
        else:
            for child in element:
                visit(child)

    visit(body)
    return blocks


def _word_text(element: ElementTree.Element) -> str:
    if element.tag == f"{_WORD_NAMESPACE}p":
        pieces = []
        for node in element.iter():
            if node.tag == f"{_WORD_NAMESPACE}t":
                pieces.append(node.text or "")
            elif node.tag == f"{_WORD_NAMESPACE}tab":
                pieces.append("\t")
            elif node.tag in {f"{_WORD_NAMESPACE}br", f"{_WORD_NAMESPACE}cr"}:
                pieces.append("\n")
        return "".join(pieces).strip()
    if element.tag == f"{_WORD_NAMESPACE}tbl":
        return "\n".join(
            "\t".join(
                _word_text(cell).replace("\t", " ").replace("\n", " / ")
                for cell in row.findall(f"{_WORD_NAMESPACE}tc")
            )
            for row in element.findall(f"{_WORD_NAMESPACE}tr")
        )
    return "\n\n".join(text for child in element if (text := _word_text(child)))


def _spreadsheet_result(
    document: InMemoryDocument,
    sections: list[tuple[str, ExtractedBlock]],
) -> dict[str, object]:
    return {
        "file_name": document.file_name,
        "content_type": document.content_type,
        "page_count": len(sections),
        "content": "\n\n".join(text for text, _block in sections if text),
        "extraction_method": "spreadsheet_cached_values",
        "blocks": [block for _text, block in sections],
    }


def _sheet_extraction(
    name: str, rows: Iterable[Sequence[tuple[object, str]]],
) -> tuple[str, ExtractedBlock]:
    lines = [f"## Sheet: {name}"]
    extracted_rows = []
    row_indices = []
    for row_index, row in enumerate(rows, 1):
        values = list(row)
        while values and values[-1][0] is None:
            values.pop()
        if values:
            lines.append("\t".join(_display_value(value) for value, _format in values))
            extracted_rows.append([
                _search_display_value(value, number_format) for value, number_format in values
            ])
            row_indices.append(row_index)
    return "\n".join(lines), {
        "kind": "sheet", "text": name, "locator": f"sheet {name}",
        "rows": extracted_rows, "row_indices": row_indices,
    }


def _search_display_value(value: object, number_format: str) -> str:
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "%" in number_format:
            decimals = re.search(r"\.([0#]+)%", number_format)
            precision = len(decimals[1]) if decimals else 0
            return f"{value * 100:.{precision}f}%"
        if "#,##" in number_format:
            decimals = re.search(r"\.([0#]+)", number_format)
            precision = len(decimals[1]) if decimals else 0
            return f"{value:,.{precision}f}"
    return _display_value(value)


def _display_value(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return str(value).replace("\t", " ").replace("\r", " ").replace("\n", " ")


def _xls_value(cell: xlrd.sheet.Cell, datemode: int) -> object:
    if cell.ctype == xlrd.XL_CELL_DATE:
        return xlrd.xldate.xldate_as_datetime(cell.value, datemode)
    return cell.value
