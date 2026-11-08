# Generated from schemas/v1.1.0/loss-history.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class LossHistory(ContractModel):
    id: str
    docType: Literal["LossHistory"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: int
    schemaVersion: Literal["1.0.0", "1.1.0"]
    valuationDate: str
    indexBasisYear: int
    currency: str
    lossBasis: str
    eventThreshold: int
    events: list[dict[str, Any]]
    yearsWithNoEventAboveThreshold: list[int]
    developmentAgesMonths: list[int]
    incurredTriangle: list[dict[str, Any]]
    paidTriangle: list[dict[str, Any]]
    missingAccidentYears: list[int] | None = None
