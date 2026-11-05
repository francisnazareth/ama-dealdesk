import io
import unittest
from unittest.mock import Mock

from openpyxl import Workbook

from archive import InMemoryDocument
from document_intelligence import DocumentExtractor


class DocumentExtractorTests(unittest.TestCase):
    def test_reads_xlsx_values_without_calling_document_intelligence(self) -> None:
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "TIV by State"
        sheet.append(["State", "2027 TIV", "Change"])
        sheet.append(["Bavaria", 78_400_000_000, 0.143])
        content = io.BytesIO()
        workbook.save(content)
        client = Mock()
        extractor = DocumentExtractor.__new__(DocumentExtractor)
        extractor._client = client

        result = extractor.extract(
            InMemoryDocument(
                file_name="exposure.xlsx",
                content_type=(
                    "application/vnd.openxmlformats-officedocument."
                    "spreadsheetml.sheet"
                ),
                content=content.getvalue(),
            )
        )

        self.assertEqual(result["extraction_method"], "spreadsheet_cached_values")
        self.assertIn("Bavaria\t78400000000\t0.143", result["content"])
        client.begin_analyze_document.assert_not_called()


if __name__ == "__main__":
    unittest.main()
