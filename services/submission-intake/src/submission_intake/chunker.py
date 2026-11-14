import math
import re
from collections.abc import Mapping
from dataclasses import dataclass
from hashlib import sha1
from html.parser import HTMLParser
from typing import Literal

import tiktoken

from document_intelligence import ExtractedBlock


DocRole = Literal[
    "slip", "exposure_schedule", "cat_loss_triangles", "cat_model_outputs",
    "survey", "email", "clause_library", "prior_treaty", "guideline", "supporting",
]
_ROLES = {
    "slip", "exposure_schedule", "cat_loss_triangles", "cat_model_outputs",
    "survey", "email", "clause_library", "prior_treaty", "guideline", "supporting",
}
_WORKBOOK_ROLES = {"exposure_schedule", "cat_loss_triangles", "cat_model_outputs"}
_ROW_ROLES = {"slip", "clause_library", "prior_treaty"}


@dataclass(frozen=True)
class Chunk:
    id: str
    submission_id: str
    umr: str
    is_reference: bool
    doc_role: DocRole
    file_name: str
    section: str
    locator: str
    chunk_index: int
    content: str
    token_count: int


@dataclass(frozen=True)
class _Unit:
    section: str
    locator: str
    text: str


class Chunker:
    def __init__(self) -> None:
        self._encoding = tiktoken.get_encoding("cl100k_base")

    def count_tokens(self, text: str) -> int:
        return len(self._encoding.encode(text, disallowed_special=()))

    def chunk(
        self, extraction: Mapping[str, object], *, submission_id: str,
        doc_role: DocRole, umr: str = "", is_reference: bool = False,
        is_inline: bool = False,
    ) -> list[Chunk]:
        if doc_role not in _ROLES:
            raise ValueError(f"Unsupported search document role: {doc_role}")
        file_name = extraction.get("file_name")
        content = extraction.get("content")
        if not isinstance(file_name, str) or not file_name.strip():
            raise ValueError("Search chunking requires an extracted file_name.")
        if not isinstance(content, str):
            raise ValueError(f"Search chunking requires extracted text for {file_name}.")
        if not submission_id.strip():
            raise ValueError("Search chunking requires a submission ID.")
        if is_reference != (submission_id == "reference"):
            raise ValueError("Reference chunks must use submission ID 'reference' and is_reference=True.")
        if is_inline or not content.strip():
            return []
        if doc_role == "email":
            return self.chunk_email(
                submission_id=submission_id, subject=file_name, body=content,
                file_name=file_name, umr=umr,
            )
        blocks = _extracted_blocks(extraction)
        if doc_role in _WORKBOOK_ROLES or (blocks and all(block["kind"] == "sheet" for block in blocks)):
            if any(block["kind"] != "sheet" for block in blocks):
                raise ValueError(f"Workbook search chunking requires extracted sheets for {file_name}.")
            units = [unit for block in blocks for unit in _sheet_units(block)]
        else:
            units = _section_units(blocks, row_tables=doc_role in _ROW_ROLES)
        chunks = []
        for unit in units:
            for text in self._split(unit):
                index = len(chunks)
                chunks.append(Chunk(
                    id=sha1(f"{submission_id}|{file_name}|{index}".encode()).hexdigest(),
                    submission_id=submission_id, umr=umr, is_reference=is_reference,
                    doc_role=doc_role, file_name=file_name, section=unit.section,
                    locator=unit.locator, chunk_index=index,
                    content=text, token_count=self.count_tokens(text),
                ))
        return chunks

    def chunk_email(
        self, *, submission_id: str, subject: str, body: str,
        file_name: str = "email.html", umr: str = "",
    ) -> list[Chunk]:
        clean = _email_text(body)
        if not clean.strip() and not subject.strip():
            return []
        # The same semantic splitter handles unusually long emails without truncation.
        text = f"Subject: {subject.strip()}\n\n{clean}"
        return self._email_chunks(submission_id, subject, file_name, umr, text)

    def _email_chunks(
        self, submission_id: str, subject: str, file_name: str, umr: str, text: str,
    ) -> list[Chunk]:
        if not submission_id.strip() or submission_id == "reference":
            raise ValueError("Email chunks require a non-reference submission ID.")
        return [
            Chunk(
                id=sha1(f"{submission_id}|{file_name}|{index}".encode()).hexdigest(),
                submission_id=submission_id, umr=umr, is_reference=False,
                doc_role="email", file_name=file_name, section=subject.strip() or "Email",
                locator="email body", chunk_index=index, content=part,
                token_count=self.count_tokens(part),
            )
            for index, part in enumerate(self._split(_Unit("", "email body", text)))
        ]

    def _split(self, unit: _Unit) -> list[str]:
        if not unit.text.strip():
            return []
        prefix = f"{unit.section}\n\n" if unit.section else ""
        full = prefix + unit.text.strip()
        if self.count_tokens(full) <= 500:
            return [full]
        budget = 500 - self.count_tokens(prefix) - 4
        if budget < 150:
            raise ValueError("Search section heading leaves insufficient room for a 150-token text chunk.")
        tokens = self._encoding.encode(unit.text.strip(), disallowed_special=())
        parts = math.ceil(len(tokens) / budget)
        size = min(budget, math.ceil(len(tokens) / (parts - (parts - 1) * 0.1)))
        result = []
        start = 0
        while start < len(tokens):
            end = min(start + size, len(tokens))
            while end > start:
                try:
                    body = self._encoding.decode(tokens[start:end], errors="strict").strip()
                    if self.count_tokens(prefix + body) <= 500:
                        break
                except UnicodeDecodeError:
                    pass
                end -= 1
            if end == start:
                raise ValueError("Search text cannot be split safely within the token budget.")
            result.append(prefix + body)
            if end == len(tokens):
                break
            next_start = end - max(1, (end - start) // 10)
            # Never split the UTF-8 bytes of a code point at either boundary.
            while next_start < end:
                try:
                    self._encoding.decode(tokens[next_start:end], errors="strict")
                    break
                except UnicodeDecodeError:
                    next_start += 1
            start = next_start
        return result


def _extracted_blocks(extraction: Mapping[str, object]) -> list[ExtractedBlock]:
    raw = extraction.get("blocks")
    if raw is None:
        return _markdown_blocks(str(extraction["content"]))
    if not isinstance(raw, list):
        raise ValueError("Extracted search blocks must be a list.")
    blocks: list[ExtractedBlock] = []
    for item in raw:
        if not isinstance(item, dict) or item.get("kind") not in {"heading", "paragraph", "table", "sheet"}:
            raise ValueError("Invalid extracted search block.")
        block: ExtractedBlock = {"kind": item["kind"]}
        for key in ("text", "locator"):
            if key in item and not isinstance(item[key], str):
                raise ValueError(f"Invalid extracted block {key}.")
        block["text"] = item.get("text", "")
        block["locator"] = item.get("locator", "")
        if item["kind"] == "heading":
            level = item.get("level")
            if not isinstance(level, int) or not 1 <= level <= 9:
                raise ValueError("Invalid extracted heading level.")
            block["level"] = level
        if item["kind"] in {"table", "sheet"}:
            rows = item.get("rows")
            indices = item.get("row_indices")
            if not isinstance(rows, list) or any(
                not isinstance(row, list) or any(not isinstance(cell, str) for cell in row)
                for row in rows
            ):
                raise ValueError("Invalid extracted table rows.")
            if not isinstance(indices, list) or len(indices) != len(rows) or any(
                not isinstance(index, int) or index < 1 for index in indices
            ):
                raise ValueError("Invalid extracted table row locators.")
            block["rows"] = rows
            block["row_indices"] = indices
        blocks.append(block)
    return blocks


def _section_units(blocks: list[ExtractedBlock], *, row_tables: bool) -> list[_Unit]:
    headings: list[tuple[int, str]] = []
    units = []
    prose = []
    locators = []

    def section() -> str:
        return " > ".join(text for _level, text in headings) or "Document"

    def flush() -> None:
        if prose:
            units.append(_Unit(section(), "; ".join(dict.fromkeys(locators)), "\n\n".join(prose)))
            prose.clear()
            locators.clear()

    for block in blocks:
        kind = block["kind"]
        if kind == "heading":
            flush()
            level = block["level"]
            headings[:] = [(old_level, text) for old_level, text in headings if old_level < level]
            headings.append((level, block["text"]))
        elif kind == "paragraph":
            if block["text"].strip():
                prose.append(block["text"].strip())
                locators.append(block["locator"])
        elif kind == "table":
            flush()
            rows = block["rows"]
            if not rows:
                continue
            headers = rows[0]
            if row_tables:
                for row, row_index in zip(rows[1:], block["row_indices"][1:]):
                    if any(cell.strip() for cell in row):
                        units.append(_Unit(
                            section(), f"{block['locator']}, row {row_index}",
                            _slip_row(headers, row),
                        ))
            else:
                units.append(_Unit(
                    section(), block["locator"], _markdown_table(rows),
                ))
    flush()
    return units


def _slip_row(headers: list[str], row: list[str]) -> str:
    if len(headers) == 2:
        separator = " - " if "library" in headers[1].lower() else ": "
        return separator.join(cell.strip() for cell in row)
    return _row_sentence(headers, row)


def _row_sentence(headers: list[str], row: list[str]) -> str:
    if not row:
        return ""
    parts = []
    for index, value in enumerate(row[1:], 1):
        if not value.strip():
            continue
        label = headers[index] if index < len(headers) else f"Column {index + 1}"
        if re.search(r"change|growth", label, re.IGNORECASE) and value.endswith("%") and not value.startswith(("-", "+")):
            value = "+" + value
        parts.append(f"{label} {value}")
    return f"{row[0]}: " + "; ".join(parts) + "." if parts else row[0]


def _sheet_units(block: ExtractedBlock) -> list[_Unit]:
    section = block["text"]
    rows = block["rows"]
    notes = []
    header_sets = []
    units = []
    headers: list[str] = []
    row_count = 0
    for row, row_index in zip(rows, block["row_indices"]):
        nonempty = [cell for cell in row if cell.strip()]
        if not nonempty:
            continue
        if len(nonempty) == 1 and not headers:
            notes.append(nonempty[0])
            continue
        if _is_header(row, first=not headers):
            headers = row
            header_sets.append("Columns: " + " | ".join(headers))
            continue
        if not headers:
            raise ValueError(f"Extracted sheet {section} has data without column headers.")
        if row_count >= 200:
            continue
        row_count += 1
        title = notes[0] + "\n" if notes else ""
        units.append(_Unit(
            section, f"sheet {section}, row {row_index}", title + _row_sentence(headers, row),
        ))
    summary = "\n".join(dict.fromkeys([*notes, *header_sets]))
    return ([_Unit(section, f"sheet {section}", summary)] if summary.strip() else []) + units


def _is_header(row: list[str], *, first: bool) -> bool:
    if first:
        return True
    values = [cell for cell in row if cell.strip()]
    numeric = re.compile(r"^[+-]?[\d,.]+%?$")
    return (
        not any(numeric.fullmatch(value) for value in values)
        and any(re.search(
            r"^(?:item|field|layer|site id|accident year|development|return period|federal state|peril|"
            r"account|metric|line of business|description|note|measure)\b",
            value, re.IGNORECASE,
        ) for value in values)
    )


def _markdown_table(rows: list[list[str]]) -> str:
    if not rows:
        return ""
    width = max(map(len, rows))
    padded = [[cell.replace("|", r"\|") for cell in row] + [""] * (width - len(row)) for row in rows]
    lines = ["| " + " | ".join(padded[0]) + " |", "| " + " | ".join(["---"] * width) + " |"]
    lines.extend("| " + " | ".join(row) + " |" for row in padded[1:])
    return "\n".join(lines)


def _markdown_blocks(content: str) -> list[ExtractedBlock]:
    content = re.sub(r"!\[[^\]]*\]\([^)]*\)|<img\b[^>]*>", "", content, flags=re.IGNORECASE)
    content = re.sub(
        r"<table\b[^>]*>.*?</table>", _html_table_markdown,
        content, flags=re.IGNORECASE | re.DOTALL,
    )
    blocks: list[ExtractedBlock] = []
    lines = content.splitlines()
    page = ""
    index = 0
    while index < len(lines):
        line = lines[index].strip()
        if page_match := re.search(r'<!--\s*PageNumber\s*=\s*"(\d+)"\s*-->', line):
            page = f"page {page_match[1]}"
        if not line or line.startswith("<!--"):
            index += 1
            continue
        locator = f"{page}, line {index + 1}".strip(", ")
        heading = re.match(r"^(#{1,9})\s+(.+)$", line)
        if heading:
            text = heading[2]
            if text.startswith("Sheet: "):
                sheet_rows = []
                row_indices = []
                index += 1
                while index < len(lines) and not lines[index].startswith("## Sheet: "):
                    if lines[index].strip():
                        sheet_rows.append(lines[index].split("\t"))
                        row_indices.append(len(row_indices) + 1)
                    index += 1
                blocks.append({
                    "kind": "sheet", "text": text[7:], "rows": sheet_rows,
                    "row_indices": row_indices, "locator": f"sheet {text[7:]}",
                })
                continue
            blocks.append({"kind": "heading", "text": text, "level": len(heading[1]), "locator": locator})
        elif line.startswith("|"):
            rows = []
            row_indices = []
            table_start = index + 1
            while index < len(lines) and lines[index].strip().startswith("|"):
                cells = [cell.strip() for cell in lines[index].strip().strip("|").split("|")]
                if not all(re.fullmatch(r":?-{3,}:?", cell) for cell in cells):
                    rows.append(cells)
                    row_indices.append(len(row_indices) + 1)
                index += 1
            blocks.append({
                "kind": "table", "rows": rows, "row_indices": row_indices,
                "locator": f"{page}, table at line {table_start}".strip(", "),
            })
            continue
        else:
            blocks.append({"kind": "paragraph", "text": line, "locator": locator})
        index += 1
    return blocks


class _TextHTMLParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.pieces: list[str] = []
        self.ignored = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in {"script", "style", "head"}:
            self.ignored += 1
        if tag in {"p", "div", "br", "tr", "li", "hr"}:
            self.pieces.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in {"script", "style", "head"}:
            self.ignored = max(0, self.ignored - 1)
        if tag in {"p", "div", "tr", "li"}:
            self.pieces.append("\n")

    def handle_data(self, data: str) -> None:
        if not self.ignored:
            self.pieces.append(data)


class _TableHTMLParser(_TextHTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.rows: list[list[str]] = []
        self.row: list[str] = []
        self.cell: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "tr":
            self.row = []
        elif tag in {"th", "td"}:
            self.cell = []
        elif tag == "br" and self.cell is not None:
            self.cell.append(" / ")

    def handle_endtag(self, tag: str) -> None:
        if tag in {"th", "td"} and self.cell is not None:
            self.row.append("".join(self.cell).strip())
            self.cell = None
        elif tag == "tr" and self.row:
            self.rows.append(self.row)

    def handle_data(self, data: str) -> None:
        if self.cell is not None:
            self.cell.append(data)


def _html_table_markdown(match: re.Match[str]) -> str:
    parser = _TableHTMLParser()
    parser.feed(match[0])
    return _markdown_table(parser.rows)


def _email_text(body: str) -> str:
    parser = _TextHTMLParser()
    parser.feed(body)
    text = "".join(parser.pieces)
    text = re.split(
        r"(?im)^\s*(?:--\s*$|kind regards\b|best regards\b|regards\b|sincerely\b|"
        r"sent from my\b|confidentiality (?:notice|disclaimer)\b|disclaimer\b|"
        r"this (?:e-?mail|message) (?:and|contains|is intended|is confidential)\b)",
        text, maxsplit=1,
    )[0]
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()]
    return "\n".join(line for line in lines if line)
