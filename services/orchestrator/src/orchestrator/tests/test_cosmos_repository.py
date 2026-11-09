import json
from copy import deepcopy
from pathlib import Path

import pytest

from exposure_reconstruction.repository import (
    CosmosTreatyDataRepository,
    DocumentNotFoundError,
    DocumentValidationError,
    RepositoryError,
    TreatyDataRepository,
)

ROOT = Path(__file__).resolve().parents[5]


class Conflict(Exception):
    status_code = 409


class FakeCosmos:
    def __init__(self, documents=()):
        self.documents = {
            (row["partitionKey"], row["id"]): deepcopy(row) for row in documents
        }
        self.queries = []

    def query_items(self, *, query, parameters, **kwargs):
        params = {row["name"]: row["value"] for row in parameters}
        self.queries.append((query, params, kwargs))
        rows = list(self.documents.values())
        if "@partition" in params:
            assert kwargs["partition_key"] == params["@partition"]
            rows = [row for row in rows if row["partitionKey"] == params["@partition"]]
        if "@wrapper" in params:
            if "c.docType != @wrapper" in query:
                rows = [row for row in rows if row["docType"] != params["@wrapper"]]
            else:
                rows = [row for row in rows if row["docType"] == params["@wrapper"]]
        if "@id" in params:
            rows = [row for row in rows if row["id"] == params["@id"]]
        for param, key in (
            ("@kind", "docType"), ("@original", "partitionKey"),
            ("@version", "version"), ("@lineage", "treatyLineageId"),
        ):
            if param not in params:
                continue
            nested = f"c.document.{key}" in query
            rows = [
                row for row in rows
                if (row.get("document", {}) if nested else row).get(key) == params[param]
            ]
        if "@current" in params:
            rows = [
                row for row in rows
                if "treatyId" not in row["document"]
                or row["document"]["treatyId"] != params["@current"]
            ]
        return deepcopy(rows)

    def create_item(self, *, body):
        key = body["partitionKey"], body["id"]
        if key in self.documents:
            raise Conflict()
        self.documents[key] = deepcopy(body)
        return deepcopy(body)

    def read_item(self, *, item, partition_key):
        return {**deepcopy(self.documents[partition_key, item]), "_etag": "etag"}


def source_documents(scenario="property-rmv"):
    directories = [
        "exposure-reconstruction-data-seed", "technical-pricing-seed", "terms-drafting-seed"
    ]
    return [
        {
            "id": document["id"], "docType": "TreatyReferenceData",
            "partitionKey": scenario, "document": document,
            "validation": {"compatible": True},
        }
        for directory in directories
        for path in (ROOT / directory).glob("*.json")
        if not path.name.startswith(("90_", "95_", "97_"))
        for document in [json.loads(path.read_text(encoding="utf-8"))]
    ]


def repository(container, **kwargs):
    return CosmosTreatyDataRepository(
        scenario_id="property-rmv", container=container, **kwargs,
    )


def test_scoped_reference_and_global_config_versions_do_not_cross_scenarios():
    primary = source_documents()
    alternate = source_documents("agri-agravis")
    for row in alternate:
        if row["document"]["docType"] == "PricingAssumptions":
            row["document"]["approvedBy"] = "Agravis approver"
    container = FakeCosmos(primary + alternate)
    repo = repository(container)
    other = CosmosTreatyDataRepository(scenario_id="agri-agravis", container=container)
    assert isinstance(repo, TreatyDataRepository)
    version = next(
        row["document"]["version"] for row in primary
        if row["document"]["docType"] == "PricingAssumptions"
    )
    assert repo.getPricingAssumptions(version)["approvedBy"] != "Agravis approver"
    assert other.getPricingAssumptions(version)["approvedBy"] == "Agravis approver"
    with pytest.raises(DocumentNotFoundError):
        repo.getPricingAssumptions("missing")
    with pytest.raises(DocumentNotFoundError, match="outside selected"):
        repo.find_by_partition_and_doc_type("other-lineage", "TreatyTerms")
    assert all("@partition" in query for query, _, _ in container.queries)


