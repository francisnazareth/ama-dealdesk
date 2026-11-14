from copy import deepcopy
import logging
import os
from unittest.mock import Mock, patch

import pytest
from openai.lib.azure import API_KEY_SENTINEL
from azure.core.exceptions import HttpResponseError, ResourceNotFoundError, ServiceRequestError
from azure.search.documents.indexes.models import SearchField, SearchIndex

from search_index import SearchIndexService, build_index, create_embedding_client, ensure_at_startup
from settings import SearchSettings


def settings(dimensions: int = 1536) -> SearchSettings:
    return SearchSettings(
        endpoint="https://atlas.search.windows.net",
        index_name="atlas-submissions",
        openai_endpoint="https://atlas.openai.azure.com",
        embedding_deployment="embeddings",
        embedding_dimensions=dimensions,
    )


class FakeIndexClient:
    def __init__(self, _endpoint: str, credential: object) -> None:
        self.credential = credential
        self.index: SearchIndex | None = None
        self.creates = 0
        self.updates = 0

    def get_index(self, _name: str) -> SearchIndex:
        if self.index is None:
            raise ResourceNotFoundError()
        return deepcopy(self.index)

    def create_index(self, index: SearchIndex) -> None:
        self.creates += 1
        self.index = SearchIndex.deserialize(index.serialize())
        # Simulate service-added defaults to test real no-op behavior.
        for field in self.index.fields:
            if field.searchable is None:
                field.searchable = False
        self.index.vector_search.vectorizers = []

    def create_or_update_index(self, index: SearchIndex, **_kwargs: object) -> None:
        self.updates += 1
        self.index = deepcopy(index)

    def close(self) -> None:
        pass


def test_two_ensure_calls_do_not_update_an_unchanged_index() -> None:
    with patch("search_index.SearchIndexClient", FakeIndexClient):
        credential = Mock()
        service = SearchIndexService(settings(), credential)
    assert service.client.credential is credential
    assert service.EnsureIndex() == "created"
    assert service.EnsureIndex() == "unchanged"
    assert (service.client.creates, service.client.updates) == (1, 0)
    wire = service.client.index.serialize()
    fields = {field["name"]: field for field in wire["fields"]}
    assert set(fields) == {
        "id", "submissionId", "umr", "isReference", "docRole", "fileName",
        "section", "locator", "chunkIndex", "content", "contentVector", "createdAt",
    }
    assert fields["id"]["key"] is True
    assert all(fields[name]["filterable"] for name in ["submissionId", "umr", "isReference", "docRole", "fileName", "createdAt"])
    assert fields["docRole"]["facetable"]
    assert fields["chunkIndex"]["sortable"] and fields["createdAt"]["sortable"]
    assert fields["content"]["analyzer"] == "en.microsoft"
    assert all(fields[name]["retrievable"] for name in ["fileName", "locator", "section", "content", "docRole"])
    assert fields["contentVector"]["dimensions"] == 1536
    assert fields["contentVector"]["vectorSearchProfile"] == "hnsw-cosine"
    assert wire["vectorSearch"]["algorithms"][0]["hnswParameters"]["metric"] == "cosine"
    assert not wire["vectorSearch"].get("vectorizers")
    semantic = wire["semantic"]["configurations"][0]
    assert semantic["name"] == "default"
    assert semantic["prioritizedFields"] == {
        "titleField": {"fieldName": "section"},
        "prioritizedContentFields": [{"fieldName": "content"}],
        "prioritizedKeywordsFields": [{"fieldName": "docRole"}],
    }


def test_missing_managed_fields_are_added_without_deleting_unmanaged_fields() -> None:
    with patch("search_index.SearchIndexClient", FakeIndexClient):
        service = SearchIndexService(settings(3072), Mock())
    service.EnsureIndex()
    service.client.index.fields = [
        field for field in service.client.index.fields if field.name != "locator"
    ] + [SearchField(name="custom", type="Edm.String")]
    assert service.EnsureIndex() == "updated"
    assert service.EnsureIndex() == "unchanged"
    assert "custom" in {field.name for field in service.client.index.fields}
    vector = next(field for field in service.client.index.fields if field.name == "contentVector")
    assert vector.vector_search_dimensions == 3072


def test_incompatible_update_is_explicit_and_never_deletes_the_index() -> None:
    client = Mock()
    index = build_index(settings())
    index.fields[0].key = False
    client.get_index.return_value = index
    error = HttpResponseError(message="incompatible")
    error.status_code = 400
    client.create_or_update_index.side_effect = error
    with patch("search_index.SearchIndexClient", return_value=client):
        service = SearchIndexService(settings(), Mock())
    with pytest.raises(RuntimeError, match="will not delete or rebuild"):
        service.EnsureIndex()
    client.delete_index.assert_not_called()


def test_embedding_client_uses_entra_token_provider_not_api_key() -> None:
    provider = Mock(return_value="test-entra-token")
    with patch.dict(os.environ, {"AZURE_OPENAI_API_KEY": "must-not-be-used"}, clear=True):
        with patch("search_index.get_bearer_token_provider", return_value=provider) as factory:
            credential = Mock()
            client = create_embedding_client(settings(), credential)
    factory.assert_called_once_with(credential, "https://cognitiveservices.azure.com/.default")
    assert client._get_azure_ad_token() == "test-entra-token"
    assert client.api_key == API_KEY_SENTINEL
    client.close()


@pytest.mark.parametrize("error", [ServiceRequestError("unreachable"), HttpResponseError("unavailable")])
def test_transient_startup_unavailability_is_logged_without_disabling_intake(error: Exception, caplog: pytest.LogCaptureFixture) -> None:
    if isinstance(error, HttpResponseError):
        error.status_code = 503
    service = Mock()
    service.EnsureIndex.side_effect = error
    with patch("search_index.SearchIndexService", return_value=service):
        ensure_at_startup(settings(), Mock(), logging.getLogger("test-search"))
    assert "intake remains enabled" in caplog.text
    service.close.assert_called_once()


def test_cli_validates_settings_before_creating_a_credential() -> None:
    from search_index import main

    with patch("dotenv.load_dotenv"), patch.dict(os.environ, {}, clear=True):
        with patch("search_index.DefaultAzureCredential") as credential:
            with pytest.raises(RuntimeError, match="AZURE_SEARCH_ENDPOINT"):
                main()
    credential.assert_not_called()
