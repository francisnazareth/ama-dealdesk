import io
import unittest
import zipfile

from archive import RejectedSubmissionError, expand_zip_archive


def create_zip(entries: dict[str, bytes]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in entries.items():
            archive.writestr(name, content)
    return buffer.getvalue()


class ArchiveTests(unittest.TestCase):
    def test_expands_supported_documents(self) -> None:
        archive = create_zip(
            {
                "submission/slip.pdf": b"pdf-content",
                "schedule.xlsx": b"spreadsheet-content",
                "losses.csv": b"year,loss\n2025,100",
                "legacy.xls": b"legacy-spreadsheet-content",
            }
        )

        documents = expand_zip_archive(
            archive,
            max_compressed_bytes=10_000,
            max_expanded_bytes=10_000,
            max_files=10,
        )

        self.assertEqual(
            [document.file_name for document in documents],
            ["slip.pdf", "schedule.xlsx", "losses.csv", "legacy.xls"],
        )

    def test_rejects_path_traversal(self) -> None:
        archive = create_zip({"../slip.pdf": b"pdf-content"})

        with self.assertRaisesRegex(RejectedSubmissionError, "escape"):
            expand_zip_archive(
                archive,
                max_compressed_bytes=10_000,
                max_expanded_bytes=10_000,
                max_files=10,
            )

    def test_rejects_nested_archives(self) -> None:
        archive = create_zip({"nested.zip": b"not-an-archive"})

        with self.assertRaisesRegex(RejectedSubmissionError, "Unsupported"):
            expand_zip_archive(
                archive,
                max_compressed_bytes=10_000,
                max_expanded_bytes=10_000,
                max_files=10,
            )

    def test_rejects_more_than_ten_files(self) -> None:
        archive = create_zip(
            {f"document-{index}.pdf": b"x" for index in range(11)}
        )

        with self.assertRaisesRegex(RejectedSubmissionError, "file-count"):
            expand_zip_archive(
                archive,
                max_compressed_bytes=10_000,
                max_expanded_bytes=10_000,
                max_files=10,
            )

    def test_rejects_expanded_size_over_limit(self) -> None:
        archive = create_zip({"slip.pdf": b"x" * 101})

        with self.assertRaisesRegex(RejectedSubmissionError, "expanded-size"):
            expand_zip_archive(
                archive,
                max_compressed_bytes=10_000,
                max_expanded_bytes=100,
                max_files=10,
            )


if __name__ == "__main__":
    unittest.main()
