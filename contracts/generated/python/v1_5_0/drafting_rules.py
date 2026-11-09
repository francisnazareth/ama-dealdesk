# Generated from schemas/v1.5.0/drafting-rules.schema.json. Do not edit.
from datetime import date, datetime
from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field, RootModel, BeforeValidator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]


class DraftingRulesStandardVariants(ContractModel):
    terrorism: str


class DraftingRulesEscalateWhenItem(ContractModel):
    rule: str
    when: str


class DraftingRulesNotifyOnlyItem(ContractModel):
    rule: str
    when: str


class DraftingRulesSubjectivityRulesItem(ContractModel):
    whenOpenIssue: str | None = None
    text: str
    whenImputedYear: bool | None = None


class DraftingRulesPremium(ContractModel):
    minimumAndDepositPct: float
    adjustableOn: str
    roundRatesTo: JsonInteger


class DraftingRules(ContractModel):
    id: str
    docType: Literal["DraftingRules"]
    partitionKey: str
    schemaVersion: Literal["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]
    version: str
    clauseLibraryRef: str
    mandatoryClauses: list[str]
    standardVariants: DraftingRulesStandardVariants
    autoActions: list[str]
    escalateWhen: list[DraftingRulesEscalateWhenItem]
    notifyOnly: list[DraftingRulesNotifyOnlyItem]
    subjectivityRules: list[DraftingRulesSubjectivityRulesItem]
    premium: DraftingRulesPremium
    neverDo: list[str]
    changeLog: list[Annotated[str, Field(min_length=1)]] | None = Field(None, min_length=1)
