import logging
from pathlib import Path
from time import perf_counter

from azure.core import MatchConditions
from azure.core.exceptions import (
    HttpResponseError, ResourceNotFoundError, ServiceRequestError, ServiceResponseError,
)
from azure.identity import DefaultAzureCredential, get_bearer_token_provider
from azure.search.documents.indexes import SearchIndexClient
from azure.search.documents.indexes.models import (
    HnswAlgorithmConfiguration,
    HnswParameters,
    SearchField,
    SearchFieldDataType,
    SearchIndex,
    SemanticConfiguration,
    SemanticField,
    SemanticPrioritizedFields,
    SemanticSearch,
    VectorSearch,
    VectorSearchProfile,
)
from openai import AzureOpenAI

from settings import SearchSettings


def create_embedding_client(
    settings: SearchSettings, credential: DefaultAzureCredential,
) -> AzureOpenAI:
    return AzureOpenAI(
        azure_endpoint=settings.openai_endpoint,
        api_version="2024-10-21",
        azure_ad_token_provider=get_bearer_token_provider(
            credential, "https://cognitiveservices.azure.com/.default",
        ),
        max_retries=0,
        timeout=30,
    )


def build_index(settings: SearchSettings) -> SearchIndex:
    string = SearchFieldDataType.String
    return SearchIndex(
        name=settings.index_name,
        fields=[
            SearchField(name="id", type=string, key=True),
            SearchField(name="submissionId", type=string, filterable=True),
            SearchField(name="umr", type=string, filterable=True),
            SearchField(name="isReference", type=SearchFieldDataType.Boolean, filterable=True),
            SearchField(name="docRole", type=string, searchable=True, filterable=True, facetable=True, hidden=False),
            SearchField(name="fileName", type=string, filterable=True, hidden=False),
            SearchField(name="section", type=string, searchable=True, hidden=False),
            SearchField(name="locator", type=string, hidden=False),
            SearchField(name="chunkIndex", type=SearchFieldDataType.Int32, sortable=True),
            SearchField(name="content", type=string, searchable=True, analyzer_name="en.microsoft", hidden=False),
            SearchField(
                name="contentVector",
                type=SearchFieldDataType.Collection(SearchFieldDataType.Single),
                searchable=True,
                vector_search_dimensions=settings.embedding_dimensions,
                vector_search_profile_name="hnsw-cosine",
            ),
            SearchField(name="createdAt", type=SearchFieldDataType.DateTimeOffset, filterable=True, sortable=True),
        ],
        semantic_search=SemanticSearch(
            default_configuration_name="default",
            configurations=[SemanticConfiguration(
                name="default",
                prioritized_fields=SemanticPrioritizedFields(
                    title_field=SemanticField(field_name="section"),
                    content_fields=[SemanticField(field_name="content")],
                    keywords_fields=[SemanticField(field_name="docRole")],
                ),
            )],
        ),
        vector_search=VectorSearch(
            algorithms=[HnswAlgorithmConfiguration(
                name="hnsw-cosine", parameters=HnswParameters(metric="cosine"),
            )],
            profiles=[VectorSearchProfile(
                name="hnsw-cosine", algorithm_configuration_name="hnsw-cosine",
            )],
        ),
    )


class SearchIndexService:
    def __init__(self, settings: SearchSettings, credential: DefaultAzureCredential) -> None:
        self.settings = settings
        self.client = SearchIndexClient(settings.endpoint, credential)

    def EnsureIndex(self) -> str:
        desired = build_index(self.settings)
        try:
            current = self.client.get_index(self.settings.index_name)
        except ResourceNotFoundError:
            self.client.create_index(desired)
            return "created"
        if _matches(current, desired):
            return "unchanged"

        # Preserve unmanaged fields/configurations and use the ETag to avoid lost updates.
        fields = {field.name: field for field in current.fields}
        for field in desired.fields:
            fields[field.name] = field
        current.fields = list(fields.values())
        if current.semantic_search is None:
            current.semantic_search = desired.semantic_search
        else:
            configurations = {
                config.name: config for config in current.semantic_search.configurations
            }
            configurations["default"] = desired.semantic_search.configurations[0]
            current.semantic_search.configurations = list(configurations.values())
            current.semantic_search.default_configuration_name = "default"
        if current.vector_search is None:
            current.vector_search = desired.vector_search
        else:
            algorithms = {item.name: item for item in current.vector_search.algorithms or []}
            profiles = {item.name: item for item in current.vector_search.profiles or []}
            algorithms["hnsw-cosine"] = desired.vector_search.algorithms[0]
            profiles["hnsw-cosine"] = desired.vector_search.profiles[0]
            current.vector_search.algorithms = list(algorithms.values())
            current.vector_search.profiles = list(profiles.values())
        try:
            self.client.create_or_update_index(
                current, match_condition=MatchConditions.IfNotModified,
            )
        except HttpResponseError as error:
            if error.status_code in {400, 409, 412}:
                raise RuntimeError(
                    "Search index update rejected: check field/analyzer/vector compatibility "
                    "and concurrent changes. Atlas will not delete or rebuild the index."
                ) from error
            raise
        return "updated"

    def close(self) -> None:
        self.client.close()


def _matches(current: SearchIndex, desired: SearchIndex) -> bool:
    fields = {field.name: field.as_dict() for field in current.fields}
    for field in desired.fields:
        expected = field.as_dict()
        actual = fields.get(field.name, {})
        # The service fills in false/default flags that were omitted in the request.
        if any(actual.get(key) != value for key, value in expected.items()):
            return False
    return current.semantic_search is not None and current.vector_search is not None and (
        _contains_configuration(current.semantic_search.as_dict(), desired.semantic_search.as_dict())
        and _contains_configuration(current.vector_search.as_dict(), desired.vector_search.as_dict())
    )


def _contains_configuration(actual: object, expected: object) -> bool:
    if isinstance(expected, dict):
        return isinstance(actual, dict) and all(
            _contains_configuration(actual.get(key), value)
            for key, value in expected.items()
        )
    if isinstance(expected, list):
        return isinstance(actual, list) and all(
            any(_contains_configuration(item, required) for item in actual)
            for required in expected
        )
    return actual == expected


def ensure_at_startup(
    settings: SearchSettings, credential: DefaultAzureCredential, logger: logging.Logger,
) -> None:
    started = perf_counter()
    service = SearchIndexService(settings, credential)
    try:
        result = service.EnsureIndex()
        logger.info("Search index bootstrap status=%s duration_s=%.3f", result, perf_counter() - started)
    except (HttpResponseError, ServiceRequestError, ServiceResponseError) as error:
        status = getattr(error, "status_code", None)
        if isinstance(error, HttpResponseError) and status not in {408, 429, 500, 502, 503, 504}:
            raise
        logger.error(
            "Search index bootstrap unavailable status=%s duration_s=%.3f; intake remains enabled",
            status, perf_counter() - started,
        )
    finally:
        service.close()


def main() -> None:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).with_name(".env"))
    settings = SearchSettings.from_environment()
    with DefaultAzureCredential() as credential:
        service = SearchIndexService(settings, credential)
        try:
            print(f"Search index {settings.index_name}: {service.EnsureIndex()}")
        finally:
            service.close()


if __name__ == "__main__":
    main()
