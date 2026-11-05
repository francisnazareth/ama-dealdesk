import asyncio
import logging

from agent_framework import Agent
from agent_framework.exceptions import AgentFrameworkException
from azure.core.exceptions import AzureError
from starlette.requests import Request
from starlette.responses import JSONResponse

MODEL_HEALTH_TIMEOUT_SECONDS = 30
MODEL_HEALTH_PROMPT = """
This is a service health check. Return the normal treaty orchestration JSON contract for:
- treaty_id: HEALTH-CHECK
- current_stage: governance_review
- all mandatory data is present
- no exceptions or contradictory evidence exist
- evidence_refs: ["health-check"]
Do not call tools or request human approval solely because this is a health check.
""".strip()


def create_model_health_handler(
    agent: Agent,
    model_deployment_name: str,
    logger: logging.Logger,
):
    async def model_health(_: Request) -> JSONResponse:
        try:
            response = await asyncio.wait_for(
                agent.run(MODEL_HEALTH_PROMPT),
                timeout=MODEL_HEALTH_TIMEOUT_SECONDS,
            )
        except TimeoutError:
            logger.exception("Foundry model health check timed out")
            return JSONResponse(
                {
                    "status": "unhealthy",
                    "model": model_deployment_name,
                    "error": "model_timeout",
                },
                status_code=503,
            )
        except (AgentFrameworkException, AzureError):
            logger.exception("Foundry model health check failed")
            return JSONResponse(
                {
                    "status": "unhealthy",
                    "model": model_deployment_name,
                    "error": "model_invocation_failed",
                },
                status_code=503,
            )

        model_response = response.text.strip()
        if not model_response:
            logger.error("Foundry model health check returned an empty response")
            return JSONResponse(
                {
                    "status": "unhealthy",
                    "model": model_deployment_name,
                    "error": "empty_model_response",
                },
                status_code=503,
            )

        return JSONResponse(
            {
                "status": "healthy",
                "model": model_deployment_name,
                "response": model_response,
            }
        )

    return model_health


def live(_: Request) -> JSONResponse:
    return JSONResponse({"status": "live"})
