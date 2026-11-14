from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from chunker import Chunk
from search_service import SearchService, retry
from settings import SearchSettings


def service():
    search = Mock()
    embeddings = Mock()
    embeddings.embeddings.create.side_effect = lambda **kw: SimpleNamespace(data=[
        SimpleNamespace(index=index, embedding=[0.1, 0.2, 0.3])
        for index in reversed(range(len(kw["input"])))
    ])
    search.merge_or_upload_documents.side_effect = lambda docs: [
        SimpleNamespace(key=doc["id"], succeeded=True, status_code=200) for doc in docs
    ]
    search.delete_documents.side_effect = search.merge_or_upload_documents.side_effect
    search.search.return_value = []
    return SearchService(
        SearchSettings("https://search.example", "atlas-submissions", "https://openai.example", "embedding", 3),
        Mock(), search_client=search, embedding_client=embeddings,
    )


def chunk(index, **changes):
    return replace(Chunk(
        str(index), "SUB-ONE", "UMR-ONE", False, "slip",
        "slip.docx", "Hours", "table 1", index, f"Content {index}", 10,
    ), **changes)


def test_embedding_batches_reprocessing_cleanup_and_email_preservation():
    subject = service()
    subject.client.search.return_value = [{"id": str(index)} for index in range(70)]
    chunks = [chunk(index) for index in range(65)]
    assert subject.index_submission("SUB-ONE", chunks) == {"slip": 65}
    assert [len(call.kwargs["input"]) for call in subject.embeddings.embeddings.create.call_args_list] == [32, 32, 1]
    assert all(len(call.args[0]) <= 100 for call in subject.client.merge_or_upload_documents.call_args_list)
    assert subject.client.delete_documents.call_args.args[0] == [{"id": str(index)} for index in range(65, 70)]
    assert "submissionId eq 'SUB-ONE' and docRole ne 'email'" == subject.client.search.call_args.kwargs["filter"]
    first_ids = [doc["id"] for call in subject.client.merge_or_upload_documents.call_args_list for doc in call.args[0]]
    subject.client.merge_or_upload_documents.reset_mock()
    subject.index_submission("SUB-ONE", chunks)
    assert first_ids == [doc["id"] for call in subject.client.merge_or_upload_documents.call_args_list for doc in call.args[0]]


def test_hybrid_semantic_search_partition_and_reference_filters():
    subject = service()
    subject.client.search.return_value = [{
        "content": "168 hours", "fileName": "slip.docx", "section": "Hours",
        "locator": "table 1", "docRole": "slip", "@search.score": 1, "@search.reranker_score": 3.5,
    }]
    rows = subject.SearchSubmission("SUB-ONE", "flood", include_reference=True, doc_roles=["slip"])
    args = subject.client.search.call_args.kwargs
    assert args["filter"] == "((submissionId eq 'SUB-ONE' and isReference eq false) or isReference eq true) and (docRole eq 'slip')"
    assert args["query_type"] == "semantic" and args["semantic_configuration_name"] == "default"
    assert args["vector_filter_mode"] == "preFilter"
    assert args["vector_queries"][0].k_nearest_neighbors == 50
    assert rows[0]["rerankerScore"] == 3.5
    subject.SearchSubmission("SUB-TWO", "flood")
    assert "SUB-ONE" not in subject.client.search.call_args.kwargs["filter"]


def test_retries_respect_retry_after_and_stop_at_five_attempts():
    operation = Mock()
    error = RuntimeError("Rate limit")
    error.status_code = 429
    error.response = SimpleNamespace(headers={"retry-after": "7"})
    operation.side_effect = [error, "ok"]
    waits = []
    assert retry(operation, sleep=waits.append) == "ok"
    assert waits == [7]
    operation.side_effect = error
    with pytest.raises(RuntimeError):
        retry(operation, sleep=waits.append)
    assert operation.call_count == 7
    error.status_code = 400
    operation.reset_mock()
    with pytest.raises(RuntimeError):
        retry(operation, sleep=waits.append)
    assert operation.call_count == 1


def test_failed_document_operations_and_embedding_dimensions_are_explicit():
    subject = service()
    subject.client.merge_or_upload_documents.return_value = None
    subject.client.merge_or_upload_documents.side_effect = lambda docs: [
        SimpleNamespace(key=doc["id"], succeeded=False, status_code=400) for doc in docs
    ]
    with pytest.raises(RuntimeError, match="status 400"):
        subject.index_submission("SUB-ONE", [chunk(0)])
    subject.embeddings.embeddings.create.side_effect = lambda **kw: SimpleNamespace(
        data=[SimpleNamespace(index=0, embedding=[0.1])],
    )
    with pytest.raises(RuntimeError, match="dimensions"):
        subject.SearchSubmission("SUB-ONE", "hours")
    with pytest.raises(ValueError):
        subject.index_submission("SUB-TWO", [chunk(0)])


def test_partial_file_replacement_cannot_delete_other_files():
    subject = service()
    subject.index_submission("SUB-ONE", [chunk(0)], replace_all=False)
    assert subject.client.search.call_args.kwargs["filter"] == (
        "submissionId eq 'SUB-ONE' and docRole ne 'email' and (fileName eq 'slip.docx')"
    )


def test_cleanup_enumerates_more_than_one_search_page_before_deleting():
    subject = service()
    subject.client.search.side_effect = [
        [{"id": str(index)} for index in range(1000)],
        [{"id": str(index)} for index in range(1000, 1050)],
    ]
    subject.index_submission("SUB-ONE", [chunk(0)])
    assert [call.kwargs["skip"] for call in subject.client.search.call_args_list] == [0, 1000]
    deleted = [row["id"] for call in subject.client.delete_documents.call_args_list for row in call.args[0]]
    assert len(deleted) == 1049 and "1049" in deleted and "0" not in deleted
    assert all(len(call.args[0]) <= 100 for call in subject.client.delete_documents.call_args_list)


def test_seed_cleanup_checks_all_ownership_before_deleting_and_includes_email():
    subject = service()
    subject.client.search.return_value = [
        {"id": "mail", "submissionId": "SUB-OLD-SEED", "umr": "UMR-ONE", "isReference": False},
        {"id": "slip", "submissionId": "SUB-OLD-SEED", "umr": "UMR-ONE", "isReference": False},
    ]
    assert subject.delete_submission("SUB-OLD-SEED", umr="UMR-ONE") == 2
    assert subject.client.search.call_args.kwargs["filter"] == "submissionId eq 'SUB-OLD-SEED'"
    assert subject.client.delete_documents.call_args.args[0] == [{"id": "mail"}, {"id": "slip"}]
    subject.client.delete_documents.reset_mock()
    subject.client.search.return_value[1]["submissionId"] = "SUB-LIVE"
    with pytest.raises(ValueError, match="ownership"):
        subject.delete_submission("SUB-OLD-SEED", umr="UMR-ONE")
    subject.client.delete_documents.assert_not_called()
    with pytest.raises(ValueError, match="non-reference"):
        subject.delete_submission("reference", umr="UMR-ONE")
