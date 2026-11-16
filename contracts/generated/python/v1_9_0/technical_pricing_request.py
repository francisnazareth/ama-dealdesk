# Generated from schemas/v1.9.0/technical-pricing-request.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class TechnicalPricingDocumentRequestEscalationResolutionsItem(ContractModel):
    rule: str
    scope: str
    underwriterAction: str
    note: str
    resolvedBy: str
    resolvedAt: str


class TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionVendorBFloodReplacement(ContractModel):
    apply: bool
    reason: str


class TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionVendorBTivGrossUp(ContractModel):
    apply: bool
    modelledTiv: JsonInteger
    scheduleTiv: JsonInteger
    basis: str | None = Field(None, min_length=1)


class TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionLossHistoryBackfillsItem(ContractModel):
    accidentYear: JsonInteger
    restatedIndexed: JsonInteger
    imputed: bool
    source: str
    event: str | None = Field(None, min_length=1)


class TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionVendorBBiGrossUp(ContractModel):
    apply: bool
    modelledTiv: JsonInteger = Field(..., ge=1)
    biTivExcluded: JsonInteger = Field(..., ge=0)


class TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstruction(ContractModel):
    vendorBFloodReplacement: TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionVendorBFloodReplacement
    vendorBTivGrossUp: TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionVendorBTivGrossUp
    lossHistoryBackfills: list[TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionLossHistoryBackfillsItem]
    openIssues: list[str]
    vendorBBiGrossUp: TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstructionVendorBBiGrossUp | None = None


class TechnicalPricingDocumentRequestExposureSummaryKeyAccount(ContractModel):
    name: str = Field(..., min_length=1)
    tivTotal: JsonInteger = Field(..., ge=0)
    shareOfTiv: float = Field(..., ge=0, le=1)


class TechnicalPricingDocumentRequestExposureSummary(ContractModel):
    tivTotal: JsonInteger
    tivPriorBound: JsonInteger
    tivDeltaPct: float
    keyAccount: TechnicalPricingDocumentRequestExposureSummaryKeyAccount | None = None


class TechnicalPricingDocumentRequestProvenance(ContractModel):
    agentName: str
    agentVersion: str
    rulesetVersion: str


class TechnicalPricingDocumentRequest(ContractModel):
    id: str
    docType: Literal["TechnicalPricingRequest"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: JsonInteger
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    requestId: str
    submissionId: str
    exposureReconstructionResultId: str
    exposureReconstructionResultVersion: JsonInteger
    correlationId: str
    createdAt: str
    treatyTermsRef: str
    catModelResultsRef: str
    lossHistoryRef: str
    priorTreatyTermsRef: str
    priorCatModelResultsRef: str
    pricingAssumptionsRef: str
    escalationResolutions: list[TechnicalPricingDocumentRequestEscalationResolutionsItem]
    adjustmentsFromExposureReconstruction: TechnicalPricingDocumentRequestAdjustmentsFromExposureReconstruction
    blockingIssues: list[Annotated[str, Field(min_length=1)]]
    exposureSummary: TechnicalPricingDocumentRequestExposureSummary
    provenance: TechnicalPricingDocumentRequestProvenance
    exposureBasis: dict[str, Any] | None = None


class TechnicalPricingHandoffRequestContextRateOnLineContextItem(ContractModel):
    layer: str = Field(..., min_length=1)
    proposedRateOnLine: float = Field(..., ge=0, le=1)
    priorRateOnLine: float = Field(..., ge=0, le=1)
    rateChangePct: float


class TechnicalPricingHandoffRequestContext(ContractModel):
    currentTiv: float
    priorBoundTiv: float
    exposureDeltaPct: float
    layerChanges: list[str]
    rateOnLineContext: list[TechnicalPricingHandoffRequestContextRateOnLineContextItem]


class TechnicalPricingHandoffRequest(ContractModel):
    id: str = Field(..., min_length=1)
    docType: Literal["TechnicalPricingRequest"]
    partitionKey: str = Field(..., min_length=1)
    schemaVersion: Literal["1.0.0"]
    requestId: str = Field(..., min_length=1)
    treatyId: str = Field(..., min_length=1)
    exposureReconstructionResultRef: str = Field(..., min_length=1)
    createdAt: datetime
    status: Literal["PENDING_IMPLEMENTATION"]
    context: TechnicalPricingHandoffRequestContext


class TechnicalPricingRequest(RootModel[TechnicalPricingDocumentRequest | TechnicalPricingHandoffRequest]):
    pass
