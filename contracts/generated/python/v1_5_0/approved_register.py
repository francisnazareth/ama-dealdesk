# Generated from schemas/v1.5.0/approved-register.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class ApprovedRegisterLlmDeploymentsItem(ContractModel):
    deployment: str = Field(..., min_length=1)
    model: str = Field(..., min_length=1)
    region: str = Field(..., min_length=1)
    approvedRef: str = Field(..., min_length=1)
    approvedFrom: date
    uses: list[Annotated[str, Field(min_length=1)]]


class ApprovedRegisterKnownUnapprovedDeploymentsItem(ContractModel):
    deployment: str = Field(..., min_length=1)
    region: str = Field(..., min_length=1)
    note: str = Field(..., min_length=1)


class ApprovedRegisterPromptVersionsItem(ContractModel):
    agent: str = Field(..., min_length=1)
    promptVersion: str = Field(..., min_length=1)
    approvedRef: str = Field(..., min_length=1)


class ApprovedRegisterAgentVersionsItem(ContractModel):
    agent: str = Field(..., min_length=1)
    version: str = Field(..., pattern="^\\d+\\.\\d+\\.\\d+$")
    autonomyLevel: Literal["L1", "L2", "L3", "L4"]


class ApprovedRegisterRulesetsAndAssumptionsItem(ContractModel):
    kind: Literal["ExposureRules", "PricingEngine", "PricingAssumptions", "ClauseLibrary", "DraftingRules"]
    version: str = Field(..., min_length=1)
    approvedRef: str = Field(..., min_length=1)
    effectiveFrom: date


class ApprovedRegisterCatModelsItem(ContractModel):
    vendor: str = Field(..., min_length=1)
    version: str = Field(..., min_length=1)
    approvedRef: str = Field(..., min_length=1)
    approvedFrom: date
    retiredFrom: date | None = None


class ApprovedRegisterUsersItem(ContractModel):
    userId: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1)
    roles: list[Literal["Underwriter", "SeniorUnderwriter", "GroupLegal", "ModelRiskOfficer"]] = Field(..., min_length=1)


class ApprovedRegisterKnownUnapprovedPromptVersionsItem(ContractModel):
    agent: str = Field(..., min_length=1)
    promptVersion: str = Field(..., min_length=1)
    note: str = Field(..., min_length=1)


class ApprovedRegister(ContractModel):
    id: str = Field(..., min_length=1)
    docType: Literal["ApprovedRegister"]
    partitionKey: Literal["config"]
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    version: str = Field(..., min_length=1)
    owner: str = Field(..., min_length=1)
    note: str = Field(..., min_length=1)
    allowedRegions: list[Annotated[str, Field(min_length=1)]] = Field(..., min_length=1)
    llmDeployments: list[ApprovedRegisterLlmDeploymentsItem]
    knownUnapprovedDeployments: list[ApprovedRegisterKnownUnapprovedDeploymentsItem]
    promptVersions: list[ApprovedRegisterPromptVersionsItem]
    agentVersions: list[ApprovedRegisterAgentVersionsItem]
    rulesetsAndAssumptions: list[ApprovedRegisterRulesetsAndAssumptionsItem]
    catModels: list[ApprovedRegisterCatModelsItem]
    users: list[ApprovedRegisterUsersItem]
    knownUnapprovedPromptVersions: list[ApprovedRegisterKnownUnapprovedPromptVersionsItem] | None = None
    changeLog: list[Annotated[str, Field(min_length=1)]] | None = Field(None, min_length=1)
