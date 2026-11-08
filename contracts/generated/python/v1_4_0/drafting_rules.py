# Generated from schemas/v1.4.0/drafting-rules.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DraftingRules(ContractModel):
    id: str
    docType: Literal["DraftingRules"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0"]
    version: str
    clauseLibraryRef: str
    mandatoryClauses: list[str]
    standardVariants: dict[str, Any]
    autoActions: list[str]
    escalateWhen: list[dict[str, Any]]
    notifyOnly: list[dict[str, Any]]
    subjectivityRules: list[dict[str, Any]]
    premium: dict[str, Any]
    neverDo: list[str]
