# Prompt 05: Submission Intake Agent

Implement the Submission Intake Agent as an L4 component operating only within schema guardrails.

Capabilities:
- Accept a synthetic bundle manifest containing broker slip, exposure schedule, loss triangle, and cat-model output artifacts.
- Classify artifacts, extract fields through an interface, normalize supported values, detect duplicates, and flag missing/invalid data.
- Preserve page/cell/record provenance for every extracted value.
- Calculate field and submission confidence using configurable deterministic rules for the prototype.
- Emit a versioned handoff contract or an exception.

Guardrails:
- Never infer absent values.
- Quarantine unsupported or suspicious files.
- Enforce file-size/type limits and malware-scan status placeholders.
- Make retries idempotent.

Add unit, contract, failure-path, and provenance tests.
