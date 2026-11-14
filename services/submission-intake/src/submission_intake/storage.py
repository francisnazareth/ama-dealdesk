import hashlib
import json
from urllib.parse import urlparse

from azure.identity import DefaultAzureCredential
from azure.core.exceptions import ResourceNotFoundError
from azure.storage.blob import BlobClient, BlobServiceClient, ContentSettings

from archive import RejectedSubmissionError
from contracts import BlobReference


class BlobArtifactStore:
    def __init__(
        self,
        *,
        storage_blob_endpoint: str,
        output_container_name: str,
        credential: DefaultAzureCredential,
    ) -> None:
        self._storage_blob_endpoint = storage_blob_endpoint.rstrip("/")
        self._storage_host = urlparse(self._storage_blob_endpoint).netloc.lower()
        self._credential = credential
        self._output_container = BlobServiceClient(
            account_url=self._storage_blob_endpoint,
            credential=credential,
        ).get_container_client(output_container_name)

    @property
    def output_url(self) -> str:
        return self._output_container.url

    def download(self, reference: BlobReference, max_bytes: int) -> bytes:
        blob_url = str(reference.blob_url)
        if urlparse(blob_url).netloc.lower() != self._storage_host:
            raise RejectedSubmissionError(
                "Blob reference must use the configured Atlas storage account."
            )

        blob = BlobClient.from_blob_url(blob_url, credential=self._credential)
        properties = blob.get_blob_properties()
        if properties.size > max_bytes:
            raise RejectedSubmissionError(
                f"{reference.file_name} exceeds the configured size limit."
            )
        content = blob.download_blob(max_concurrency=1).readall()
        if len(content) > max_bytes:
            raise RejectedSubmissionError(
                f"{reference.file_name} exceeds the configured size limit."
            )
        if reference.sha256:
            actual_hash = hashlib.sha256(content).hexdigest()
            if actual_hash.casefold() != reference.sha256.casefold():
                raise RejectedSubmissionError(
                    f"{reference.file_name} failed SHA-256 verification."
                )
        return content

    def upload_json(self, blob_name: str, value: object) -> str:
        blob_url, _ = self.upload_json_artifact(blob_name, value)
        return blob_url

    def read_json(self, blob_name: str, *, optional: bool = False) -> object:
        try:
            content = self._output_container.get_blob_client(blob_name).download_blob().readall()
        except ResourceNotFoundError:
            if optional:
                return None
            raise
        return json.loads(content)

    def upload_text(self, blob_name: str, text: str) -> str:
        blob = self._output_container.get_blob_client(blob_name)
        blob.upload_blob(
            text.encode("utf-8"), overwrite=True,
            content_settings=ContentSettings(content_type="text/plain; charset=utf-8"),
        )
        return blob.url

    def upload_json_artifact(
        self,
        blob_name: str,
        value: object,
    ) -> tuple[str, str]:
        content = json.dumps(
            value,
            ensure_ascii=True,
            separators=(",", ":"),
            sort_keys=True,
        ).encode("utf-8")
        blob = self._output_container.get_blob_client(blob_name)
        blob.upload_blob(
            content,
            overwrite=True,
            content_settings=ContentSettings(content_type="application/json"),
        )
        return blob.url, hashlib.sha256(content).hexdigest()
