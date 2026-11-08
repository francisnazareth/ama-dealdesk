# Generated from schemas/v1.4.0/agent-config.schema.json. Do not edit.
from datetime import date, datetime
from typing import Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AgentConfig(ContractModel):
    id: str
    docType: Literal["AgentConfig"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0"]
    agentName: str
    autonomyLevel: str
    autonomyMeaning: str
    llm: dict[str, Any]
    preconditions: list[str]
    document: dict[str, Any]
    releaseGate: str
