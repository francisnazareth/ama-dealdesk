# Generated from schemas/v1.4.0/treaty-lineage.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TreatyLineage(ContractModel):
    id: str
    docType: Literal["TreatyLineage"]
    partitionKey: str
    treatyLineageId: str
    treatyId: None
    underwritingYear: None
    schemaVersion: Literal["1.0.0", "1.1.0"]
    cedent: dict[str, Any]
    programme: str
    territory: str
    currency: str
    treaties: list[dict[str, Any]]
    notes: str
