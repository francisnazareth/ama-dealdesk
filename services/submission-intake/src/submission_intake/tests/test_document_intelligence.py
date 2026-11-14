import io
import unittest
import zipfile
from unittest.mock import Mock

from openpyxl import Workbook

from archive import InMemoryDocument, RejectedSubmissionError
from document_intelligence import DocumentExtractor


def word_package(body: str, extra_parts: dict[str, str] | None = None) -> bytes:
    content = io.BytesIO()
    with zipfile.ZipFile(content, "w") as package:
        package.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/'
            f'wordprocessingml/2006/main"><w:body>{body}</w:body></w:document>',
        )
        for name, xml in (extra_parts or {}).items():
            package.writestr(name, xml)
    return content.getvalue()


class DocumentExtractorTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = Mock()
        self.extractor = DocumentExtractor.__new__(DocumentExtractor)
        self.extractor._client = self.client

    def test_reads_xlsx_values_without_calling_document_intelligence(self) -> None:
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "TIV by State"
        sheet.append(["State", "2027 TIV", "Change"])
        sheet.append(["Bavaria", 78_400_000_000, 0.143])
        sheet["C2"].number_format = "0.0%"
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
        self.assertEqual(result["blocks"][0]["rows"][1][-1], "14.3%")
        self.assertEqual(result["blocks"][0]["row_indices"], [1, 2])
        client.begin_analyze_document.assert_not_called()

    def test_reads_word_paragraphs_tables_and_content_controls_in_order(self) -> None:
        result = self.extractor.extract(InMemoryDocument(
            file_name="Broker Slip.DOCX",
            content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            content=word_package(
                "<w:p><w:r><w:t>Before</w:t><w:tab/><w:t>review</w:t>"
                "<w:br/><w:t>Renewal</w:t></w:r></w:p>"
                "<w:tbl><w:tr>"
                "<w:tc><w:p><w:r><w:t>Layer</w:t></w:r></w:p></w:tc>"
                "<w:tc><w:p><w:r><w:t>Limit</w:t></w:r></w:p></w:tc></w:tr>"
                "<w:tr><w:tc><w:p><w:r><w:t>EUR</w:t></w:r></w:p></w:tc>"
                "<w:tc><w:p><w:r><w:t>41200000</w:t></w:r></w:p></w:tc>"
                "</w:tr></w:tbl>"
                "<w:sdt><w:sdtContent><w:p><w:r><w:t>After table</w:t>"
                "</w:r></w:p></w:sdtContent></w:sdt>",
            ),
        ))
        text = result["content"]
        self.assertIn("Before\treview\nRenewal", text)
        self.assertIn("Layer\tLimit\nEUR\t41200000", text)
        self.assertLess(text.index("Before"), text.index("Layer"))
        self.assertLess(text.index("Layer"), text.index("After table"))
        self.assertEqual(result["page_count"], 0)
        self.assertEqual(result["extraction_method"], "openxml_document")
        table = next(block for block in result["blocks"] if block["kind"] == "table")
        self.assertEqual(table["rows"], [["Layer", "Limit"], ["EUR", "41200000"]])
        self.assertEqual(table["row_indices"], [1, 2])
        self.client.begin_analyze_document.assert_not_called()

    def test_reads_word_headers_footers_and_notes(self) -> None:
        namespace = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        result = self.extractor.extract(InMemoryDocument(
            file_name="slip.docx", content_type="application/octet-stream",
            content=word_package(
                "<w:p><w:r><w:t>Contract</w:t></w:r></w:p>",
                {
                    f"word/{part}.xml":
                    f'<w:{tag} xmlns:w="{namespace}"><w:p><w:r><w:t>'
                    f"{text}</w:t></w:r></w:p></w:{tag}>"
                    for part, tag, text in [
                        ("header1", "hdr", "Broker reference"),
                        ("footer1", "ftr", "Confidential"),
                        ("footnotes", "footnotes", "Clause note"),
                    ]
                },
            ),
        ))
        for text in ["Contract", "Broker reference", "Confidential", "Clause note"]:
            self.assertIn(text, result["content"])
        self.client.begin_analyze_document.assert_not_called()

    def test_rejects_corrupt_or_textless_word_without_service_fallback(self) -> None:
        for content, message in [
            (b"not a ZIP", "not a readable"),
            (word_package("<w:p>"), "not a readable"),
            (word_package("<w:p><w:r><w:drawing/></w:r></w:p>"), "no readable Word text"),
        ]:
            with self.subTest(message=message):
                with self.assertRaisesRegex(RejectedSubmissionError, message):
                    self.extractor.extract(InMemoryDocument(
                        file_name="invalid.docx", content_type="application/octet-stream",
                        content=content,
                    ))
        self.client.begin_analyze_document.assert_not_called()

    def test_pdf_and_scanned_images_still_use_document_intelligence(self) -> None:
        self.client.begin_analyze_document.return_value.result.return_value = Mock(
            content="Recognized text", pages=[Mock()],
        )
        for extension in [".pdf", ".png", ".jpg", ".tiff"]:
            with self.subTest(extension=extension):
                self.client.begin_analyze_document.reset_mock()
                result = self.extractor.extract(InMemoryDocument(
                    file_name=f"scan{extension}", content_type="application/octet-stream",
                    content=b"scanned document",
                ))
                self.assertEqual(result["content"], "Recognized text")
                self.assertEqual(result["extraction_method"], "azure_document_intelligence")
                self.client.begin_analyze_document.assert_called_once()


if __name__ == "__main__":
    unittest.main()
