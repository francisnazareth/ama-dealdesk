import json
import unittest

from pydantic import ValidationError

from contracts import (
    BlobReference,
    SubmissionIntakeRequest,
    parse_submission_intake_request,
)


def blob(file_name: str) -> BlobReference:
    return BlobReference(
        blob_url=f"https://storage.example/{file_name}",
        file_name=file_name,
    )


class ContractTests(unittest.TestCase):
    def test_parses_raw_and_legacy_double_encoded_service_bus_bodies(self) -> None:
        body = {
            "message_type": "submission.intake.request",
            "contract_version": "1.0",
            "batch_id": "batch-1",
            "treaty_id": "treaty-1",
            "correlation_id": "correlation-1",
            "files": [
                {
                    "blob_url": "https://storage.example/slip.pdf",
                    "file_name": "slip.pdf",
                }
            ],
        }
        serialized = json.dumps(body)

        self.assertEqual(
            parse_submission_intake_request(serialized).batch_id,
            "batch-1",
        )
        self.assertEqual(
            parse_submission_intake_request(json.dumps(serialized)).batch_id,
            "batch-1",
        )

    def test_accepts_multiple_files(self) -> None:
        request = SubmissionIntakeRequest(
            message_type="submission.intake.request",
            contract_version="1.0",
            batch_id="batch-1",
            treaty_id="treaty-1",
            correlation_id="correlation-1",
            files=[blob("slip.pdf"), blob("schedule.xlsx")],
        )

        self.assertEqual(len(request.files), 2)
        self.assertIsNone(request.archive)

    def test_accepts_zip_archive(self) -> None:
        request = SubmissionIntakeRequest(
            message_type="submission.intake.request",
            contract_version="1.0",
            batch_id="batch-1",
            treaty_id="treaty-1",
            correlation_id="correlation-1",
            archive=blob("submission.zip"),
        )

        self.assertEqual(request.archive.file_name, "submission.zip")

    def test_rejects_files_and_archive_together(self) -> None:
        with self.assertRaisesRegex(ValidationError, "either files or archive"):
            SubmissionIntakeRequest(
                message_type="submission.intake.request",
                contract_version="1.0",
                batch_id="batch-1",
                treaty_id="treaty-1",
                correlation_id="correlation-1",
                files=[blob("slip.pdf")],
                archive=blob("submission.zip"),
            )

    def test_rejects_unknown_contract_fields(self) -> None:
        with self.assertRaises(ValidationError):
            SubmissionIntakeRequest.model_validate(
                {
                    "message_type": "submission.intake.request",
                    "contract_version": "1.0",
                    "batch_id": "batch-1",
                    "treaty_id": "treaty-1",
                    "correlation_id": "correlation-1",
                    "files": [
                        {
                            "blob_url": "https://storage.example/slip.pdf",
                            "file_name": "slip.pdf",
                        }
                    ],
                    "unexpected": True,
                }
            )


if __name__ == "__main__":
    unittest.main()
