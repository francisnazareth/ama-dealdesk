# Generated from schemas/v1.4.0/clause-library.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ClauseLibrary(ContractModel):
    id: str
    docType: Literal["ClauseLibrary"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0"]
    version: str
    effectiveFrom: str
    owner: str
    approvalRef: str
    note: str
    clauses: list[dict[str, Any]]
