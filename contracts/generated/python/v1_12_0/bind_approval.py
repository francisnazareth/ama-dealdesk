# Generated from schemas/v1.12.0/bind-approval.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class BindApproval(ContractModel):
    id: str = Field(..., min_length=1)
    docType: Literal["BindApproval"]
    schemaVersion: Literal["1.12.0"]
    partitionKey: str = Field(..., min_length=1)
    treatyId: str = Field(..., min_length=1)
    requestId: str = Field(..., min_length=1)
    stateId: str = Field(..., min_length=1)
    snapshot: dict[str, Any]
    termsHash: str = Field(..., pattern="^sha256:[a-f0-9]{64}$")
    breaches: list[dict[str, Any]]
    requestedBy: dict[str, Any]
    requestedAt: datetime
    assignedApprover: dict[str, Any]
    status: Literal["PENDING", "APPROVED", "REJECTED", "VOID"]
    decision: dict[str, Any] | None
    voidReason: str | None = Field(None, min_length=1)
