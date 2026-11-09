"""Run with a Python environment containing Pydantic 2: python -m unittest discover -s contracts/tests."""

import importlib
import json
from pathlib import Path
import sys
import unittest

from pydantic import ValidationError


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
REGISTRY = json.loads((ROOT / "versions.json").read_text())
MODELS = {}
DIRECTORIES = [
    ROOT.parent / "sample-documents" / "agravis" / "agravis-seed-data",
    *(ROOT.parent / directory for directory in [
        "exposure-reconstruction-data-seed", "technical-pricing-seed",
        "terms-drafting-seed", "model-governance-seed",
    ]),
]
INPUTS = [
    file for directory in DIRECTORIES for file in sorted(directory.glob("*.json"))
    if file.name[:2] not in {"90", "95", "97", "99"}
]
INPUT_TYPES = {json.loads(file.read_text())["docType"] for file in INPUTS}
for entry in REGISTRY["contracts"].values():
    schema = json.loads((ROOT / entry["schema"]).read_text())
    doc_type = schema.get("properties", {}).get("docType", {}).get("const")
    if doc_type in INPUT_TYPES:
        version = Path(entry["schema"]).parts[1].replace(".", "_")
        module = Path(entry["schema"]).name.replace(".schema.json", "").replace("-", "_")
        MODELS[doc_type] = getattr(
            importlib.import_module(f"generated.python.{version}.{module}"),
            schema["title"],
        )


class GeneratedModelsTest(unittest.TestCase):
    def test_pricing_result_status_models(self):
        model = importlib.import_module(
            "generated.python.v1_7_0.technical_pricing_result"
        ).TechnicalPricingResult
        priced = json.loads(
            (ROOT / "examples" / "v1.2.0" / "technical-pricing-result.json").read_text()
        )
        model.model_validate_json(json.dumps(priced))
        invalid = dict(priced)
        del invalid["programme"]
        with self.assertRaises(ValidationError):
            model.model_validate_json(json.dumps(invalid))
        for status in ["BLOCKED_PRECONDITION", "ERROR"]:
            with self.subTest(status=status):
                result = dict(priced)
                for field in [
                    "development", "eventsUsed", "exposureAdjustments",
                    "flags", "inputRefs", "narrative", "programme",
                    "rateChangeVsPrior", "sensitivities",
                ]:
                    del result[field]
                result.update(
                    status=status, blockedReasons=["Explicit approval required"],
                    layers=[], underwriterDecision=None,
                )
                if status == "ERROR":
                    result["processingErrors"] = result["blockedReasons"]
                else:
                    result["reasons"] = result["blockedReasons"]
                    result["preconditionFailures"] = result["blockedReasons"]
                model.model_validate_json(json.dumps(result))
                result["blockedReasons"] = []
                with self.assertRaises(ValidationError):
                    model.model_validate_json(json.dumps(result))

    def test_all_42_unchanged_sources(self):
        self.assertEqual(len(INPUTS), 42)
        for file in INPUTS:
            with self.subTest(source=str(file)):
                source = file.read_text()
                payload = json.loads(source)
                MODELS[payload["docType"]].model_validate_json(source)

    def test_typed_metadata_and_nested_objects_are_strict(self):
        cases = [
            ("00_treaty_lineage.json", "cedent.division", 1),
            ("20_current_2027_exposure_from_intake.json", "keyAccounts.0.tivTotal", -1),
            ("20_current_2027_exposure_from_intake.json", "keyAccounts.0.locationCount", "690"),
            ("20_current_2027_exposure_from_intake.json", "keyAccounts.0.topSites.0.unknown", True),
            ("22_current_2027_cat_model_results_from_intake.json", "runs.1.businessInterruptionModelled", "false"),
            ("22_current_2027_cat_model_results_from_intake.json", "runs.1.stochasticCatalogueYears", 0),
            ("23_current_2027_loss_history_from_intake.json", "events.0.keyAccountShareIndexed", {"invalid-key": 1}),
            ("23_current_2027_loss_history_from_intake.json", "events.0.keyAccountShareIndexed", {"KA-AGRAVIS": -1}),
            ("23_current_2027_loss_history_from_intake.json", "events.0.keyAccountShareIndexed", {"KA-AGRAVIS": "2m"}),
            ("50_technical_pricing_request.json", "adjustmentsFromExposureReconstruction.vendorBBiGrossUp.modelledTiv", 0),
            ("51_pricing_assumptions.json", "changeLog.0", ""),
            ("51_pricing_assumptions.json", "loadings.minimumRateOnLine", -1),
            ("60_pricing_agent_config.json", "engine.changeLog", "not-an-array"),
            ("70_terms_drafting_request.json", "draftCreatedAt", "tomorrow"),
            ("85_governance_policies.json", "severityToStatus.RED", "OK"),
            ("86_approved_register.json", "llmDeployments.0.approvedFrom", "not-a-date"),
            ("88_governance_agent_config.json", "portfolioMonitoring.0.alertAbove", 2),
        ]
        for filename, field, invalid_value in cases:
            with self.subTest(source=filename, field=field):
                payload = json.loads((DIRECTORIES[0] / filename).read_text())
                parts = field.split(".")
                target = payload
                for part in parts[:-1]:
                    target = target[int(part)] if isinstance(target, list) else target[part]
                if isinstance(target, list):
                    target[int(parts[-1])] = invalid_value
                else:
                    target[parts[-1]] = invalid_value
                with self.assertRaises(ValidationError):
                    MODELS[payload["docType"]].model_validate_json(json.dumps(payload))

    def test_agent_variant_requirements(self):
        for filename, required_field in [
            ("40_agent_config.json", "thresholds"),
            ("60_pricing_agent_config.json", "engine"),
            ("80_terms_drafting_agent_config.json", "document"),
            ("88_governance_agent_config.json", "mode"),
        ]:
            with self.subTest(source=filename):
                payload = json.loads((DIRECTORIES[0] / filename).read_text())
                del payload[required_field]
                with self.assertRaises(ValidationError):
                    MODELS["AgentConfig"].model_validate_json(json.dumps(payload))

    def test_indexed_only_does_not_invent_nominal_loss(self):
        payload = json.loads(
            (DIRECTORIES[0] / "13_prior_2026_loss_history_at_renewal.json").read_text()
        )
        model = MODELS["LossHistory"].model_validate_json(json.dumps(payload))
        for event in model.events:
            self.assertNotIn("grossIncurredNominal", event.model_fields_set)
            self.assertNotIn("grossIncurredNominal", event.model_dump(exclude_unset=True))


if __name__ == "__main__":
    unittest.main()
