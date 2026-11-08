# Generated from schemas/v1.2.0/terms-drafting-request.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TermsDraftingRequest(ContractModel):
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
    layers: list[dict[str, Any]]
    provenance: dict[str, Any]
