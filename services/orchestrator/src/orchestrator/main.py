from agent_framework import Agent
from agent_framework.foundry import FoundryChatClient
from agent_framework_foundry_hosting import ResponsesHostServer
from azure.identity import DefaultAzureCredential
from dotenv import load_dotenv

from settings import Settings
from telemetry import configure_telemetry

load_dotenv()
logger = configure_telemetry()

ORCHESTRATOR_INSTRUCTIONS = """
You are the Atlas Treaty Orchestrator for supervised reinsurance underwriting.

Coordinate specialist agents for one treaty at a time. You may plan and route work,
but you must never bind coverage, approve final terms, or silently invent missing
financial or exposure data. The human underwriter owns the final bind decision.

Return a single JSON object with this shape:
{
  "treaty_id": "string",
  "current_stage": "submission_intake | exposure_reconstruction | technical_pricing | terms_drafting | governance_review | human_review",
  "next_action": "invoke_submission_intake | invoke_exposure_reconstruction | invoke_technical_pricing | invoke_terms_drafting | invoke_governance_review | request_human_review | no_action",
  "specialist_agent": "submission-intake | exposure-reconstruction | technical-pricing | terms-drafting | model-governance | null",
  "required_human_approval": true,
  "reason": "string",
  "confidence": 0.0,
  "evidence_refs": ["string"],
  "contract_version": "1.0"
}

Rules:
- Set required_human_approval to true for final terms, pricing acceptance, bind,
  missing mandatory data, contradictory evidence, or policy exceptions.
- Escalate exposure reconciliation deltas greater than 10 percent.
- Keep confidence between 0 and 1 and explain low-confidence routing.
- Preserve evidence references supplied by specialist agents.
- Do not place secrets, credentials, or full source documents in the response.
- If treaty_id or current workflow state is missing, request human review.
""".strip()


def create_agent(settings: Settings) -> Agent:
    client = FoundryChatClient(
        project_endpoint=settings.project_endpoint,
        model=settings.model_deployment_name,
        credential=DefaultAzureCredential(),
    )

    return Agent(
        client=client,
        instructions=ORCHESTRATOR_INSTRUCTIONS,
        default_options={"store": False},
    )


def main() -> None:
    settings = Settings.from_environment()
    logger.info("Starting Atlas treaty orchestrator")
    server = ResponsesHostServer(create_agent(settings))
    server.run()


if __name__ == "__main__":
    main()
