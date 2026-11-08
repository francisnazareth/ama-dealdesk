# Generated from schemas/v1.4.0/reconstruction-audit-event.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ReconstructionAuditEvent(ContractModel):
    eventId: str = Field(..., min_length=1)
    eventType: Literal["er_request_received", "prior_resolved", "rule_evaluated", "action_taken", "escalation_created", "escalation_resolved", "result_saved", "pricing_handoff_published"]
    occurredAt: datetime
    treatyId: str = Field(..., min_length=1)
    requestId: str = Field(..., min_length=1)
    findingId: str | None = None
    agent: dict[str, Any]
    details: dict[str, Any] | None = None
