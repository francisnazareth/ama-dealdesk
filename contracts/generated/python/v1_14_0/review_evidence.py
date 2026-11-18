# Generated from schemas/v1.14.0/review-evidence.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ReviewActor(ContractModel):
    type: Literal["Agent", "Human", "System"]
    name: str | None
    userId: str | None
    upn: str | None
    roles: list[str]


class ReviewModel(ContractModel):
    kind: Literal["DETERMINISTIC", "MODEL", "NOT_CAPTURED"]
    deployment: str | None
    version: str | None
    promptVersion: str | None


class ValueSource(ContractModel):
    documentId: str | None = None
    fileName: str | None = None
    location: str | None = None
    excerpt: str | None = None
    documentUrl: str | None = None
    contentHash: str | None = None
    recordId: str | None = None
    engine: str | None = None
    engineVersion: str | None = None
    assumptionsVersion: str | None = None
    description: str | None = None
    inputs: list[str] | None = None
    approvalRef: str | None = None
    approvedBy: str | None = None


class HumanValueChange(ContractModel):
    actor: ReviewActor
    before: Any
    after: Any
    reason: str | None


class ValueProvenance(ContractModel):
    schemaVersion: Literal["1.14.0"]
    valueId: str
    treatyId: str
    runId: str
    artifactId: str
    path: str
    label: str
    value: Any
    unit: str | None
    sourceType: Literal["DOCUMENT", "ENGINE", "PRIOR_YEAR_RECORD", "UNDERWRITER_INPUT", "CONFIG"] | None
    sourceStatus: Literal["CAPTURED", "PARTIAL", "NOT_CAPTURED"]
    source: ValueSource
    producedBy: dict[str, Any]
    model: ReviewModel
    confidence: float | None = Field(..., ge=0, le=1)
    producedAt: datetime | None
    human: HumanValueChange | None


class GovernanceRuleResult(ContractModel):
    rule: str
    result: str
    message: str


class DecisionTrailEvent(ContractModel):
    schemaVersion: Literal["1.14.0"]
    eventId: str
    treatyId: str
    runId: str
    sequence: int = Field(..., ge=1)
    occurredAt: datetime
    recordedAt: datetime
    actor: ReviewActor
    action: str
    objectId: str | None
    before: Any
    after: Any
    reason: str | None
    model: ReviewModel
    governance: list[GovernanceRuleResult]
    valueIds: list[str]
    legacy: bool
    previousHash: str
    eventHash: str = Field(..., pattern="^sha256:[a-f0-9]{64}$")


class ReviewRun(ContractModel):
    runId: str
    submissionId: str | None
    firstRecordedAt: datetime


class TrailVerification(ContractModel):
    verified: bool
    eventCount: int = Field(..., ge=0)
    headHash: str
    brokenAt: int | None
    legacyEventCount: int = Field(..., ge=0)
    scope: Literal["Integrity since capture; imported history is not retroactively attested."]


class TreatyReviewEvidence(ContractModel):
    schemaVersion: Literal["1.14.0"]
    treatyId: str
    runs: list[ReviewRun]
    events: list[DecisionTrailEvent]
    verification: TrailVerification
