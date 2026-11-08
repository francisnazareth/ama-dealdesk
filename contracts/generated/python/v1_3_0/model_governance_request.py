# Generated from schemas/v1.3.0/model-governance-request.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ModelGovernanceRequest(ContractModel):
    id: str
    docType: Literal["ModelGovernanceRequest"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0"]
    treatyId: str
    correlationId: str
    createdAt: str
    status: str
    results: list[dict[str, Any]]
