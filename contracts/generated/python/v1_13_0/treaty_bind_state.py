# Generated from schemas/v1.13.0/treaty-bind-state.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TreatyBindState(ContractModel):
    id: str = Field(..., min_length=1)
    docType: Literal["TreatyBindState"]
    schemaVersion: Literal["1.13.0"]
    partitionKey: str = Field(..., min_length=1)
    treatyId: str = Field(..., min_length=1)
    requestId: str = Field(..., min_length=1)
    revision: int = Field(..., ge=0)
    approvalSequence: int = Field(..., ge=0)
    status: Literal["DRAFT", "PENDING_FOUR_EYES", "QUOTE_APPROVED", "QUOTE_RELEASED", "FIRM_ORDER_RECEIVED", "BOUND"]
    currentDraft: dict[str, Any]
    currentApprovalId: str | None
    requestedBy: dict[str, Any] | None
    requestedAt: datetime | None
    decision: dict[str, Any] | None
    boundSnapshot: dict[str, Any] | None
    auditEvents: list[dict[str, Any]]
    approvedSnapshot: dict[str, Any] | None
    approvedTermsHash: str | None
    quoteRelease: dict[str, Any] | None
    firmOrder: dict[str, Any] | None
    outlookDraft: dict[str, Any] | None
    boundBy: dict[str, Any] | None
    boundAt: datetime | None
    reapprovalRequired: bool
