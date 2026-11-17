# Generated from schemas/v1.12.0/terms-draft.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class TermsDraft(ContractModel):
    id: str
    docType: Literal["TermsDraft"]
    partitionKey: str
    treatyId: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0"]
    requestId: str
    correlationId: str
    status: str
    draftVersion: str
    clauseLibraryVersion: str
    draftingRulesVersion: str
    umr: str
    layers: list[dict[str, Any]]
    premium: dict[str, Any]
    clauses: list[dict[str, Any]]
    subjectivities: list[dict[str, Any]]
    changesVsSlip: list[dict[str, Any]]
    automaticActions: list[dict[str, Any]]
    escalations: list[dict[str, Any]]
    notifications: list[dict[str, Any]]
    document: dict[str, Any]
    ourProposedWrittenLinePct: float
    approvals: list[dict[str, Any]] | None = None
    auditEvents: list[dict[str, Any]] | None = None
    documentHash: str | str | None | str | str = None
    documentId: str | str | None | str | str = None
    provenance: dict[str, Any] | None = None
    releasedAt: None | str = None
    supersedesDraftId: str | None = None
    modelGovernanceRequestRef: str | None = None
    contractFields: dict[str, Any] | None = None
    referralResolutions: list[dict[str, Any]] | None = None
