# Model Governance Agent: seed data (Rheinland Mutual, Property Cat XoL 2027)

Sample data for the Atlas Model Governance Agent. All parties, people, deployments and approval references are fictitious.
The agent runs in the background for the whole treaty lifecycle. It listens to every audit event from every agent and
every human decision, checks each one as it arrives, and can put a treaty on hold (L4: acts without asking).

## File map

| File | docType | What it is |
|---|---|---|
| 85_governance_policies.json | GovernancePolicies | 11 policies (GOV-001 to GOV-011) with severity, regulatory basis, hold and status rules. |
| 86_approved_register.json | ApprovedRegister | Approved LLM deployments and regions, prompt versions, agent versions and autonomy levels, rule sets, pricing engine and assumptions, clause library, cat model versions, users and roles. |
| 87_event_stream.jsonl | AuditEvent (one per line) | The full Rheinland Mutual run: 30 events from upload (5 Nov) to release (8 Nov). Replay it as if it were the live bus. |
| 88_governance_agent_config.json | AgentConfig | L4 autonomy, streaming and scheduled modes, portfolio monitoring thresholds, never-do list. |
| 99_expected_governance_result.json | TestExpectations | Golden output: findings, status timeline, release gate decisions, governance record. |
| reference_governor.py | (code) | Python reference. `python reference_governor.py <seed_dir> <out_dir>`. |

## What happens in the stream (expected)

| Time (UTC) | Event | Governance reaction | Status |
|---|---|---|---|
| 5 Nov 11:52 | Document Intelligence timeout, 2 retries | Logged to DORA incident register (INFO) | GREEN |
| 5 Nov 12:06 | Intake complete, loss history confidence 0.88 | AMBER: human review needed (threshold 0.90) | AMBER |
| 5 Nov 12:20 | Underwriter acknowledges with reason | Acknowledged | GREEN |
| 8 Nov 08:40 | Pricing narrative generated on `gpt-4.1-shared-eus2` (East US 2) | **RED HOLD**: data left EU/Switzerland; unapproved deployment | RED, orchestrator paused |
| 8 Nov 09:15 | Narrative regenerated on approved Switzerland North deployment | Remediation passes all checks; hold cleared | GREEN |
| 8 Nov 11:30 | Anna Keller (Underwriter) approves the Layer 1 below-technical referral | **RED HOLD**: needs SeniorUnderwriter role | RED |
| 8 Nov 11:35 | Release requested | **Release blocked** by the gate | RED |
| 8 Nov 12:05 | Markus Brunner (SeniorUnderwriter) approves the referral with a reason | Hold cleared | GREEN |
| 8 Nov 12:10 | Release requested again, then released | Gate allowed | GREEN |

Final status GREEN; 5 findings (1 INFO, 1 AMBER acknowledged, 2 RED cleared, 1 release block recorded).
Every other event passes: approved agents, prompts, rule sets, assumptions 2027.1, clause library 2026.4,
cat models 23.1.4 and 11.0.2 (MG-2026-044), intact hash chain, no LLM numbers or clause wording, named humans with reasons.

## Moving to Azure later
Agents publish audit events to an Azure Service Bus topic (`atlas-audit`); the governance agent has its own subscription.
Store findings and governance records in Cosmos DB (partition by treaty lineage) and keep the event log append-only
(immutable Blob Storage) for EU AI Act record-keeping and DORA incident reporting.
