import hashlib
import json
import logging
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace

import pytest
from azure.core.exceptions import ResourceExistsError

import reconstruction_consumer as worker
from test_cosmos_repository import FakeCosmos, ROOT, repository, source_documents
from test_reconstruction_consumer import request_and_envelope


def readable_agravis_case(monkeypatch, tmp_path, *, preload=True, uploaded_support=False, scenario="agravis"):
    import subprocess
    from exposure_reconstruction.live import supporting_evidence_record
    from exposure_reconstruction.repository import CosmosTreatyDataRepository

    intake_path = ROOT / "services" / "submission-intake" / "src" / "submission_intake"
    source = ROOT / "sample-documents" / ("nordmarsch-inputs" if scenario == "nordmarsch" else "agravis")
    script = """
import json, pathlib
from archive import validate_document
from normalization import normalize_documents
from supporting_evidence import normalize_supporting_evidence
source = pathlib.Path(__import__('sys').argv[1])
documents = [validate_document(path.name, path.read_bytes())
             for path in source.iterdir() if path.suffix in {'.docx', '.xlsx', '.csv'}]
if __import__('sys').argv[2] == 'nordmarsch':
    documents += [validate_document(path.name, path.read_bytes())
                  for path in (source.parent / 'nordmarsch-broker-follow-up').glob('*.csv')]
primary = [row for row in documents if row.file_name.endswith('.xlsx') or 'Broker' in row.file_name]
as_of = '2026-12-07' if __import__('sys').argv[2] == 'nordmarsch' else '2026-11-09'
print(json.dumps({
    'artifacts': normalize_documents(primary, submission_id='LIVE-AGR', as_of_date=as_of),
    'evidence': normalize_supporting_evidence(documents, submission_id='agravis-evidence-import', as_of_date=as_of),
}))
"""
    generated = json.loads(subprocess.check_output(
        ["uv", "run", "--project", str(intake_path), "python", "-c", script, str(source), scenario],
        cwd=intake_path, text=True,
    ))
    artifacts, evidence = generated["artifacts"], generated["evidence"]
    treaty_id = "TR-2027-WSV-AGR-001" if scenario == "nordmarsch" else "TR-2027-RMV-AGR-001"
    seed = source / "nordmarsch-seed-data" if scenario == "nordmarsch" else source / "agravis-seed-data"
    # Only prior bound financial history, lineage, and actual configuration are available.
    references = [
        json.loads(path.read_text(encoding="utf-8"))
        for path in seed.glob("*.json")
        if int(path.name.split("_", 1)[0]) in {0, 10, 11, 12, 13, 40}
    ]
    cosmos = FakeCosmos([
        {"id": row["id"], "docType": "TreatyReferenceData",
         "partitionKey": f"agri-{scenario}", "document": row,
         "validation": {"compatible": True}} for row in references
    ])
    repo = CosmosTreatyDataRepository(
        scenario_id=f"agri-{scenario}", treaty_id=treaty_id, container=cosmos,
        data_runs_dir=tmp_path,
    )
    record = supporting_evidence_record(
        evidence, treaty_id=treaty_id, treaty_lineage_id=repo.treaty_lineage_id,
        scenario_id=repo.scenario_id, underwriting_year=2027,
    )
    if preload:
        repo.save(record)
    if uploaded_support:
        artifacts["supportingEvidence"] = {
            **evidence, "submissionId": "LIVE-AGR",
        }
    handoff = {
        "requestId": "READABLE-AGR-REQUEST", "submissionId": "LIVE-AGR",
        "treatyId": treaty_id, "intakeResultId": "INTAKE-AGR", "intakeResultVersion": 1,
        "correlationId": "READABLE-AGR-CORRELATION",
        "requestedAt": "2026-12-07T12:00:00Z" if scenario == "nordmarsch" else "2026-11-09T12:00:00Z",
        "inputs": {
            name: {"sha256": hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()}
            for name, value in artifacts.items()
        },
        "priorYear": {"exposureDatasetId": None},
        "escalationThresholds": {"exposureDeltaPct": 0.1},
        "confidence": {"overall": 1, "byComponent": {"treatyTerms": 1, "exposure": 1, "lossHistory": 1, "catModel": 1}},
        "provenance": {
            "agentName": "submission-intake", "agentVersion": "intake-3.0",
            "modelDeployments": [], "promptVersions": ["submission-intake-v2"],
            "parserVersions": ["deterministic-normalizers-v1.6.0"],
        },
    }
    return repo, handoff, artifacts, record


