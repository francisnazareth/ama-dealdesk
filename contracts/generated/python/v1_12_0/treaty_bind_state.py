# Generated from schemas/v1.12.0/treaty-bind-state.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class TreatyBindState(ContractModel):
    id: str = Field(..., min_length=1)
    docType: Literal["TreatyBindState"]
    schemaVersion: Literal["1.12.0"]
    partitionKey: str = Field(..., min_length=1)
    treatyId: str = Field(..., min_length=1)
    requestId: str = Field(..., min_length=1)
    revision: JsonInteger = Field(..., ge=0)
    approvalSequence: JsonInteger = Field(..., ge=0)
    status: Literal["UNDERWRITING", "PENDING_FOUR_EYES", "BOUND"]
    currentDraft: dict[str, Any]
    currentApprovalId: str | None
    requestedBy: dict[str, Any] | None
    requestedAt: datetime | None
    decision: dict[str, Any] | None
    boundSnapshot: dict[str, Any] | None
    auditEvents: list[dict[str, Any]]
