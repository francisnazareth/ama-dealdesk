# Generated from schemas/v1.2.0/agent-config.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AgentConfig(ContractModel):
    id: str
    docType: Literal["AgentConfig"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0"]
    agentName: str
    autonomyLevel: str
    thresholds: dict[str, Any] | None = None
    levelsCompared: list[str] | None = None
    baseline: dict[str, Any] | None = None
    indexing: dict[str, Any] | None = None
    allowedActions: list[str] | None = None
    mustEscalate: list[str] | None = None
    neverDo: list[str]
    autonomyMeaning: str | None = None
    engine: dict[str, Any] | None = None
    llm: dict[str, Any] | None = None
    preconditions: list[str] | None = None
    mustFlag: list[str] | None = None
