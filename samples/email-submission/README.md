# Email intake demo documents

Copy the five input documents into this directory:

1. Broker slip (`.docx` or `.pdf`)
2. Exposure schedule (`.xlsx`)
3. Loss triangles (`.xlsx`)
4. Cat model outputs (`.xlsx`)
5. Supporting risk survey (`.docx` or `.pdf`)

Alternatively, copy the existing submission ZIP here. All supported documents in
this directory are sent; do not include both the ZIP and its unpacked documents.
The scripts ignore this README and unsupported extensions. Do not commit real
broker documents or confidential material.

With `ATLAS_INTAKE_KEY` configured on the server:

```powershell
.\scripts\send-test-submission.ps1 -BaseUrl https://your-app.azurewebsites.net -Key $env:ATLAS_INTAKE_KEY
```

```bash
bash scripts/send-test-submission.sh -BaseUrl https://your-app.azurewebsites.net -Key "$ATLAS_INTAKE_KEY"
```

Both accept `-MessageId`, defaulting to `<demo-001@caldova>`. Repeat the same ID
to verify `200 duplicate`; use a new ID to create a new submission.
The 30 MB limit applies to the whole JSON request, including base64 overhead.
