import io

from azure.ai.documentintelligence import DocumentIntelligenceClient
from azure.ai.documentintelligence.models import DocumentContentFormat
from azure.identity import DefaultAzureCredential

from archive import InMemoryDocument


class DocumentExtractor:
    def __init__(
        self,
        endpoint: str,
        credential: DefaultAzureCredential,
    ) -> None:
        self._client = DocumentIntelligenceClient(
            endpoint=endpoint,
            credential=credential,
        )

    def extract(self, document: InMemoryDocument) -> dict[str, object]:
        poller = self._client.begin_analyze_document(
            "prebuilt-layout",
            body=io.BytesIO(document.content),
            content_type=document.content_type,
            output_content_format=DocumentContentFormat.MARKDOWN,
        )
        result = poller.result()
        return {
            "file_name": document.file_name,
            "content_type": document.content_type,
            "page_count": len(result.pages or []),
            "content": result.content or "",
        }
