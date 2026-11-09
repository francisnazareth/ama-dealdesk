# Generated from schemas/v1.5.0/governance-policies.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class GovernancePoliciesSeverityToStatus(ContractModel):
    RED: Literal["HOLD"]
    AMBER: Literal["ATTENTION"]
    INFO: Literal["OK"]


class GovernancePoliciesPoliciesItem(ContractModel):
    policyId: str = Field(..., pattern="^GOV-[0-9]{3}$")
    title: str = Field(..., min_length=1)
    severity: Literal["RED", "AMBER", "INFO"]
    appliesTo: str = Field(..., min_length=1)
    regulatoryBasis: list[Annotated[str, Field(min_length=1)]] | None = None
    threshold: float | None = Field(None, ge=0, le=1)
    escalatedSeverity: Literal["RED", "AMBER", "INFO"] | None = None


class GovernancePoliciesHoldRules(ContractModel):
    RED: str = Field(..., min_length=1)
    AMBER: str = Field(..., min_length=1)
    INFO: str = Field(..., min_length=1)


class GovernancePoliciesStatusRules(ContractModel):
    GREEN: str = Field(..., min_length=1)
    AMBER: str = Field(..., min_length=1)
    RED: str = Field(..., min_length=1)


class GovernancePolicies(ContractModel):
    id: str = Field(..., min_length=1)
    docType: Literal["GovernancePolicies"]
    partitionKey: Literal["config"]
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    version: str = Field(..., min_length=1)
    severityToStatus: GovernancePoliciesSeverityToStatus
    policies: list[GovernancePoliciesPoliciesItem] = Field(..., min_length=1)
    holdRules: GovernancePoliciesHoldRules
    statusRules: GovernancePoliciesStatusRules
