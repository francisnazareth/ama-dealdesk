# Generated from schemas/v1.5.0/terms-drafting-request.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class TermsDraftingDocumentRequestLayerDecisionsItem(ContractModel):
    layer: str
    proposedRateOnLine: float
    technicalRateOnLine: float
    recommendation: str
    counterOfferRateOnLine: float | float | None | None
    underwriterAction: str
    agreedRateOnLine: float
    reason: str | None | None | None
    decidedBy: str
    decidedAt: str


class TermsDraftingDocumentRequestOutput(ContractModel):
    fileName: str
    redlineBaseline: str
    author: str


class TermsDraftingDocumentRequestProvenance(ContractModel):
    agentName: str
    agentVersion: str
    engineVersion: str
    assumptionsVersion: str


class TermsDraftingDocumentRequest(ContractModel):
    id: str
    docType: Literal["TermsDraftingRequest"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: JsonInteger
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    requestId: str
    submissionId: str
    technicalPricingResultId: str
    correlationId: str
    createdAt: str
    treatyTermsRef: str
    clauseLibraryRef: str
    draftingRulesRef: str
    slipClauseReferences: list[str]
    slipClauseParameters: dict[str, dict[str, str | float | bool]]
    layerDecisions: list[TermsDraftingDocumentRequestLayerDecisionsItem]
    openIssues: list[str]
    imputedAccidentYears: list[JsonInteger]
    ourProposedWrittenLinePct: float
    output: TermsDraftingDocumentRequestOutput
    provenance: TermsDraftingDocumentRequestProvenance
    draftCreatedAt: datetime | None = None


class TermsDraftingHandoffRequestLayersItem(ContractModel):
    layer: str
    action: str
    agreedRateOnLine: float
    technicalRateOnLine: float
    proposedRateOnLine: float
    deviationFromTechnical: float
    reason: str
    decidedBy: str
    decidedAt: str


class TermsDraftingHandoffRequestProvenance(ContractModel):
    agentName: str
    agentVersion: str
    engineVersion: str
    assumptionsVersion: str


class TermsDraftingHandoffRequest(ContractModel):
    id: str
    docType: Literal["TermsDraftingRequest"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0"]
    requestId: str
    treatyId: str
    correlationId: str
    technicalPricingResultRef: str
    createdAt: str
    status: str
    layers: list[TermsDraftingHandoffRequestLayersItem]
    provenance: TermsDraftingHandoffRequestProvenance


class TermsDraftingRequest(RootModel[TermsDraftingDocumentRequest | TermsDraftingHandoffRequest]):
    pass
