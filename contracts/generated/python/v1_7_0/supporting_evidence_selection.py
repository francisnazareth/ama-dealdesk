# Generated from schemas/v1.7.0/supporting-evidence-selection.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class SupportingEvidenceSelection(ContractModel):
    id: str = Field(..., min_length=1)
    docType: Literal["SupportingEvidenceSelection"]
    partitionKey: str = Field(..., min_length=1)
    schemaVersion: Literal["1.0.0"]
    scenarioId: Literal["property-rmv", "agri-agravis"]
    treatyLineageId: str = Field(..., min_length=1)
    treatyId: str = Field(..., min_length=1)
    umr: str = Field(..., min_length=1)
    underwritingYear: JsonInteger = Field(..., ge=2000, le=2100)
    evidenceId: str = Field(..., pattern="^supporting-evidence-[a-f0-9]{64}$")
    supersedesSelectionId: str | None
    selectedAt: datetime
    selectedBy: str = Field(..., min_length=1)
    reason: str = Field(..., min_length=1)
    usage: Literal["demonstration"]
