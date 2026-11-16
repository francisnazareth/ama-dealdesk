# Generated from schemas/v1.9.0/escalation-resolution.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class EscalationResolution(ContractModel):
    resolutionId: str = Field(..., min_length=1)
    resultId: str = Field(..., min_length=1)
    findingId: str = Field(..., min_length=1)
    action: Literal["ACCEPTED", "QUERY_BROKER", "OVERRIDDEN", "OPEN", "NOTED", "LOAD_IN_PRICING", "ASK_BROKER", "SUBJECTIVITY"]
    comment: str = Field(..., min_length=0)
    resolvedBy: str = Field(..., min_length=1)
    resolvedAt: datetime
    oldStatus: Literal["OPEN", "NOTED", "LOAD_IN_PRICING", "ASK_BROKER", "SUBJECTIVITY"] | None = None
    actor: dict[str, Any] | None = None