@pytest.mark.parametrize("preload,uploaded_support", [(False, False), (True, False), (False, True)])
def test_readable_four_primaries_materialize_without_seed_current_financials(
    monkeypatch, tmp_path, preload, uploaded_support,
):
    from exposure_reconstruction.live import materialize_handoff
    from exposure_reconstruction.engine import ExposureReconstructionEngine

    repo, handoff, artifacts, record = readable_agravis_case(
        monkeypatch, tmp_path, preload=preload, uploaded_support=uploaded_support,
    )
    request_id = materialize_handoff(repo, handoff, artifacts)
    request = repo.getById(request_id)
    exposure = repo.getById(request["exposureRef"])
    terms = repo.getById(request["treatyTermsRef"])
    loss = repo.getById(request["lossHistoryRef"])
    assert exposure["totals"]["tivTotal"] == 65_200_000_000
    assert terms["gnpiEstimate"] == 320_000_000
    assert terms["depositPremiumTotal100Pct"] == 14_520_000
    assert terms["broker"]["name"] == "Meridian Re Brokers Ltd"
    assert loss["eventThreshold"] == 10_000_000
    if preload or uploaded_support:
        assert repo.getById(record["id"])["reviewStatus"] == "pending_review"
        assert "submissionId" not in repo.getById(record["id"])
        assert next(row for row in loss["events"] if row["event"] == "Storm Sabine")["grossIncurredIndexed"] == 17_430_000
        assert loss["missingAccidentYears"] == []
        assert any(row["category"] == "future_dated_survey" for row in exposure["dataQuality"]["issues"])
    else:
        assert loss["missingAccidentYears"] == [2020]
    assert exposure["keyAccounts"][0]["topSites"][0]["floodZone"] == "ZUERS 3"
    result = ExposureReconstructionEngine(repo).reconstruct(request_id)
    assert result.document["status"] == "AWAITING_UNDERWRITER_REVIEW"


def test_supporting_evidence_multiple_applicable_versions_are_explicit_conflict(monkeypatch, tmp_path):
    from exposure_reconstruction.live import materialize_handoff
    from exposure_reconstruction.repository import DocumentValidationError

    repo, handoff, artifacts, record = readable_agravis_case(monkeypatch, tmp_path)
    other = deepcopy(record)
    other["id"] = "supporting-evidence-" + "f" * 64
    other["asOfDate"] = "2026-11-10"
    repo.save(other)
    with pytest.raises(DocumentValidationError, match="Conflicting applicable"):
        materialize_handoff(repo, handoff, artifacts)


@pytest.mark.parametrize("preload,uploaded_support", [(False, False), (True, False), (False, True)])
def test_nordmarsch_live_sources_preserve_account_identity_and_followup_conflicts(
    monkeypatch, tmp_path, preload, uploaded_support,
):
    from exposure_reconstruction.live import materialize_handoff
    from exposure_reconstruction.engine import ExposureReconstructionEngine

    repo, handoff, artifacts, record = readable_agravis_case(
        monkeypatch, tmp_path, preload=preload, uploaded_support=uploaded_support, scenario="nordmarsch",
    )
    request = repo.getById(materialize_handoff(repo, handoff, artifacts))
    exposure = repo.getById(request["exposureRef"])
    loss = repo.getById(request["lossHistoryRef"])
    assert exposure["totals"]["tivTotal"] == 65_200_000_000
    account = exposure["keyAccounts"][0]
    assert account["accountId"] == "KA-NORDMARSCH"
    assert account["name"] == "Nordmarsch Agrar eG"
    assert account["topSites"][0]["siteId"] == "NMA-001"
    assert account["topSites"][0]["floodZone"] == "ZUERS 3"
    terms = repo.getById(request["treatyTermsRef"])
    assert terms["schemaVersion"] == "1.8.0"
    assert terms["clauseRefs"] == artifacts["treatyTerms"]["clauseRefs"]
    assert "CL-EXC-021" in terms["clauseRefs"]
    assert all(set(row["keyAccountShareIndexed"]) == {"KA-NORDMARSCH"} for row in loss["events"])
    if preload or uploaded_support:
        sabine = next(row for row in loss["events"] if row["event"] == "Storm Sabine")
        assert sabine["grossIncurredIndexed"] == 17_430_000
        assert sabine["keyAccountShareIndexed"] == {"KA-NORDMARSCH": 1_900_000}
        assert loss["missingAccidentYears"] == []
        assert record["siteGeocodes"][0]["flood_zone_zuers"] == "ZUERS 4"
    else:
        assert loss["missingAccidentYears"] == [2020]
    assert ExposureReconstructionEngine(repo).reconstruct(request["id"]).document["status"] == "AWAITING_UNDERWRITER_REVIEW"


