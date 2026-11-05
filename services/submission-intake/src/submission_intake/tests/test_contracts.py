import json
import unittest

from pydantic import ValidationError

from contracts import (
    BlobReference,
    IntakeAgentAnalysis,
    SubmissionIntakeRequest,
    TreatyFieldProvenance,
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

    def test_validates_field_level_extraction_provenance(self) -> None:
        provenance = TreatyFieldProvenance(
            source_locator="Section 1: Risk Details",
            extracted_text="12 months at 1 January 2027",
            confidence=0.97,
            conflict=False,
        )

        self.assertEqual(provenance.source_locator, "Section 1: Risk Details")
        self.assertEqual(provenance.confidence, 0.97)

        with self.assertRaises(ValidationError):
            TreatyFieldProvenance(
                source_locator="Section 1",
                extracted_text="Unsupported",
                confidence=1.1,
            )

    def test_validates_severity_ranked_cross_document_analysis(self) -> None:
        analysis = IntakeAgentAnalysis.model_validate(
            {
                "batch_id": "batch-1",
                "treaty_id": "treaty-1",
                "documents": [
                    {
                        "file_name": "schedule.xlsx",
                        "document_type": "exposure_schedule",
                        "summary": "Exposure schedule",
                        "confidence": 0.99,
                        "facts": ["TIV EUR 434,000m"],
                        "issues": [
                            {
                                "severity": "critical",
                                "message": "Bavaria TIV increased 14.3%",
                                "category": "threshold",
                                "evidence_refs": ["schedule-ref"],
                            }
                        ],
                        "extracted": None,
                        "field_provenance": None,
                        "missing_fields": [],
                        "evidence_refs": ["schedule-ref"],
                    }
                ],
                "cross_document_checks": [
                    {
                        "check_type": "modelled_values",
                        "status": "warning",
                        "message": "Model B covers EUR 2,200m less",
                        "affected_files": ["schedule.xlsx", "model.xlsx"],
                        "evidence_refs": ["schedule-ref", "model-ref"],
                    }
                ],
                "bundle_complete": False,
                "missing_documents": ["Underwriting guidelines statement"],
                "contradictions": [],
                "needs_human_review": True,
                "review_reasons": ["Material exposure movement"],
                "confidence": 0.98,
                "agent_name": "Atlas Submission Intake Agent",
                "agent_version": "intake-2.0",
                "model_deployment": "gpt-6.1-sol",
                "contract_version": "1.0",
            }
        )

        self.assertEqual(analysis.documents[0].issues[0].severity, "critical")
        self.assertEqual(
            analysis.cross_document_checks[0].check_type,
            "modelled_values",
        )


if __name__ == "__main__":
    unittest.main()
