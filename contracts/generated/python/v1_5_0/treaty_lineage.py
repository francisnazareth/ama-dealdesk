# Generated from schemas/v1.5.0/treaty-lineage.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class TreatyLineageCedent(ContractModel):
    name: str
    country: str
    city: str
    division: str | None = Field(None, min_length=1)


class TreatyLineageTreatiesItem(ContractModel):
    underwritingYear: JsonInteger
    treatyId: str
    umr: str
    status: str
    inception: str
    expiry: str
    priorTreatyId: None | str


class TreatyLineage(ContractModel):
    id: str
    docType: Literal["TreatyLineage"]
    partitionKey: str
    treatyLineageId: str
    treatyId: None
    underwritingYear: None
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    cedent: TreatyLineageCedent
    programme: str
    territory: str
    currency: str
    treaties: list[TreatyLineageTreatiesItem]
    notes: str
