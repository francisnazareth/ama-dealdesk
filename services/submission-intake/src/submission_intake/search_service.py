import math
import random
import time
from collections import Counter
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Callable, TypeVar, get_args

from azure.identity import DefaultAzureCredential
from azure.search.documents import SearchClient
from azure.search.documents.models import VectorizedQuery

from chunker import Chunk, DocRole
from search_index import create_embedding_client
from settings import SearchSettings


T = TypeVar("T")


def retry(operation: Callable[[], T], *, sleep: Callable[[float], None] = time.sleep) -> T:
    for attempt in range(5):
        try:
            return operation()
        except Exception as error:
            if getattr(error, "status_code", None) not in {429, 503} or attempt == 4:
                raise
            headers = getattr(getattr(error, "response", None), "headers", {}) or {}
            delay = 2 ** attempt + random.uniform(0, 0.5)
            if "retry-after" in headers:
                value = headers["retry-after"]
                try:
                    delay = max(delay, float(value))
                except ValueError:
                    date = parsedate_to_datetime(value)
                    delay = max(delay, (date - datetime.now(timezone.utc)).total_seconds())
            if "retry-after-ms" in headers:
                delay = max(delay, float(headers["retry-after-ms"]) / 1000)
            sleep(delay)
    raise AssertionError("Retry loop exhausted without returning or raising.")


class SearchBatchError(RuntimeError):
    def __init__(self, status_code: int | None) -> None:
        super().__init__(f"Search document operation failed with status {status_code}.")
        self.status_code = status_code


