# Generated from schemas/v1.4.0/audit-event.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


references: TypeAlias = list[dict[str, Any]]


class AuditEvent(ContractModel):
    eventId: str = Field(..., min_length=1)
    seq: int = Field(..., ge=0)
    timestamp: datetime
    treatyId: str = Field(..., min_length=1)
    correlationId: str = Field(..., min_length=1)
    type: str = Field(..., min_length=1)
    actor: Any
    agent: str | None
    payload: dict[str, Any]
    llm: dict[str, Any] | None = None
    versions: dict[str, Any] | None = None
    catModels: list[dict[str, Any]] | None = None
    inputs: references | None = None
    outputs: references | None = None
