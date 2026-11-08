# Generated from schemas/v1.2.0/escalation-resolution.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class EscalationResolution(ContractModel):
    resolutionId: str = Field(..., min_length=1)
    resultId: str = Field(..., min_length=1)
    findingId: str = Field(..., min_length=1)
    action: Literal["ACCEPTED", "QUERY_BROKER", "OVERRIDDEN"]
    comment: str = Field(..., min_length=1)
    resolvedBy: str = Field(..., min_length=1)
    resolvedAt: datetime
