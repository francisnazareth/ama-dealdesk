# Generated from schemas/v1.3.0/terms-drafting-request.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TermsDraftingRequest(ContractModel):
    id: str
    docType: Literal["TermsDraftingRequest"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: int
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0"]
    requestId: str
    submissionId: str
    technicalPricingResultId: str
    correlationId: str
    createdAt: str
    treatyTermsRef: str
    clauseLibraryRef: str
    draftingRulesRef: str
    slipClauseReferences: list[str]
    slipClauseParameters: dict[str, Any]
    layerDecisions: list[dict[str, Any]]
    openIssues: list[str]
    imputedAccidentYears: list[int]
    ourProposedWrittenLinePct: float
    output: dict[str, Any]
    provenance: dict[str, Any]