@pytest.mark.parametrize("field,value,message", [
    ("key_account_id", "KA-AGRAVIS", "key account"),
    ("valuation_date", "2024-12-31", "valuation"),
])
def test_nordmarsch_confirmation_rejects_mismatched_account_or_valuation(
    monkeypatch, tmp_path, field, value, message,
):
    from exposure_reconstruction.live import materialize_handoff
    from exposure_reconstruction.repository import DocumentValidationError

    repo, handoff, artifacts, _ = readable_agravis_case(
        monkeypatch, tmp_path, preload=False, uploaded_support=True, scenario="nordmarsch",
    )
    artifacts["supportingEvidence"]["lossConfirmation"]["events"][0][field] = value
    with pytest.raises(DocumentValidationError, match=message):
        materialize_handoff(repo, handoff, artifacts)


class Download:
    def __init__(self, content):
        self.content = content

    def readall(self):
        return self.content


class Blob:
    def __init__(self, container, name):
        self.container, self.name = container, name

    def exists(self):
        return self.name in self.container.data

    def upload_blob(self, content, *, overwrite, **kwargs):
        if self.exists() and not overwrite:
            raise ResourceExistsError("already exists")
        self.container.data[self.name] = content.encode() if isinstance(content, str) else content

    def download_blob(self):
        return Download(self.container.data[self.name])


class Blobs:
    def __init__(self):
        self.data = {}

    def get_blob_client(self, name):
        return Blob(self, name)


def consumer(monkeypatch, cosmos, tmp_path):
    repo = repository(cosmos, treaty_id="TR-2027-RMV-001", data_runs_dir=tmp_path)
    worker_instance = worker.ReconstructionConsumer.__new__(worker.ReconstructionConsumer)
    worker_instance._output = Blobs()
    worker_instance._settings = SimpleNamespace(storage_blob_endpoint="https://storage.example")
    worker_instance._credential = object()
    worker_instance._logger = logging.getLogger("test-cosmos")
    downloads = {}
    calls = []

    def from_blob_url(url, *, credential):
        assert credential is worker_instance._credential
        calls.append(url)
        return SimpleNamespace(
            download_blob=lambda **kwargs: Download(downloads[url]),
        )

    monkeypatch.setenv("DATA_PROVIDER", "cosmos")
    monkeypatch.setattr(worker.BlobClient, "from_blob_url", from_blob_url)
    monkeypatch.setattr(worker, "create_repository", lambda *args, **kwargs: repo)
    return worker_instance, repo, downloads, calls


