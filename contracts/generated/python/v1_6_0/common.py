# Generated from schemas/v1.6.0/common.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


Confidence: TypeAlias = float


Currency: TypeAlias = str


class Money(ContractModel):
    amount: float
    currency: Currency


class ProvenanceReference(ContractModel):
    documentId: str = Field(..., min_length=1)
    locator: str = Field(..., min_length=1)
    sourceHash: str = Field(..., pattern="^[a-f0-9]{64}$")
    extractedText: str | None = None
    confidence: Confidence | None = None


class Fact(ContractModel):
    name: str = Field(..., min_length=1)
    value: str | float | bool | None
    valueKind: Literal["source_fact", "normalized_fact", "calculated_value"]
    unit: str | None = None
    confidence: Confidence | None = None
    provenance: list[ProvenanceReference] = Field(..., min_length=1)


class Issue(ContractModel):
    id: str = Field(..., min_length=1)
    severity: Literal["info", "warning", "critical"]
    category: str = Field(..., min_length=1)
    message: str = Field(..., min_length=1)
    blocking: bool
    fieldPath: str | None = None
    evidenceRefs: list[str] | None = Field(default_factory=list)


class ArtifactReference(ContractModel):
    artifactId: str = Field(..., min_length=1)
    schemaName: str = Field(..., min_length=1)
    schemaVersion: Literal["1.0.0", "1.6.0", "1.8.0"]
    uri: str
    sha256: str = Field(..., pattern="^[a-f0-9]{64}$")
