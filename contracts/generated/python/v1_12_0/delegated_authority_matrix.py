# Generated from schemas/v1.12.0/delegated-authority-matrix.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class DelegatedAuthorityMatrix(ContractModel):
    id: str = Field(..., min_length=1)
    docType: Literal["DelegatedAuthorityMatrix"]
    schemaVersion: Literal["1.12.0"]
    version: str = Field(..., min_length=1)
    effectiveFrom: date
    authorities: list[dict[str, Any]]
    approvers: list[dict[str, Any]]
    profiles: list[dict[str, Any]]
    demoResetAdministratorUpns: list[Annotated[str, Field(min_length=1)]]
    demoTreatyIds: list[Annotated[str, Field(min_length=1)]]
    participationDefaults: dict[str, Any]
