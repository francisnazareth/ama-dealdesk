import csv
import io
from datetime import date, datetime
from pathlib import PurePosixPath

from azure.ai.documentintelligence import DocumentIntelligenceClient
from azure.ai.documentintelligence.models import DocumentContentFormat
from azure.identity import DefaultAzureCredential
from openpyxl import load_workbook
import xlrd

from archive import InMemoryDocument


class DocumentExtractor:
    def __init__(
        self,
        endpoint: str,
        credential: DefaultAzureCredential,
    ) -> None:
        self._client = DocumentIntelligenceClient(
            endpoint=endpoint,
            credential=credential,
        )

    def extract(self, document: InMemoryDocument) -> dict[str, object]:
        extension = PurePosixPath(document.file_name).suffix.lower()
        if extension == ".xlsx":
            return self._extract_xlsx(document)
        if extension == ".xls":
            return self._extract_xls(document)
        if extension == ".csv":
            return self._extract_csv(document)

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
            sections = [
                _render_rows(
                    worksheet.title,
                    ([cell.value for cell in row] for row in worksheet.iter_rows()),
                )
                for worksheet in workbook.worksheets
            ]
        finally:
            workbook.close()
        return _spreadsheet_result(document, sections)

    def _extract_xls(self, document: InMemoryDocument) -> dict[str, object]:
        workbook = xlrd.open_workbook(file_contents=document.content)
        sections = []
        for sheet in workbook.sheets():
            rows = (
                [
                    _xls_value(sheet.cell(row_index, column_index), workbook.datemode)
                    for column_index in range(sheet.ncols)
                ]
                for row_index in range(sheet.nrows)
            )
            sections.append(_render_rows(sheet.name, rows))
        return _spreadsheet_result(document, sections)

    def _extract_csv(self, document: InMemoryDocument) -> dict[str, object]:
        try:
            text = document.content.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = document.content.decode("windows-1252")
        return _spreadsheet_result(
            document,
            [_render_rows("CSV", csv.reader(io.StringIO(text)))],
        )


def _spreadsheet_result(
    document: InMemoryDocument,
    sections: list[str],
) -> dict[str, object]:
    return {
        "file_name": document.file_name,
        "content_type": document.content_type,
        "page_count": len(sections),
        "content": "\n\n".join(section for section in sections if section),
        "extraction_method": "spreadsheet_cached_values",
    }


def _render_rows(name: str, rows: object) -> str:
    lines = [f"## Sheet: {name}"]
    for row in rows:
        values = list(row)
        while values and values[-1] is None:
            values.pop()
        if values:
            lines.append("\t".join(_display_value(value) for value in values))
    return "\n".join(lines)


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