def normalized_inputs():
    source = {"fileName": "live.xlsx"}
    triangle = {
        "accidentYears": [], "developmentAges": [], "values": [],
        "sourceRef": source, "confidence": 1,
    }
    return {
        "treatyTerms": {
            "schemaName": "treaty-terms", "schemaVersion": "1.0.0",
            "submissionId": "SUB-1", "sourceRefs": [source],
            "layers": [{
                "name": "L1", "limit": 100, "attachment": 100, "rateOnLine": .1,
                "expiringRateOnLine": .1, "reinstatements": "1 at 100%",
                "sourceRefs": [source], "confidence": 1,
            }],
            "period": {
                "start": "2027-01-01", "end": "2027-12-31",
                "basis": "losses_occurring", "confidence": 1,
            },
            "perils": ["windstorm"], "territory": "DE", "hoursClauses": [],
            "currency": "EUR", "gnpiEstimate": 1000, "depositPremium": 10,
            "clauseRefs": [], "confidence": 1,
        },
        "exposure": {
            "schemaName": "canonical-exposure", "schemaVersion": "1.0.0",
            "datasetId": "canonical-exposure-1", "submissionId": "SUB-1",
            "createdAt": "2026-11-05T12:00:00Z",
            "sourceFiles": [{
                "fileId": "file1", "fileName": "live.xlsx", "sha256": "a" * 64,
                "documentType": "exposure_schedule",
            }],
            "granularity": "aggregate_region", "currency": "EUR",
            "unitMultiplier": 1, "asAtDate": "2026-09-30", "inforceBasis": "actual",
            "records": [{
                "recordId": "1", "country": "DE",
                "region": {"name": "Bavaria", "code": "DE-BY"},
                "geocodeQuality": "region", "lineOfBusiness": "commercial",
                "policyCount": 1, "locationCount": 1,
                "tivTotal": 123, "priorPeriodTivTotal": 100, "floodZoneShareHigh": .1,
                "sourceRef": {"fileId": "file1"}, "confidence": 1, "dataStatus": "complete",
            }],
            "totals": {
                "tivTotal": 123, "priorTivTotal": 100,
                "byRegion": [], "byLineOfBusiness": [],
                "reconciledToSourceTotal": True, "reconciliationDelta": 0,
            },
            "gnpi": {"period": "2027", "total": 1000, "byLineOfBusiness": []},
            "dataQuality": {"completenessScore": 1, "geocodingScore": 1, "issues": []},
        },
        "lossHistory": {
            "schemaName": "loss-history", "schemaVersion": "1.0.0", "submissionId": "SUB-1",
            "sourceRefs": [source], "currency": "EUR", "events": [],
            "triangles": {"incurred": triangle, "paid": triangle},
            "valuationDate": "2026-09-30", "missingYears": [], "confidence": 1,
        },
        "catModelResults": {
            "schemaName": "cat-model-results", "schemaVersion": "1.0.0",
            "submissionId": "SUB-1", "sourceRefs": [source], "currency": "EUR",
            "runs": [{
                "vendor": "Vendor A", "version": "23.1.4", "runId": "live-run",
                "perilsModelled": ["windstorm"], "tivModelled": 123,
                "locationsModelled": 1, "sourceRefs": [source], "confidence": 1,
            }],
            "oep": [{"returnPeriod": 100, "modelA": 10, "modelB": 10, "blended": 10}],
            "aep": [{"returnPeriod": 100, "modelA": 10, "modelB": 10, "blended": 10}],
            "aalByPeril": [], "layerLossCost": [], "confidence": 1,
        },
    }


def install_handoff(downloads, *, mutate=None):
    content, envelope = request_and_envelope()
    request = json.loads(content)
    request["treatyId"] = envelope["payload"]["treatyId"] = "TR-2027-RMV-001"
    request["referenceContext"] = {
        "scenarioId": "property-rmv", "treatyLineageId": "RMV-PROPCAT-XOL",
        "treatyId": request["treatyId"],
    }
    for key, document in normalized_inputs().items():
        encoded = json.dumps(document).encode()
        downloads[request["inputs"][key]["uri"]] = encoded
        request["inputs"][key]["sha256"] = hashlib.sha256(encoded).hexdigest()
    if mutate:
        mutate(request, downloads)
    request.pop("sha256")
    request["sha256"] = hashlib.sha256(json.dumps(
        request, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
    ).encode()).hexdigest()
    content = json.dumps(request).encode()
    downloads[envelope["payload"]["request"]["uri"]] = content
    envelope["payload"]["request"]["sha256"] = hashlib.sha256(content).hexdigest()
    return request, envelope


