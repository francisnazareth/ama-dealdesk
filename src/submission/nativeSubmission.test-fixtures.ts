import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { SubmissionCardBrief } from "./types";

export interface NativeSubmissionFixture {
  brief: SubmissionCardBrief;
  terms: unknown;
  files: string[];
}

export function nativeSubmissionFixtures(): {
  primary: NativeSubmissionFixture;
  other: NativeSubmissionFixture;
  cardAlternate: NativeSubmissionFixture;
} {
  const interpreter = join("services", "submission-intake", "src", "submission_intake", ".venv",
    process.platform === "win32" ? "Scripts" : "bin", process.platform === "win32" ? "python.exe" : "python");
  const script = `
import json, re, sys
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
sys.path.insert(0, str(Path("services") / "submission-intake" / "src" / "submission_intake"))
from archive import validate_document
from document_intelligence import DocumentExtractor
from normalization import normalize_documents
from submission_brief import build_submission_brief
folder = Path("sample-documents") / "nordmarsch-inputs"
paths = sorted(p for p in folder.iterdir() if p.suffix in (".docx", ".xlsx"))
assert len(paths) == 5
extractor = DocumentExtractor(None, None)
assert extractor._client is None
ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
def build(profile, submission_id):
    documents = []
    for path in paths:
        content = path.read_bytes()
        if profile != "primary":
            output = BytesIO()
            with ZipFile(BytesIO(content)) as original, ZipFile(output, "w") as modified:
                for name in original.namelist():
                    part = original.read(name)
                    if name.endswith(".xml"):
                        root = ET.fromstring(part)
                        for node in root.iter():
                            if node.tag.endswith("}t") and node.text:
                                node.text = node.text.replace("Weserstein", "Harbour").replace("B9999MRB2701401", "B4444ALT3300001")
                                if profile == "other":
                                    node.text = node.text.replace("2026", "2032").replace("2027", "2033")
                                    node.text = node.text.replace("7 December", "2 November").replace("11 December", "9 November").replace("18 December", "16 November")
                                else:
                                    node.text = re.sub(r"\\b1 January 2027\\b", "1 April 2027", node.text)
                        if profile == "card" and name == "word/document.xml":
                            for row in root.findall(".//w:tr", ns):
                                cells = row.findall("w:tc", ns)
                                label = "".join(cells[0].itertext()) if cells else ""
                                updates = {1: "100.0", 3: "220.0"} if label == "Layer 4" else {1: "205.0", 3: "220.0"} if label == "Total" else {}
                                for index, value in updates.items():
                                    nodes = cells[index].findall(".//w:t", ns)
                                    assert len(nodes) == 1
                                    nodes[0].text = value
                        part = ET.tostring(root, encoding="utf-8", xml_declaration=True)
                    modified.writestr(name, part)
            content = output.getvalue()
        file_name = path.name if profile == "primary" else path.name.replace("Weserstein", "Harbour")
        documents.append(validate_document(file_name, content))
    normalized = normalize_documents(documents, submission_id=submission_id)
    brief = build_submission_brief(normalized, [extractor.extract(doc) for doc in documents], submission_id=submission_id)
    brief["status"] = "briefReady"
    return {"brief": brief, "terms": normalized["treatyTerms"],
            "files": [p.name if profile == "primary" else p.name.replace("Weserstein", "Harbour") for p in paths]}
print(json.dumps({"primary": build("primary", "VOICE-REAL"), "other": build("other", "OTHER-TREATY"),
                 "cardAlternate": build("card", "CARD-ALTERNATE")}))
`;
  const execution = spawnSync(existsSync(interpreter) ? resolve(interpreter) : "python", ["-c", script], {
    encoding: "utf8", maxBuffer: 3 * 1024 * 1024, timeout: 30_000,
  });
  if (execution.error || execution.status !== 0) {
    throw new Error(`Offline native fixture generation failed: ${execution.error ?? execution.stderr}`);
  }
  return JSON.parse(execution.stdout);
}
