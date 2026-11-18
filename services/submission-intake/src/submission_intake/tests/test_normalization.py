import io
import unittest
import zipfile
from copy import deepcopy
from xml.etree import ElementTree
from openpyxl import load_workbook

from archive import InMemoryDocument
from normalization import (
    normalize_cat_model_results,
    normalize_exposure,
    normalize_lob,
    normalize_loss_history,
    normalize_region,
    normalize_treaty_terms,
)
from test_contract_validation import demo_documents


def demo_document(name_fragment: str) -> InMemoryDocument:
    return next(document for document in demo_documents() if name_fragment in document.file_name)


class NormalizationTests(unittest.TestCase):
    def test_normalizes_demo_exposure_without_fabricating_locations(self) -> None:
        exposure = normalize_exposure(
            demo_document("Exposure Schedule"),
            submission_id="SUB-DEMO",
        )

        self.assertEqual(exposure["schemaVersion"], "1.6.0")
        self.assertEqual(exposure["granularity"], "aggregate_region")
        self.assertEqual(exposure["currency"], "EUR")
        self.assertEqual(exposure["unitMultiplier"], 1_000_000)
        self.assertEqual(exposure["totals"]["tivTotal"], 65_200_000_000)
        self.assertTrue(exposure["totals"]["reconciledToSourceTotal"])
        self.assertEqual(exposure["totals"]["reconciliationDelta"], 0)
        self.assertTrue(
            all("latitude" not in record for record in exposure["records"])
        )

        document = demo_document("Exposure Schedule")
        workbook = load_workbook(io.BytesIO(document.content), data_only=True)
        workbook["TIV by State and LoB"]["A4"] = "Bavaria"
        workbook["TIV by State and LoB"]["B4"] = "Agricultural (acquired, unsplit)"
        content = io.BytesIO()
        workbook.save(content)
        workbook.close()
        acquired_exposure = normalize_exposure(
            InMemoryDocument(
                file_name=document.file_name,
                content_type=document.content_type,
                content=content.getvalue(),
            ),
            submission_id="SUB-ACQUIRED",
        )
        acquired = next(
            record
            for record in acquired_exposure["records"]
            if record["region"]["code"] == "DE-BY"
            and record["dataStatus"] == "missing_split"
        )
        self.assertEqual(acquired["lineOfBusiness"], "agricultural")
        self.assertEqual(acquired["tivTotal"], 9_050_000_000)
        self.assertTrue(
            any(
                issue["id"] == "acquired-agricultural-missing-split"
                and issue["severity"] == "warning"
                and not issue["blocking"]
                for issue in acquired_exposure["dataQuality"]["issues"]
            )
        )

    def test_normalizes_region_variants_and_lob(self) -> None:
        self.assertEqual(
            normalize_region("Baden-Wuerttemberg"),
            ("Baden-Württemberg", "DE-BW"),
        )
        self.assertEqual(
            normalize_region("Baden-Württemberg"),
            ("Baden-Württemberg", "DE-BW"),
        )
        self.assertEqual(
            normalize_lob("Agricultural (acquired, unsplit)"),
            ("agricultural", True),
        )

    def test_normalizes_treaty_terms(self) -> None:
        terms = normalize_treaty_terms(
            demo_document("Broker Slip"),
            submission_id="SUB-DEMO",
        )

        self.assertEqual(len(terms["layers"]), 4)
        self.assertEqual(terms["layers"][0]["limit"], 15_000_000)
        self.assertEqual(terms["layers"][3]["attachment"], 120_000_000)
        self.assertEqual(terms["depositPremium"], 14_520_000)
        self.assertIn("CL-CAT-007", terms["clauseRefs"])

    def test_normalizes_loss_history(self) -> None:
        loss_history = normalize_loss_history(
            demo_document("Loss Triangles"),
            submission_id="SUB-DEMO",
        )

        self.assertEqual(loss_history["missingYears"], [2020])
        self.assertEqual(loss_history["valuationDate"], "2025-12-31")
        self.assertEqual(
            loss_history["triangles"]["incurred"]["accidentYears"][0],
            2016,
        )
        self.assertTrue(
            any(event["name"] == "Flood Bernd" for event in loss_history["events"])
        )

    def test_layer_provenance_supports_more_than_four_arbitrarily_named_layers(self) -> None:
        document = demo_document("Broker Slip")
        namespace = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
        output = io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(document.content)) as source, zipfile.ZipFile(output, "w") as target:
            root = ElementTree.fromstring(source.read("word/document.xml"))
            table = root.findall(".//w:tbl", namespace)[2]
            total = table.findall("w:tr", namespace)[-1]
            row = deepcopy(table.findall("w:tr", namespace)[-2])
            row.findall("w:tc", namespace)[0].find(".//w:t", namespace).text = "Flood upper"
            table.insert(list(table).index(total), row)
            for item in source.infolist():
                target.writestr(item, ElementTree.tostring(root) if item.filename == "word/document.xml" else source.read(item.filename))
        terms = normalize_treaty_terms(InMemoryDocument(
            file_name=document.file_name, content_type=document.content_type, content=output.getvalue(),
        ), submission_id="SUB-FIVE-LAYERS")
        self.assertEqual(len(terms["layers"]), 5)
        self.assertEqual(terms["layers"][-1]["name"], "Flood upper")
        self.assertEqual(terms["layers"][-1]["sourceRefs"][0]["locator"], "Table 3, row 6")

    def test_normalizes_cat_model_results(self) -> None:
        model_results = normalize_cat_model_results(
            demo_document("Model Outputs"),
            submission_id="SUB-DEMO",
        )

        self.assertEqual(len(model_results["runs"]), 2)
        self.assertEqual(model_results["runs"][0]["tivModelled"], 65_200_000_000)
        self.assertEqual(model_results["runs"][1]["tivModelled"], 64_380_000_000)
        self.assertEqual(len(model_results["layerLossCost"]), 4)


if __name__ == "__main__":
    unittest.main()