def test_lineage_resolves_scope_but_unscoped_reads_fail():
    container = FakeCosmos(source_documents())
    repo = CosmosTreatyDataRepository(
        treaty_lineage_id="RMV-PROPCAT-XOL", container=container,
    )
    assert repo.scenario_id == "property-rmv"
    unscoped = CosmosTreatyDataRepository(container=container)
    with pytest.raises(DocumentNotFoundError, match="no default programme"):
        unscoped.getById("config-exposure-reconstruction")
    with pytest.raises(DocumentNotFoundError, match="not in selected lineage"):
        repository(container, treaty_id="WRONG-TREATY")


def test_runtime_precedence_immutable_creates_and_ambiguous_ids():
    container = FakeCosmos(source_documents())
    repo = repository(container)
    original = repo.getById("config-exposure-reconstruction")
    runtime = {**original, "partitionKey": repo.treaty_lineage_id}
    runtime["thresholds"]["exposureDeltaPct"] = 0.3
    assert repo.save(runtime) == repo.save(runtime) == repo.getById(runtime["id"])
    with pytest.raises(RepositoryError, match="overwrite"):
        repo.save({**runtime, "autonomyLevel": "different"})
    container.documents["TR-2027-RMV-001", runtime["id"]] = {
        **runtime, "partitionKey": "TR-2027-RMV-001"
    }
    with pytest.raises(RepositoryError, match="Ambiguous"):
        repo.getById(runtime["id"])


def test_untrusted_compatibility_report_does_not_bypass_domain_validation():
    documents = source_documents()
    prior = next(
        row for row in documents
        if row["document"]["docType"] == "BoundTreatyTerms"
    )
    prior["document"]["unsupportedAgriculturalExtension"] = {"harvest": 2026}
    repo = repository(FakeCosmos(documents))
    with pytest.raises(DocumentValidationError, match="unsupportedAgriculturalExtension"):
        repo.getById(prior["id"])


def test_agravis_sources_validate_without_losing_agricultural_fields():
    directory = ROOT / "sample-documents" / "agravis" / "agravis-seed-data"
    documents = [
        json.loads(path.read_text(encoding="utf-8"))
        for path in sorted(directory.glob("*.json"))
        if int(path.name.split("_", 1)[0]) <= 88
    ]
    assert len(documents) == 21
    container = FakeCosmos([
        {
            "id": document["id"], "docType": "TreatyReferenceData",
            "partitionKey": "agri-agravis", "document": document,
            "validation": {"status": "incompatible", "errors": ["Historical assessment"]},
        }
        for document in documents
    ])
    repo = CosmosTreatyDataRepository(
        scenario_id="agri-agravis", treaty_id="TR-2027-RMV-AGR-001",
        container=container,
    )
    for document in documents:
        repo.validate_document(document)
    assert repo.lineage["cedent"]["division"] == "Agricultural Division"
    exposure = repo.getById("exposure-TR-2026-RMV-AGR-001-bound")
    assert exposure["keyAccounts"]
    prior = repo.getById("losshistory-TR-2026-RMV-AGR-001-at-renewal")
    assert prior["events"][0]["grossIncurredIndexed"] == 20600000
    assert "grossIncurredNominal" not in prior["events"][0]
    with pytest.raises(DocumentValidationError, match="verified live artifacts"):
        repo.getById("exposure-TR-2027-RMV-AGR-001-intake-v2")
    malformed = deepcopy(repo.lineage)
    malformed["cedent"]["division"] = 7
    with pytest.raises(DocumentValidationError, match="division"):
        repo.validate_document(malformed)


