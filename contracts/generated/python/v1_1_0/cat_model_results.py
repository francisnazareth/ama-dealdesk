# Generated from schemas/v1.1.0/cat-model-results.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CatModelResults(ContractModel):
    id: str
    docType: Literal["CatModelResults"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: int
    schemaVersion: Literal["1.0.0", "1.1.0"]
    usedForPricing: bool
    blendWeightVendorA: float
    lossPerspective: str
    currency: str
    runs: list[dict[str, Any]]
    oep: list[dict[str, Any]]
    aep: list[dict[str, Any]]
    aalByPeril: list[dict[str, Any]]
    aalTotal: dict[str, Any]
    layerLossCost: list[dict[str, Any]]
