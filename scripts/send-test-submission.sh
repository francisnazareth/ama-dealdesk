#!/usr/bin/env bash
set -euo pipefail
BaseUrl=""
Key=""
MessageId="<demo-001@caldova>"
while [[ $# -gt 0 ]]; do
  case "$1" in
    -BaseUrl|--base-url) BaseUrl="${2:?BaseUrl is required}"; shift 2 ;;
    -Key|--key) Key="${2:?Key is required}"; shift 2 ;;
    -MessageId|--message-id) MessageId="${2:?MessageId is required}"; shift 2 ;;
    *) echo "Usage: $0 -BaseUrl URL -Key KEY [-MessageId ID]" >&2; exit 2 ;;
  esac
done
[[ -n "$BaseUrl" && -n "$Key" ]] || { echo "BaseUrl and Key are required." >&2; exit 2; }
SampleDir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../sample-documents/nordmarsch-inputs" && pwd)"
if command -v cygpath >/dev/null 2>&1; then SampleDir="$(cygpath -w "$SampleDir")"; fi
export ATLAS_TEST_BASE_URL="$BaseUrl" ATLAS_TEST_KEY="$Key" ATLAS_TEST_MESSAGE_ID="$MessageId" ATLAS_TEST_SAMPLE_DIR="$SampleDir"
python3 - <<'PY'
import base64
import datetime
import json
import os
import pathlib
import sys
import urllib.error
import urllib.request

types = {
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pdf": "application/pdf", ".zip": "application/zip",
}
files = []
for path in sorted(pathlib.Path(os.environ["ATLAS_TEST_SAMPLE_DIR"]).iterdir()):
    if path.is_file() and path.suffix.lower() in types and path.name.lower() != "nordmarsch-seed-data.zip":
        content = path.read_bytes()
        files.append({"name": path.name, "contentType": types[path.suffix.lower()],
                      "size": len(content), "contentBytes": base64.b64encode(content).decode("ascii")})
if not files:
    sys.exit("No input documents found in sample-documents/nordmarsch-inputs.")
payload = {
    "source": "email", "internetMessageId": os.environ["ATLAS_TEST_MESSAGE_ID"],
    "from": "AndreL@Caldova27253403.OnMicrosoft.com", "to": "atlas-intake@alpenkreuz.ch", "cc": "",
    "subject": "Weserstein Versicherung AG - Property Cat XoL 1.1.2027 - Lead quote request - UMR B9999MRB2701401",
    "receivedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "umr": "B9999MRB2701401", "body": "<html><body>Demo renewal submission. Please review the attachments.</body></html>",
    "files": files,
}
body = json.dumps(payload).encode("utf-8")
if len(body) > 30 * 1024 * 1024:
    sys.exit("JSON payload exceeds 30 MB, including base64 overhead.")
request = urllib.request.Request(os.environ["ATLAS_TEST_BASE_URL"].rstrip("/") + "/api/intake/submissions",
                                 data=body, method="POST", headers={"Content-Type": "application/json",
                                 "x-atlas-intake-key": os.environ["ATLAS_TEST_KEY"]})
try:
    with urllib.request.urlopen(request, timeout=30) as response:
        print(response.read().decode("utf-8"))
except urllib.error.HTTPError as error:
    sys.exit(f"HTTP {error.code}: {error.read().decode('utf-8')}")
PY
