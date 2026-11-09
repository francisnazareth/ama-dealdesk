# Generated from schemas/v1.0.0/agent-message-envelope.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field
from .common import ArtifactReference


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AgentMessageEnvelope(ContractModel):
    schemaName: Literal["agent-message-envelope"]
    schemaVersion: Literal["1.0.0"]
    messageId: str = Field(..., min_length=1)
    messageType: Literal["treaty.orchestration.started", "exposure.reconstruction.requested", "technical.pricing.requested", "terms.drafting.requested"]
    correlationId: str = Field(..., min_length=1)
    causationId: str = Field(..., min_length=1)
    idempotencyKey: str = Field(..., min_length=1, max_length=128)
    sentAt: datetime
    sender: dict[str, Any]
    payload: dict[str, Any]
