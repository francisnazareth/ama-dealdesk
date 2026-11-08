# Generated from schemas/v1.1.0/technical-pricing-request.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TechnicalPricingRequest(ContractModel):
    id: str = Field(..., min_length=1)
    docType: Literal["TechnicalPricingRequest"]
    partitionKey: str = Field(..., min_length=1)
    schemaVersion: Literal["1.0.0"]
    requestId: str = Field(..., min_length=1)
    treatyId: str = Field(..., min_length=1)
    exposureReconstructionResultRef: str = Field(..., min_length=1)
    createdAt: datetime
    status: Literal["PENDING_IMPLEMENTATION"]
    context: dict[str, Any]
