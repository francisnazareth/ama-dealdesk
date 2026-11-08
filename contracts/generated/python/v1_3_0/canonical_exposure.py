# Generated from schemas/v1.3.0/canonical-exposure.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CanonicalExposureDataset(ContractModel):
    id: str
    docType: Literal["CanonicalExposureDataset"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: int
    schemaVersion: Literal["1.0.0", "1.1.0"]
    datasetId: str
    source: str
    granularity: str
    currency: str
    unitMultiplier: int
    asAtDate: str
    inforceBasis: str
    sourceFiles: list[dict[str, Any]]
    records: list[dict[str, Any]]
    totals: dict[str, Any]
    gnpi: dict[str, Any]
    dataQuality: dict[str, Any]
    submissionId: str | None = None
