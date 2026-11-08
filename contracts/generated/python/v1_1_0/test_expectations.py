# Generated from schemas/v1.1.0/test-expectations.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TestExpectations(ContractModel):
    id: str
    docType: Literal["TestExpectations"]
    partitionKey: str
    treatyId: str
    findings: list[dict[str, Any]]
