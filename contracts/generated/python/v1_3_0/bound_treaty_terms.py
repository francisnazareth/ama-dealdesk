# Generated from schemas/v1.3.0/bound-treaty-terms.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class BoundTreatyTerms(ContractModel):
    id: str
    docType: Literal["BoundTreatyTerms"]
    partitionKey: str
    treatyLineageId: str
    treatyId: str
    underwritingYear: int
    schemaVersion: Literal["1.0.0", "1.1.0"]
    umr: str
    cedent: dict[str, Any]
    broker: dict[str, Any]
    status: str
    boundDate: str
    leadReinsurer: str
    ourSignedLinePct: float
    period: dict[str, Any]
    currency: str
    layers: list[dict[str, Any]]
    programmeLimit: int
    programmeAttachment: int
    programmeTop: int
    gnpi: dict[str, Any]
    depositPremiumTotal100Pct: int
    hoursClauses: dict[str, Any]
    pricingBasis: dict[str, Any]
