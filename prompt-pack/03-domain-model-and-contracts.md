# Prompt 03: Domain Model and Typed Contracts

Define the domain model and versioned schemas for:
- TreatySubmission, DocumentArtifact, ExtractedField, ProvenanceReference
- ExposureRecord, LossTriangle, CatModelRun, ReconciliationResult
- PricingAssumption, PricingScenario, PricingRecommendation
- Clause, TermsDraft, Redline, ExceptionCase
- AuthorityLimit, ApprovalTask, HumanDecision
- AgentRun, AgentHandoff, ModelInvocation, AuditEvent

Requirements:
- JSON Schema or Zod types.
- Currency, units, period, geography, peril, layer, attachment, exhaustion, and source metadata.
- Confidence at field and aggregate level.
- Distinguish source facts, normalized facts, calculated values, model recommendations, and human decisions.
- Version every contract.
- Include sample synthetic payloads and schema-validation tests.
- Reject unknown unsafe fields at trust boundaries.
