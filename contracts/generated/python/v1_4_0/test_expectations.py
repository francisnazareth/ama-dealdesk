# Generated from schemas/v1.4.0/test-expectations.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TestExpectations(ContractModel):
    id: str
    docType: Literal["TestExpectations"]
    partitionKey: str
    treatyId: str
    findings: list[dict[str, Any]] | None = None
    engineVersion: str | None = None
    assumptionsVersion: str | None = None
    tolerance: dict[str, Any] | None = None
    development: dict[str, Any] | None = None
    eventsUsed: list[dict[str, Any]] | None = None
    exposureAdjustments: list[dict[str, Any]] | None = None
    layers: list[dict[str, Any]] | None = None
    programme: dict[str, Any] | None = None
    rateChangeVsPrior: list[dict[str, Any]] | None = None
    sensitivities: list[dict[str, Any]] | None = None
    expectedFlags: list[dict[str, Any]] | None = None
