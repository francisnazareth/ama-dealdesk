# Generated from schemas/v1.9.0/exposure-reconstruction-result.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class ExposureReconstructionResult(ContractModel):
    id: str = Field(..., min_length=1)
    docType: Literal["ExposureReconstructionResult"]
    partitionKey: str = Field(..., min_length=1)
    schemaVersion: Literal["1.0.0", "1.9.0"]
    resultId: str = Field(..., min_length=1)
    resultVersion: JsonInteger = Field(..., ge=1)
    requestId: str = Field(..., min_length=1)
    treatyId: str = Field(..., min_length=1)
    underwritingYear: JsonInteger = Field(..., ge=2000)
    submissionId: str | None = None
    intakeResultId: str | None = None
    intakeResultVersion: JsonInteger | None = None
    supersedesResultId: str | None = None
    status: Literal["AWAITING_UNDERWRITER_REVIEW", "COMPLETED_NO_ESCALATIONS", "BLOCKED_MISSING_PRIOR_DATA", "BLOCKED", "READY_FOR_PRICING"]
    blockedReason: str | None = None
    createdAt: datetime
    completedAt: str | None = None
    inputRefs: dict[str, str]
    summary: dict[str, Any]
    findings: list[dict[str, Any]]
    actions: list[dict[str, Any]]
    auditEvents: list[dict[str, Any]]
    pricingHandoffRef: str | None = None
    exposureBasis: dict[str, Any] | None = None
    reviewConfig: dict[str, Any] | None = None
