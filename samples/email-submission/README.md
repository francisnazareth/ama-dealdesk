# Email intake demo documents

The source of truth is [sample-documents/nordmarsch-inputs](../../sample-documents/nordmarsch-inputs/).
Do not copy broker documents here. Both demo senders read the five native Office
attachments directly from that folder; seed JSON, archives and design images
are not attachments. Use their source-directory option for a different corpus.

With `ATLAS_INTAKE_KEY` configured on the server:

```powershell
.\scripts\send-test-submission.ps1 -BaseUrl https://your-app.azurewebsites.net -Key $env:ATLAS_INTAKE_KEY
```

```bash
bash scripts/send-test-submission.sh -BaseUrl https://your-app.azurewebsites.net -Key "$ATLAS_INTAKE_KEY"
```

Both accept `-MessageId`. Repeat the same ID
to verify `200 duplicate`; use a new ID to create a new submission.
The 30 MB limit applies to the whole JSON request, including base64 overhead.
