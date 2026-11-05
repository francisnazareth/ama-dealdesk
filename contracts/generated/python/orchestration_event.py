# Generated from schemas/v1.0.0/orchestration-event.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field
from .common import ArtifactReference, Issue


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class EventActor(ContractModel):
    type: Literal["agent", "service", "human"]
    id: str = Field(..., min_length=1)


class EventPayload(ContractModel):
    artifact: ArtifactReference | None = None
    issues: list[Issue] | None = None
    message: str | None = None


class OrchestrationEvent(ContractModel):
    schemaName: Literal["orchestration-event"]
    schemaVersion: Literal["1.0.0"]
    eventId: str = Field(..., min_length=1)
    eventType: Literal["intake.completed", "intake.blocked", "reconstruction.requested", "reconstruction.completed", "human.review_required"]
    submissionId: str = Field(..., min_length=1)
    correlationId: str = Field(..., min_length=1)
    causationId: str = Field(..., min_length=1)
    idempotencyKey: str = Field(..., min_length=1, max_length=128)
    occurredAt: datetime
    actor: EventActor
    payload: EventPayload
