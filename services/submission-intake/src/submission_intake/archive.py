import io
import mimetypes
import stat
import zipfile
from dataclasses import dataclass
from pathlib import PurePosixPath


SUPPORTED_EXTENSIONS = {
    ".csv",
    ".docx",
    ".html",
    ".jpeg",
    ".jpg",
    ".pdf",
    ".png",
    ".pptx",
    ".tif",
    ".tiff",
    ".xls",
    ".xlsx",
}


class RejectedSubmissionError(ValueError):
    pass


@dataclass(frozen=True)
class InMemoryDocument:
    file_name: str
    content_type: str
    content: bytes


def validate_document(
    file_name: str,
    content: bytes,
    content_type: str | None = None,
) -> InMemoryDocument:
    normalized_name = _normalized_file_name(file_name)
    extension = PurePosixPath(normalized_name).suffix.lower()
    if extension not in SUPPORTED_EXTENSIONS:
        raise RejectedSubmissionError(
            f"Unsupported document extension: {extension or '<none>'}."
        )
    if not content:
        raise RejectedSubmissionError(f"{normalized_name} is empty.")
    return InMemoryDocument(
        file_name=normalized_name,
        content_type=content_type
        or mimetypes.guess_type(normalized_name)[0]
        or "application/octet-stream",
        content=content,
    )


def expand_zip_archive(
    archive_content: bytes,
    *,
    max_compressed_bytes: int,
    max_expanded_bytes: int,
    max_files: int,
) -> list[InMemoryDocument]:
    if len(archive_content) > max_compressed_bytes:
        raise RejectedSubmissionError("ZIP archive exceeds the compressed-size limit.")

    try:
        archive = zipfile.ZipFile(io.BytesIO(archive_content))
    except zipfile.BadZipFile as error:
        raise RejectedSubmissionError("The uploaded archive is not a valid ZIP file.") from error

    with archive:
        file_entries = [entry for entry in archive.infolist() if not entry.is_dir()]
        if not file_entries:
            raise RejectedSubmissionError("ZIP archive contains no files.")
        if len(file_entries) > max_files:
            raise RejectedSubmissionError("ZIP archive exceeds the file-count limit.")

        total_expanded_size = sum(entry.file_size for entry in file_entries)
        if total_expanded_size > max_expanded_bytes:
            raise RejectedSubmissionError("ZIP archive exceeds the expanded-size limit.")

        documents: list[InMemoryDocument] = []
        normalized_names: set[str] = set()
        for entry in file_entries:
            if entry.flag_bits & 0x1:
                raise RejectedSubmissionError("Encrypted ZIP entries are not supported.")
            unix_mode = entry.external_attr >> 16
            if unix_mode and stat.S_ISLNK(unix_mode):
                raise RejectedSubmissionError("Symbolic links are not allowed in ZIP archives.")
            if entry.compress_size == 0 and entry.file_size > 0:
                raise RejectedSubmissionError("ZIP entry has an invalid compression ratio.")
            if entry.compress_size and entry.file_size / entry.compress_size > 100:
                raise RejectedSubmissionError("ZIP entry exceeds the compression-ratio limit.")

            normalized_name = _normalized_file_name(entry.filename)
            normalized_key = normalized_name.casefold()
            if normalized_key in normalized_names:
                raise RejectedSubmissionError(
                    f"ZIP archive contains duplicate file name: {normalized_name}."
                )
            normalized_names.add(normalized_key)
            try:
                content = archive.read(entry)
            except (RuntimeError, zipfile.BadZipFile) as error:
                raise RejectedSubmissionError(
                    f"ZIP entry could not be read: {normalized_name}."
                ) from error
            documents.append(validate_document(normalized_name, content))

        return documents


def _normalized_file_name(file_name: str) -> str:
    normalized = file_name.replace("\\", "/")
    path = PurePosixPath(normalized)
    if path.is_absolute() or ".." in path.parts:
        raise RejectedSubmissionError("Archive paths must not escape the submission root.")
    name = path.name.strip()
    if not name or name in {".", ".."}:
        raise RejectedSubmissionError("Document file name is invalid.")
    return name