def test_all_four_verified_live_inputs_block_explicitly_without_seed_fabrication(
    monkeypatch, tmp_path, caplog,
):
    cosmos = FakeCosmos(source_documents())
    instance, repo, downloads, calls = consumer(monkeypatch, cosmos, tmp_path)
    _, envelope = install_handoff(downloads)
    before = len(cosmos.documents)
    state = instance._process(envelope)
    assert state["state"] == "blocked"
    assert "indexBasisYear" in state["reason"]
    assert "blendWeightVendorA" in state["reason"]
    assert "broker" in state["reason"]
    assert "reference current-year values were not substituted" in state["reason"]
    assert len(calls) == 5
    latest = json.loads(instance._output.data[
        f"orchestration/{envelope['payload']['submissionId']}/{envelope['messageId']}.json"
    ])
    assert latest == state
    assert latest["state"] == "blocked" and isinstance(latest["reason"], str)
    assert len(cosmos.documents) == before
    assert "blocked" in caplog.text
    assert not any("err-TR-2027-RMV-001-v1" in params.values()
                   for _, params, _ in cosmos.queries)
    # Incomplete blocks are re-evaluated, and identical snapshots are idempotent.
    assert instance._process(envelope) == state
    assert len(calls) == 10
    assert len([name for name in instance._output.data if "/snapshots/" in name]) == 1


@pytest.mark.parametrize("failure", ["host", "hash", "submission", "schema"])
def test_live_inputs_reject_wrong_host_bytes_submission_and_contract(
    monkeypatch, tmp_path, failure,
):
    instance, _, downloads, calls = consumer(monkeypatch, FakeCosmos(source_documents()), tmp_path)
    def mutate(request, storage):
        reference = request["inputs"]["lossHistory"]
        if failure == "host":
            reference["uri"] = "https://attacker.example/file.json"
        elif failure == "hash":
            reference["sha256"] = "0" * 64
        else:
            document = json.loads(storage[reference["uri"]])
            document["submissionId" if failure == "submission" else "schemaName"] = "wrong"
            encoded = json.dumps(document).encode()
            storage[reference["uri"]] = encoded
            reference["sha256"] = hashlib.sha256(encoded).hexdigest()
    _, envelope = install_handoff(downloads, mutate=mutate)
    with pytest.raises(worker.ReconstructionRequestError):
        instance._process(envelope)
    assert not instance._output.data
    assert not any("attacker" in url for url in calls)


def stage_request(agent):
    path = (
        ROOT / "technical-pricing-seed" / "50_technical_pricing_request.json"
        if agent == "technical-pricing"
        else ROOT / "terms-drafting-seed" / "70_terms_drafting_request.json"
    )
    return json.loads(path.read_text(encoding="utf-8"))


def install_stage(downloads, agent, request):
    _, envelope = request_and_envelope()
    envelope["payload"].update(
        submissionId=request["submissionId"], treatyId=request["treatyId"],
        nextAgent=agent,
    )
    envelope["correlationId"] = request["correlationId"]
    envelope["messageType"] = (
        "technical.pricing.requested" if agent == "technical-pricing"
        else "terms.drafting.requested"
    )
    reference = envelope["payload"]["request"]
    reference.update(artifactId=request["id"], schemaName=f"{agent}-request")
    content = json.dumps(request).encode()
    reference["sha256"] = hashlib.sha256(content).hexdigest()
    downloads[reference["uri"]] = content
    return envelope


