# Generated from schemas/v1.5.0/agent-config.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class ExposureReconstructionAgentConfigThresholds(ContractModel):
    exposureDeltaPct: float
    cellMaterialityMinTiv: JsonInteger
    brokerVsBoundTolerancePct: float
    modelVsScheduleTivTolerancePct: float
    modelledLossDeltaPct: float
    lossDevelopmentDeltaPct: float
    layerStructureChange: str
    keyAccountDeltaPct: float | None = Field(None, ge=0, le=1)
    keyAccountShareOfTivMax: float | None = Field(None, ge=0, le=1)


class ExposureReconstructionAgentConfigBaseline(ContractModel):
    primary: str
    secondary: str
    rule: str


class ExposureReconstructionAgentConfigIndexing(ContractModel):
    lossIndexFactor2026to2027: float


class ExposureReconstructionAgentConfig(ContractModel):
    id: str
    docType: Literal["AgentConfig"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    agentName: Literal["exposure-reconstruction"]
    autonomyLevel: Literal["L3"]
    thresholds: ExposureReconstructionAgentConfigThresholds
    levelsCompared: list[str]
    baseline: ExposureReconstructionAgentConfigBaseline
    indexing: ExposureReconstructionAgentConfigIndexing
    allowedActions: list[str]
    mustEscalate: list[str]
    neverDo: list[str]
    changeLog: list[Annotated[str, Field(min_length=1)]] | None = Field(None, min_length=1)


class TechnicalPricingAgentConfigEngineTolerance(ContractModel):
    money: JsonInteger
    ratio: float


class TechnicalPricingAgentConfigEngine(ContractModel):
    name: str
    version: str
    deterministic: bool
    tolerance: TechnicalPricingAgentConfigEngineTolerance
    changeLog: list[Annotated[str, Field(min_length=1)]] | None = Field(None, min_length=1)


class TechnicalPricingAgentConfigLlm(ContractModel):
    use: str
    deployment: str
    promptVersion: str
    rules: list[str]


class TechnicalPricingAgentConfig(ContractModel):
    id: str
    docType: Literal["AgentConfig"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    agentName: Literal["technical-pricing"]
    autonomyLevel: Literal["L2"]
    neverDo: list[str]
    autonomyMeaning: str
    engine: TechnicalPricingAgentConfigEngine
    llm: TechnicalPricingAgentConfigLlm
    preconditions: list[str]
    mustFlag: list[str]


class TermsDraftingAgentConfigLlm(ContractModel):
    use: str
    deployment: str
    promptVersion: str
    rules: list[str]


class TermsDraftingAgentConfigDocument(ContractModel):
    format: str
    trackedChanges: bool
    comments: bool
    commentAuthor: str
    watermark: str
    appendix: str


class TermsDraftingAgentConfig(ContractModel):
    id: str
    docType: Literal["AgentConfig"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    agentName: Literal["terms-drafting"]
    autonomyLevel: Literal["L3"]
    autonomyMeaning: str
    llm: TermsDraftingAgentConfigLlm
    preconditions: list[str]
    document: TermsDraftingAgentConfigDocument
    releaseGate: str


class ModelGovernanceAgentConfigMode(ContractModel):
    stream: str = Field(..., min_length=1)
    scheduled: str = Field(..., min_length=1)


class ModelGovernanceAgentConfigLlm(ContractModel):
    use: Literal["governance_record_summary_only"]
    deployment: str = Field(..., min_length=1)
    rules: list[Annotated[str, Field(min_length=1)]]


class ModelGovernanceAgentConfigPortfolioMonitoringItemVariant1(ContractModel):
    metric: Literal["underwriter_override_rate", "agreed_below_technical_rate", "low_confidence_rate"]
    alertAbove: float = Field(..., ge=0, le=1)


class ModelGovernanceAgentConfigPortfolioMonitoringItemVariant2(ContractModel):
    metric: Literal["ict_incidents_per_week"]
    alertAbove: JsonInteger = Field(..., ge=0)


class ModelGovernanceAgentConfig(ContractModel):
    id: str
    docType: Literal["AgentConfig"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    agentName: Literal["model-governance"]
    autonomyLevel: Literal["L4"]
    autonomyMeaning: str = Field(..., min_length=1)
    mode: ModelGovernanceAgentConfigMode
    llm: ModelGovernanceAgentConfigLlm
    portfolioMonitoring: list[ModelGovernanceAgentConfigPortfolioMonitoringItemVariant1 | ModelGovernanceAgentConfigPortfolioMonitoringItemVariant2]
    neverDo: list[Annotated[str, Field(min_length=1)]]


class AgentConfig(RootModel[ExposureReconstructionAgentConfig | TechnicalPricingAgentConfig | TermsDraftingAgentConfig | ModelGovernanceAgentConfig]):
    pass