def test_no_current_source_financial_or_oracle_fallback():
    repo = repository(FakeCosmos(source_documents()), treaty_id="TR-2027-RMV-001")
    with pytest.raises(DocumentValidationError, match="verified live artifacts"):
        repo.getById("exposure-TR-2027-RMV-001-intake-v1")
    with pytest.raises(DocumentValidationError, match="fixtures"):
        repo.findByPartitionAndDocType("RMV-PROPCAT-XOL", "TestExpectations")
    historical = repo.findByPartitionAndDocType("RMV-PROPCAT-XOL", "LossHistory")
    assert len(historical) == 1
    assert historical[0]["treatyId"] == "TR-2026-RMV-001"
    with pytest.raises(DocumentValidationError, match="fixtures"):
        repo.getById("expected-pricing-result")


def test_binary_is_local_only_and_hash_checked(tmp_path):
    container = FakeCosmos(source_documents())
    repo = repository(container, data_runs_dir=tmp_path)
    before = len(container.documents)
    metadata = {
        "id": "terms-doc-live", "fileName": "draft.docx", "partitionKey": repo.treaty_lineage_id,
    }
    saved = repo.saveDocument(b"docx", metadata)
    assert Path(saved["path"]).read_bytes() == b"docx"
    assert len(container.documents) == before
    with pytest.raises(RepositoryError, match="non-identical binary"):
        repo.saveDocument(b"changed", metadata)


def test_transport_errors_are_not_compatibility_errors():
    container = FakeCosmos(source_documents())
    repo = repository(container)
    document = repo.getById("config-exposure-reconstruction")
    def unavailable(**kwargs):
        raise ConnectionError("network unavailable")
    container.create_item = unavailable
    with pytest.raises(ConnectionError):
        repo.save({**document, "partitionKey": repo.treaty_lineage_id})


def test_real_agravis_source_extensions_are_not_stripped_or_silently_substituted():
    directory = ROOT / "sample-documents" / "agravis" / "agravis-seed-data"
    documents = [
        {
            "id": document["id"], "docType": "TreatyReferenceData",
            "partitionKey": "agri-agravis", "document": document,
            "validation": {"compatible": True},
        }
        for path in directory.glob("*.json")
        if not path.name.startswith(("90_", "95_", "97_", "99_"))
        for document in [json.loads(path.read_text(encoding="utf-8"))]
    ]
    container = FakeCosmos(source_documents() + documents)
    repo = CosmosTreatyDataRepository(
        scenario_id="agri-agravis", container=container,
    )
    assert repo.lineage["cedent"]["division"] == "Agricultural Division"
    expected = next(row["document"] for row in documents if row["id"] == "exposure-TR-2026-RMV-AGR-001-bound")
    assert repo.getById(expected["id"]) == expected
    assert container.queries[-1][1]["@partition"] == "agri-agravis"


def test_cosmos_client_is_singleton_and_uses_supplied_credential(monkeypatch):
    import azure.cosmos
    import exposure_reconstruction.repository as module

    container = FakeCosmos(source_documents())
    credential = object()
    calls = []
    class Client:
        def __init__(self, endpoint, *, credential):
            calls.append((endpoint, credential))
        def get_database_client(self, database):
            assert database == "atlas-dealdesk"
            return self
        def get_container_client(self, name):
            assert name == "treaty-reference-data"
            return container
    monkeypatch.setattr(azure.cosmos, "CosmosClient", Client)
    monkeypatch.setattr(module, "_cosmos_clients", {})
    monkeypatch.setenv("COSMOS_ENDPOINT", "https://cosmos.example")
    monkeypatch.setenv("COSMOS_DATABASE_NAME", "atlas-dealdesk")
    monkeypatch.setenv("COSMOS_REFERENCE_CONTAINER_NAME", "treaty-reference-data")
    for _ in range(2):
        CosmosTreatyDataRepository(
            scenario_id="property-rmv", credential=credential,
        )
    assert calls == [("https://cosmos.example", credential)]