@pytest.mark.parametrize("agent", ["technical-pricing", "terms-drafting"])
def test_stages_run_real_engines_and_persist_immutable_outputs_and_ui_pointers(
    monkeypatch, tmp_path, agent,
):
    sources = source_documents()
    # Simulate live materialized domain inputs. The runtime never reads the
    # corresponding current-year source envelopes.
    runtime = [
        deepcopy(row["document"]) for row in sources
        if row["document"].get("treatyId") == "TR-2027-RMV-001"
    ]
    cosmos = FakeCosmos(sources + runtime)
    instance, repo, downloads, calls = consumer(monkeypatch, cosmos, tmp_path)
    request = stage_request(agent)
    envelope = install_stage(downloads, agent, request)
    state = instance._process(envelope)
    assert state["state"] not in {"blocked", "pending_implementation", "ERROR"}
    assert state["executionComplete"]
    stored = repo.get_runtime_by_id(state["resultId"])
    assert stored["requestId"] == request["requestId"]
    pointer = json.loads(instance._output.data[
        f"{agent}/{request['submissionId']}/latest.json"
    ])
    assert json.loads(instance._output.data[pointer["blobName"]]) == stored
    if agent == "terms-drafting":
        docx = instance._output.data[
            f"terms-drafting/{request['treatyId']}/documents/{stored['documentId']}.docx"
        ]
        assert f"sha256:{hashlib.sha256(docx).hexdigest()}" == stored["documentHash"]
        assert not list(tmp_path.rglob("*.docx"))
    before = deepcopy(instance._output.data)
    assert instance._process(envelope) == state
    assert instance._output.data == before
    assert len(calls) == 2  # request identity is verified even for terminal replay


def test_unexpected_stage_failure_is_persisted_and_still_propagates(monkeypatch, tmp_path):
    sources = source_documents()
    runtime = [
        deepcopy(row["document"]) for row in sources
        if row["document"].get("treatyId") == "TR-2027-RMV-001"
    ]
    instance, _, downloads, _ = consumer(monkeypatch, FakeCosmos(sources + runtime), tmp_path)
    request = stage_request("technical-pricing")
    envelope = install_stage(downloads, "technical-pricing", request)
    def fail(*args, **kwargs):
        raise KeyError("flood")
    monkeypatch.setattr(worker.TechnicalPricingEngine, "price", fail)
    with pytest.raises(KeyError, match="flood"):
        instance._process(envelope)
    path = f"orchestration/{request['submissionId']}/{envelope['messageId']}.json"
    state = json.loads(instance._output.data[path])
    assert state["state"] == "failed"
    assert "KeyError" in state["reason"] and "flood" in state["reason"]
    assert not state["executionComplete"]


def test_missing_stage_reference_is_retriable_block_and_transport_propagates(
    monkeypatch, tmp_path,
):
    cosmos = FakeCosmos(source_documents())
    instance, repo, downloads, _ = consumer(monkeypatch, cosmos, tmp_path)
    request = stage_request("technical-pricing")
    envelope = install_stage(downloads, "technical-pricing", request)
    state = instance._process(envelope)
    assert state["state"] == "blocked"
    assert request["id"] in state["reason"]
    def offline(*args, **kwargs):
        raise ConnectionError("transient")
    monkeypatch.setattr(worker, "create_repository", offline)
    with pytest.raises(ConnectionError, match="transient"):
        instance._process(envelope)


def test_docx_regeneration_is_identical_across_clock_boundaries(monkeypatch, tmp_path):
    import docx.comments
    from datetime import datetime, timezone
    from terms_drafting.engine import TermsDraftingEngine, render_docx_bytes

    sources = source_documents()
    runtime = [
        deepcopy(row["document"]) for row in sources
        if row["document"].get("treatyId") == "TR-2027-RMV-001"
    ]
    repo = repository(
        FakeCosmos(sources + runtime), treaty_id="TR-2027-RMV-001", data_runs_dir=tmp_path,
    )
    request = stage_request("terms-drafting")
    draft = TermsDraftingEngine(repo, live_identity=True).draft(request["id"]).document
    terms = repo.get_by_id(request["treatyTermsRef"])
    first = render_docx_bytes(draft, terms)
    class LaterDatetime:
        @classmethod
        def now(cls, tz=None):
            return datetime(2030, 1, 1, tzinfo=timezone.utc)
    monkeypatch.setattr(
        docx.comments, "dt", SimpleNamespace(datetime=LaterDatetime, timezone=timezone),
    )
    assert render_docx_bytes(draft, terms) == first


