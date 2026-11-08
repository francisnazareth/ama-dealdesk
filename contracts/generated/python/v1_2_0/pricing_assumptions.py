# Generated from schemas/v1.2.0/pricing-assumptions.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PricingAssumptions(ContractModel):
    id: str
    docType: Literal["PricingAssumptions"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0"]
    version: str
    effectiveFrom: str
    approvedBy: str
    approvalRef: str
    lineOfBusiness: str
    territory: str
    experience: dict[str, Any]
    exposure: dict[str, Any]
    credibility: dict[str, Any]
    loadings: dict[str, Any]
    recommendation: dict[str, Any]
    sensitivities: list[dict[str, Any]]
