# Generated from schemas/v1.1.0/agent-config.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AgentConfig(ContractModel):
    id: str
    docType: Literal["AgentConfig"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0"]
    agentName: str
    autonomyLevel: str
    thresholds: dict[str, Any]
    levelsCompared: list[str]
    baseline: dict[str, Any]
    indexing: dict[str, Any]
    allowedActions: list[str]
    mustEscalate: list[str]
    neverDo: list[str]