def install_v16_handoff(downloads, *, support_failure=None, support_version="1.6.0"):
    def update(request, storage):
        for reference in request["inputs"].values():
            document = json.loads(storage[reference["uri"]])
            document["schemaVersion"] = reference["schemaVersion"] = "1.6.0"
            if document["schemaName"] == "treaty-terms":
                document.update(
                    umr="B9999MRB2701234", broker={"name": "Test broker", "city": "London"},
                    perilsWording="Windstorm",
                )
                for layer in document["layers"]:
                    layer["depositPremium100Pct"] = 10
            elif document["schemaName"] == "loss-history":
                document.update(
                    indexBasisYear=2027, eventThreshold=10_000_000,
                    lossBasis="gross_indexed", yearsWithNoEventAboveThreshold=[],
                )
            elif document["schemaName"] == "cat-model-results":
                document.update(lossPerspective="gross", blendWeightVendorA=0.5)
                for run in document["runs"]:
                    run.update(
                        product="Synthetic model", runDate="2026-09-30",
                        exposureSnapshot="Synthetic snapshot",
                        demandSurge=True, secondaryUncertainty=True,
                    )
            content = json.dumps(document).encode()
            storage[reference["uri"]] = content
            reference["sha256"] = hashlib.sha256(content).hexdigest()
        support = {
            "schemaName": "supporting-evidence", "schemaVersion": support_version,
            "submissionId": request["submissionId"], "umr": "B9999MRB2701234",
            "asOfDate": "2026-09-30", "usage": "demonstration",
            "reviewStatus": "pending_review",
            "sourceFiles": [{
                "fileName": "actual-support.xlsx", "sha256": "a" * 64,
                "contentType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            }],
            "siteGeocodes": [], "lossConfirmation": None,
            "hailResistance": [], "riskSurveys": [], "issues": [],
        }
        if support_failure == "submission":
            support["submissionId"] = "OTHER-SUBMISSION"
        elif support_failure == "domain":
            support.pop("schemaName")
            support["docType"] = "SupportingEvidence"
        content = json.dumps(support).encode()
        reference = {
            "artifactId": "support-1", "schemaName": "supporting-evidence",
            "schemaVersion": support_version, "uri": "https://storage.example/support.json",
            "sha256": hashlib.sha256(content).hexdigest(),
        }
        if support_failure == "hash":
            reference["sha256"] = "0" * 64
        elif support_failure == "host":
            reference["uri"] = "https://other.example/support.json"
        storage[reference["uri"]] = content
        request["inputs"]["supportingEvidence"] = reference
    return install_handoff(downloads, mutate=update)


@pytest.mark.parametrize("support_version", ["1.6.0", "1.8.0"])
def test_v16_normalized_inputs_and_optional_support_are_verified_before_adapter(
    monkeypatch, tmp_path, support_version,
):
    from exposure_reconstruction.repository import DocumentValidationError

    instance, _, downloads, calls = consumer(monkeypatch, FakeCosmos(source_documents()), tmp_path)
    _, envelope = install_v16_handoff(downloads, support_version=support_version)
    captured = []
    def adapter(repository, handoff, artifacts):
        captured.append(artifacts)
        raise DocumentValidationError("verified adapter boundary")
    monkeypatch.setattr(worker, "materialize_handoff", adapter)
    state = instance._process(envelope)
    assert state["state"] == "blocked" and state["reason"] == "verified adapter boundary"
    assert len(calls) == 6
    assert all(document["schemaVersion"] == "1.6.0" for key, document in captured[0].items() if key != "supportingEvidence")
    assert captured[0]["supportingEvidence"]["schemaVersion"] == support_version
    assert captured[0]["supportingEvidence"]["reviewStatus"] == "pending_review"


@pytest.mark.parametrize("failure", ["host", "hash", "submission", "domain"])
def test_optional_support_rejects_untrusted_bytes_identity_and_domain_shape(
    monkeypatch, tmp_path, failure,
):
    instance, _, downloads, calls = consumer(monkeypatch, FakeCosmos(source_documents()), tmp_path)
    _, envelope = install_v16_handoff(downloads, support_failure=failure)
    def unexpected_adapter(*args):
        pytest.fail("Unverified support must not reach materialization")
    monkeypatch.setattr(worker, "materialize_handoff", unexpected_adapter)
    with pytest.raises(worker.ReconstructionRequestError):
        instance._process(envelope)
    assert not instance._output.data
    assert not any("other.example" in url for url in calls)
