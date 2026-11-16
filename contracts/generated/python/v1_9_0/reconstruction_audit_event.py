# Generated from schemas/v1.9.0/reconstruction-audit-event.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class ReconstructionAuditEvent(ContractModel):
    eventId: str = Field(..., min_length=1)
    eventType: Literal["er_request_received", "prior_resolved", "rule_evaluated", "action_taken", "escalation_created", "escalation_resolved", "result_saved", "pricing_handoff_published", "FindingStatusChanged", "ExposureBasisConfirmed"]
    occurredAt: datetime
    treatyId: str = Field(..., min_length=1)
    requestId: str = Field(..., min_length=1)
    findingId: str | None = None
    agent: dict[str, Any]
    details: dict[str, Any] | None = None
