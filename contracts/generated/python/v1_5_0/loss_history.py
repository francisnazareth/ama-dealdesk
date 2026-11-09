# Generated from schemas/v1.5.0/loss-history.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class LossHistoryEventsItem(ContractModel):
    accidentYear: JsonInteger
    event: str
    dateOfLoss: str
    peril: str
    grossIncurredNominal: JsonInteger | None = Field(None, ge=0)
    grossIncurredIndexed: JsonInteger = Field(..., ge=0)
    keyAccountShareIndexed: dict[Annotated[str, Field(pattern="^KA-[A-Z0-9][A-Z0-9-]*$")], Annotated[JsonInteger, Field(ge=0)]] | None = None


class LossHistoryIncurredTriangleItem(ContractModel):
    accidentYear: JsonInteger
    cumulative: list[JsonInteger] | list[JsonInteger] | list[JsonInteger] | list[JsonInteger] | None | list[JsonInteger] | list[JsonInteger] | list[JsonInteger] | list[JsonInteger] | list[JsonInteger] | list[JsonInteger]
    status: str | None = None


class LossHistoryPaidTriangleItem(ContractModel):
    accidentYear: JsonInteger
    cumulative: list[JsonInteger] | list[JsonInteger] | list[JsonInteger] | list[JsonInteger] | None | list[JsonInteger] | list[JsonInteger] | list[JsonInteger] | list[JsonInteger] | list[JsonInteger] | list[JsonInteger]
    status: str | None = None


class LossHistory(ContractModel):
    id: str
    docType: Literal["LossHistory"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: JsonInteger
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    valuationDate: str
    indexBasisYear: JsonInteger
    currency: str
    lossBasis: str
    eventThreshold: JsonInteger
    events: list[LossHistoryEventsItem]
    yearsWithNoEventAboveThreshold: list[JsonInteger]
    developmentAgesMonths: list[JsonInteger]
    incurredTriangle: list[LossHistoryIncurredTriangleItem]
    paidTriangle: list[LossHistoryPaidTriangleItem]
    missingAccidentYears: list[JsonInteger] | None = None
