import asyncio
import json
from unittest.mock import AsyncMock, MagicMock

import pytest
from agent_framework import Agent, AgentResponse, Message

from agent import analyze_submission
from contracts import IntakeAgentAnalysis


def analysis_payload() -> dict[str, object]:
    return {
        "batch_id": "batch-1",
        "treaty_id": "submission-1",
        "documents": [],
        "cross_document_checks": [],
        "bundle_complete": False,
        "missing_documents": ["broker_slip"],
        "contradictions": [],
        "needs_human_review": True,
        "review_reasons": ["Missing broker slip"],
        "confidence": 0.9,
        "agent_name": "Atlas Submission Intake Agent",
        "agent_version": "intake-2.0",
        "model_deployment": "test-model",
        "contract_version": "1.0",
    }


def invoke(agent: Agent) -> IntakeAgentAnalysis:
    return asyncio.run(analyze_submission(
        agent,
        batch_id="batch-1",
        treaty_id="submission-1",
        documents=[],
        model_deployment="test-model",
    ))


def test_requests_schema_and_reads_the_final_structured_response() -> None:
    response = AgentResponse(
        messages=[
            Message("assistant", ["Analyzing the supplied documents."]),
            Message("assistant", [json.dumps(analysis_payload())]),
        ],
        response_format=IntakeAgentAnalysis,
    )
    agent = MagicMock(spec=Agent)
    agent.run = AsyncMock(return_value=response)

    result = invoke(agent)

    assert result.batch_id == "batch-1"
    assert agent.run.call_args.kwargs["options"]["response_format"] is IntakeAgentAnalysis


@pytest.mark.parametrize("text", [
    '{"batch_id":"private unfinished response',
    json.dumps({**analysis_payload(), "confidence": 2}),
    "",
])
def test_invalid_model_output_is_retryable_without_logging_its_content(text: str) -> None:
    agent = MagicMock(spec=Agent)
    agent.run = AsyncMock(return_value=AgentResponse(
        messages=[Message("assistant", [text])],
        response_format=IntakeAgentAnalysis,
    ))

    with pytest.raises(RuntimeError, match="structured submission analysis") as error:
        invoke(agent)

    assert "private unfinished response" not in str(error.value)
    assert error.value.__suppress_context__