class SearchService:
    def __init__(
        self, settings: SearchSettings, credential: DefaultAzureCredential,
        *, search_client=None, embedding_client=None,
    ) -> None:
        self.settings = settings
        self.client = search_client or SearchClient(
            settings.endpoint, settings.index_name, credential, retry_total=0,
            connection_timeout=10, read_timeout=30,
        )
        self.embeddings = embedding_client or create_embedding_client(settings, credential)

    def _embed(self, texts: list[str]) -> list[list[float]]:
        response = retry(lambda: self.embeddings.embeddings.create(
            model=self.settings.embedding_deployment, input=texts,
            dimensions=self.settings.embedding_dimensions,
        ))
        rows = sorted(response.data, key=lambda row: row.index)
        if [row.index for row in rows] != list(range(len(texts))):
            raise RuntimeError("Embedding response did not match its input batch.")
        vectors = [row.embedding for row in rows]
        if any(
            len(vector) != self.settings.embedding_dimensions
            or any(not math.isfinite(value) for value in vector)
            for vector in vectors
        ):
            raise RuntimeError("Embedding response has invalid dimensions or non-finite values.")
        return vectors

    def _write(self, documents: list[dict], *, delete: bool = False) -> None:
        pending = documents

        def operation() -> None:
            nonlocal pending
            results = (
                self.client.delete_documents(pending)
                if delete else self.client.merge_or_upload_documents(pending)
            )
            by_key = {item.key: item for item in results}
            if len(results) != len(pending) or set(by_key) != {document["id"] for document in pending}:
                raise RuntimeError("Search batch response omitted or duplicated document keys.")
            failed = [document for document in pending if not by_key[document["id"]].succeeded]
            if not failed:
                return
            permanent = next(
                (by_key[document["id"]].status_code for document in failed
                 if by_key[document["id"]].status_code not in {429, 503}), None,
            )
            if permanent is not None:
                raise SearchBatchError(permanent)
            pending = failed
            raise SearchBatchError(by_key[failed[0]["id"]].status_code)

        retry(operation)

    def index_submission(
        self, submission_id: str, chunks: list[Chunk], *,
        replace_all: bool = True, file_names: list[str] | None = None,
    ) -> dict[str, int]:
        if not submission_id or any(chunk.submission_id != submission_id for chunk in chunks):
            raise ValueError("Search chunks must belong to the requested submission.")
        if len({chunk.id for chunk in chunks}) != len(chunks):
            raise ValueError("Search chunk IDs must be unique.")
        created_at = datetime.now(timezone.utc)
        for offset in range(0, len(chunks), 32):
            batch = chunks[offset:offset + 32]
            vectors = self._embed([chunk.content for chunk in batch])
            self._write([
                {
                    "id": chunk.id, "submissionId": chunk.submission_id,
                    "umr": chunk.umr, "isReference": chunk.is_reference,
                    "docRole": chunk.doc_role, "fileName": chunk.file_name,
                    "section": chunk.section, "locator": chunk.locator,
                    "chunkIndex": chunk.chunk_index, "content": chunk.content,
                    "contentVector": vector, "createdAt": created_at,
                }
                for chunk, vector in zip(batch, vectors, strict=True)
            ])
        # Keep immediately indexed mail while replacing attachment chunks.
        partition = f"submissionId eq '{submission_id.replace(chr(39), chr(39) * 2)}'"
        if submission_id != "reference":
            partition += " and docRole ne 'email'"
        if not replace_all:
            names = file_names if file_names is not None else list({chunk.file_name for chunk in chunks})
            if not names:
                raise ValueError("Partial indexing requires the filenames being replaced.")
            partition += " and (" + " or ".join(
                f"fileName eq '{name.replace(chr(39), chr(39) * 2)}'" for name in names
            ) + ")"
        current_ids = {chunk.id for chunk in chunks}
        stale = []
        offset = 0
        while True:
            rows = retry(lambda: list(self.client.search(
                search_text="*", filter=partition, select=["id"], top=1000, skip=offset,
            )))
            stale.extend({"id": result["id"]} for result in rows if result["id"] not in current_ids)
            if len(rows) < 1000:
                break
            offset += len(rows)
        for offset in range(0, len(stale), 100):
            self._write(stale[offset:offset + 100], delete=True)
        return dict(Counter(chunk.doc_role for chunk in chunks))

    def delete_submission(self, submission_id: str, *, umr: str) -> int:
        if not submission_id.strip() or submission_id == "reference" or not umr.strip():
            raise ValueError("Submission cleanup requires an exact non-reference submission ID and UMR.")
        partition = f"submissionId eq '{submission_id.replace(chr(39), chr(39) * 2)}'"
        documents = []
        offset = 0
        while True:
            rows = retry(lambda: list(self.client.search(
                search_text="*", filter=partition, select=["id", "submissionId", "umr", "isReference"],
                top=1000, skip=offset,
            )))
            if any(row.get("submissionId") != submission_id or row.get("umr") != umr
                   or row.get("isReference") is not False for row in rows):
                raise ValueError("Refusing to delete Search records without matching submission and treaty ownership.")
            documents.extend({"id": row["id"]} for row in rows)
            if len(rows) < 1000:
                break
            offset += len(rows)
        for offset in range(0, len(documents), 100):
            self._write(documents[offset:offset + 100], delete=True)
        return len(documents)

    def SearchSubmission(
        self, submission_id: str, query: str, top: int = 5,
        include_reference: bool = False, doc_roles: list[DocRole] | None = None,
    ) -> list[dict]:
        if not submission_id.strip() or not query.strip() or not 1 <= top <= 50:
            raise ValueError("Search requires a submission ID, query and top between 1 and 50.")
        if doc_roles is not None and (not doc_roles or any(role not in get_args(DocRole) for role in doc_roles)):
            raise ValueError("Search document roles are invalid.")
        escaped = submission_id.replace("'", "''")
        partition = f"(submissionId eq '{escaped}' and isReference eq false)"
        if include_reference:
            partition = f"({partition} or isReference eq true)"
        if doc_roles:
            partition += " and (" + " or ".join(f"docRole eq '{role}'" for role in doc_roles) + ")"
        vector = self._embed([query])[0]
        rows = retry(lambda: list(self.client.search(
            search_text=query, filter=partition, top=top,
            vector_queries=[VectorizedQuery(
                vector=vector, k_nearest_neighbors=50, fields="contentVector",
            )],
            vector_filter_mode="preFilter", query_type="semantic",
            semantic_configuration_name="default",
            select=["content", "fileName", "section", "locator", "docRole"],
        )))
        return [
            {
                **{key: row[key] for key in ("content", "fileName", "section", "locator", "docRole")},
                "score": row.get("@search.score"),
                "rerankerScore": row.get("@search.reranker_score"),
            }
            for row in rows
        ]

    def close(self) -> None:
        self.client.close()
        self.embeddings.close()
