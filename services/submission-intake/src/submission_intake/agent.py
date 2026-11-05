import json

from agent_framework import Agent
from agent_framework.foundry import FoundryChatClient
from azure.identity import DefaultAzureCredential

from contracts import IntakeAgentAnalysis
from settings import Settings

INTAKE_AGENT_INSTRUCTIONS = """
You are the Atlas Submission Intake Agent for supervised reinsurance underwriting.

You receive deterministic text extraction results for one submission batch. Classify each
document, normalize the bundle at a semantic level, identify missing expected documents or
fields, flag contradictions, and recommend human review when evidence is incomplete or
ambiguous. Never invent values and never make a bind decision.

Return only one JSON object with this exact shape:
{
  "batch_id": "string",
  "treaty_id": "string",
  "documents": [
    {
      "file_name": "string",
      "document_type": "submission_form | slip | exposure_schedule | loss_run | wording | financial_statement | correspondence | other",
      "summary": "string",
      "confidence": 0.0,
      "missing_fields": ["string"],
      "evidence_refs": ["string"]
    }
  ],
  "bundle_complete": false,
  "missing_documents": ["string"],
  "contradictions": ["string"],
  "needs_human_review": true,
  "review_reasons": ["string"],
  "confidence": 0.0,
  "contract_version": "1.0"
}

Rules:
- Keep all confidence values between 0 and 1.
- Preserve the supplied batch_id, treaty_id, file names, and evidence references.
- Treat missing mandatory treaty identity, period, limits, attachment, currency, exposure,
  or loss-history information as requiring human review.
- Treat contradictions between documents as requiring human review.
- Do not include document text, credentials, personal data, or secrets in summaries.
- Do not use markdown fences or any text outside the JSON object.
""".strip()


def create_intake_agent(
    settings: Settings,
    credential: DefaultAzureCredential,
) -> Agent:
    client = FoundryChatClient(
        project_endpoint=settings.project_endpoint,
        model=settings.model_deployment_name,
        credential=credential,
    )
    return Agent(
        client=client,
        instructions=INTAKE_AGENT_INSTRUCTIONS,
        default_options={"store": False},
    )


async def analyze_submission(
    agent: Agent,
    *,
    batch_id: str,
    treaty_id: str,
    documents: list[dict[str, object]],
) -> IntakeAgentAnalysis:
    prompt = json.dumps(
        {
            "batch_id": batch_id,
            "treaty_id": treaty_id,
            "documents": documents,
        },
        ensure_ascii=True,
    )
    response = await agent.run(prompt)
    if not response.text or not response.text.strip():
        raise RuntimeError("Foundry returned an empty submission analysis.")
    return IntakeAgentAnalysis.model_validate_json(response.text)
