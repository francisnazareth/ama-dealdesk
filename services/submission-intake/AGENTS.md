# Submission Intake Agent Guidance

This service is the deterministic boundary around the Atlas Submission Intake Agent.

- Keep Service Bus payloads compact and reference Blob artifacts instead of carrying files.
- Treat archive expansion, size limits, supported formats, hashes, retries, and dead-lettering
  as deterministic code.
- Send only Document Intelligence extraction text and artifact references to Foundry.
- Require typed, validated JSON from the model and fail explicitly when it is invalid.
- Never make binding or final underwriting decisions.
- Preserve `batch_id`, `treaty_id`, `correlation_id`, `SessionId`, and evidence references.
- Do not log document content, credentials, or sensitive model inputs.
- Add tests for every contract or archive-safety behavior change.

If you are in VS Code, read the vscode-microsoft-foundry skill first.
