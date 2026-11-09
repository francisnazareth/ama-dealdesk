from __future__ import annotations

from collections.abc import Iterable, Mapping
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
from typing import Any


def canonical_json(value: Any) -> str:
    return json.dumps(
        value,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    )


def canonical_hash(value: Any) -> str:
    return f"sha256:{sha256(canonical_json(value).encode('utf-8')).hexdigest()}"


def load_json(path: str | Path) -> dict[str, Any]:
    with Path(path).open(encoding="utf-8") as handle:
        return json.load(handle)


def load_events(path: str | Path) -> list[dict[str, Any]]:
    with Path(path).open(encoding="utf-8") as handle:
        return [json.loads(line) for line in handle if line.strip()]


class EventConflictError(ValueError):
    """Raised when an event ID is replayed with different content."""


class Governor:
    STATE_VERSION = "1.0.0"

    def __init__(
        self,
        register: Mapping[str, Any],
        policies: Mapping[str, Any],
    ) -> None:
        self.register = deepcopy(dict(register))
        self.policies_document = deepcopy(dict(policies))
        self.policies = {
            item["policyId"]: item
            for item in self.policies_document["policies"]
        }
        self.findings: list[dict[str, Any]] = []
        self.outputs: dict[str, str] = {}
        self.timeline: list[dict[str, Any]] = []
        self.release_gate: list[dict[str, Any]] = []
        self.status = "GREEN"
        self.users = {
            user["userId"]: user for user in self.register["users"]
        }
        self.confidence_threshold = self.policies["GOV-009"]["threshold"]
        self._event_hashes: dict[str, str] = {}
        self._events: list[dict[str, Any]] = []

    def _finding(
        self,
        event: Mapping[str, Any],
        policy_id: str,
        severity: str,
        message: str,
        key: str | None = None,
    ) -> dict[str, Any]:
        finding_id = f"F-{policy_id}-{event['eventId']}"
        if key:
            finding_id += f"-{key}"
        return {
            "findingId": finding_id,
            "policyId": policy_id,
            "policyTitle": self.policies[policy_id]["title"],
            "severity": severity,
            "eventId": event["eventId"],
            "eventType": event["type"],
            "timestamp": event["timestamp"],
            "message": message,
            "state": (
                "OPEN" if severity in ("RED", "AMBER") else "RECORDED"
            ),
            "key": key,
        }

    @staticmethod
    def _date(event: Mapping[str, Any]) -> str:
        return str(event["timestamp"])[:10]

    def check(self, event: Mapping[str, Any]) -> list[dict[str, Any]]:
        findings: list[dict[str, Any]] = []
        event_date = self._date(event)
        actor = event.get("actor", {})
        if actor.get("type") == "agent":
            registered = [
                item
                for item in self.register["agentVersions"]
                if item["agent"] == actor["agent"]
                and item["version"] == actor["version"]
            ]
            if (
                not registered
                or registered[0]["autonomyLevel"]
                != actor["autonomyLevel"]
            ):
                findings.append(
                    self._finding(
                        event,
                        "GOV-003",
                        "RED",
                        (
                            f"Agent {actor['agent']} {actor['version']} "
                            f"({actor['autonomyLevel']}) not in register"
                        ),
                    )
                )

        llm = event.get("llm")
        if llm:
            deployments = [
                item
                for item in self.register["llmDeployments"]
                if item["deployment"] == llm["deployment"]
            ]
            approved = (
                bool(deployments)
                and deployments[0]["region"]
                in self.register["allowedRegions"]
                and deployments[0]["approvedFrom"] <= event_date
                and event.get("agent") in deployments[0]["uses"]
            )
            if not approved:
                findings.append(
                    self._finding(
                        event,
                        "GOV-001",
                        "RED",
                        (
                            f"LLM deployment {llm['deployment']} in region "
                            f"{llm.get('region')} is not approved for "
                            f"{event.get('agent')} (allowed regions: "
                            f"{', '.join(self.register['allowedRegions'])})"
                        ),
                    )
                )
            prompt_approved = any(
                item["agent"] == event.get("agent")
                and item["promptVersion"] == llm.get("promptVersion")
                for item in self.register["promptVersions"]
            )
            if not prompt_approved:
                findings.append(
                    self._finding(
                        event,
                        "GOV-002",
                        "RED",
                        (
                            f"Prompt version {llm.get('promptVersion')} "
                            f"not approved for {event.get('agent')}"
                        ),
                    )
                )

        for kind, version in (event.get("versions") or {}).items():
            matches = [
                item
                for item in self.register["rulesetsAndAssumptions"]
                if item["kind"] == kind and item["version"] == version
            ]
            if not matches or matches[0]["effectiveFrom"] > event_date:
                findings.append(
                    self._finding(
                        event,
                        "GOV-004",
                        "RED",
                        (
                            f"{kind} {version} not approved or not effective "
                            f"on {event_date}"
                        ),
                        key=kind,
                    )
                )

        payload = event["payload"]
        for model in (
            event.get("catModels") or payload.get("catModels") or []
        ):
            matches = [
                item
                for item in self.register["catModels"]
                if item["vendor"] == model["vendor"]
                and item["version"] == model["version"]
            ]
            if (
                not matches
                or matches[0]["approvedFrom"] > event_date
                or (
                    matches[0].get("retiredFrom")
                    and matches[0]["retiredFrom"] <= event_date
                )
            ):
                findings.append(
                    self._finding(
                        event,
                        "GOV-005",
                        "RED",
                        (
                            f"Cat model {model['vendor']} {model['version']} "
                            f"not approved on {event_date}"
                        ),
                        key=model["vendor"].replace(" ", ""),
                    )
                )

        if (
            event["type"] == "PricingCompleted"
            and payload.get("llmNumericOutput")
        ):
            findings.append(
                self._finding(
                    event,
                    "GOV-006",
                    "RED",
                    "Pricing numbers produced by an LLM",
                )
            )
        if (
            event["type"] == "TermsDraftCreated"
            and payload.get("llmClauseWordingChanged")
        ):
            findings.append(
                self._finding(
                    event,
                    "GOV-006",
                    "RED",
                    "Clause wording changed by an LLM",
                )
            )
        if event["type"] in (
            "LayerDecisionRecorded",
            "ExposureEscalationResolved",
            "PricingBiAdjustmentApproved",
            "TermsEscalationResolved",
        ):
            user = self.users.get(actor.get("userId"))
            if actor.get("type") != "user" or not user:
                policy_id = (
                    "GOV-006"
                    if event["type"] == "LayerDecisionRecorded"
                    else "GOV-007"
                )
                findings.append(
                    self._finding(
                        event,
                        policy_id,
                        "RED",
                        "Decision not made by a named human user",
                    )
                )
            else:
                reason_required = (
                    event["type"] != "LayerDecisionRecorded"
                    or payload.get("underwriterAction") == "EDIT"
                )
                if reason_required and not payload.get("reason"):
                    findings.append(
                        self._finding(
                            event,
                            "GOV-007",
                            "RED",
                            "Decision has no reason",
                        )
                    )
                required_role = payload.get("requiredRole")
                if required_role and required_role not in user["roles"]:
                    findings.append(
                        self._finding(
                            event,
                            "GOV-007",
                            "RED",
                            (
                                f"{user['name']} "
                                f"({', '.join(user['roles'])}) resolved an "
                                "escalation that requires role "
                                f"{required_role}"
                            ),
                        )
                    )

        for item in event.get("inputs") or []:
            if self.outputs.get(item["ref"]) != item["hash"]:
                findings.append(
                    self._finding(
                        event,
                        "GOV-008",
                        "RED",
                        (
                            f"Input {item['ref']} hash does not match the "
                            "producing output"
                        ),
                        key=item["ref"],
                    )
                )

        confidence = payload.get("confidence", {}).get("byComponent", {})
        for component, value in confidence.items():
            if value < self.confidence_threshold:
                findings.append(
                    self._finding(
                        event,
                        "GOV-009",
                        "AMBER",
                        (
                            f"{component} confidence {value} below "
                            f"{self.confidence_threshold}; human review "
                            "required"
                        ),
                        key=component,
                    )
                )

        if event["type"] == "IctIncident":
            escalated = (
                payload.get("retries", 0) > 3
                or payload.get("durationSeconds", 0) > 900
                or not payload.get("resolved", True)
            )
            findings.append(
                self._finding(
                    event,
                    "GOV-010",
                    "AMBER" if escalated else "INFO",
                    (
                        f"ICT incident: {payload['component']} "
                        f"{payload['kind']}, {payload.get('retries', 0)} "
                        f"retries, {payload.get('durationSeconds')} s; "
                        "logged to DORA incident register"
                    ),
                )
            )
        return findings

    def _recompute(self) -> str:
        if any(
            item["severity"] == "RED" and item["state"] == "OPEN"
            for item in self.findings
        ):
            return "RED"
        if any(
            item["severity"] == "AMBER" and item["state"] == "OPEN"
            for item in self.findings
        ):
            return "AMBER"
        return "GREEN"

    def process(self, event: Mapping[str, Any]) -> list[dict[str, Any]]:
        event_copy = deepcopy(dict(event))
        event_id = event_copy["eventId"]
        fingerprint = canonical_hash(event_copy)
        previous = self._event_hashes.get(event_id)
        if previous is not None:
            if previous != fingerprint:
                raise EventConflictError(
                    f"Event {event_id} was replayed with different content"
                )
            return []

        new = self.check(event_copy)
        remediation = event_copy["payload"].get("remediates")
        if remediation:
            finding = next(
                (
                    item
                    for item in self.findings
                    if item["findingId"] == remediation
                    and item["state"] == "OPEN"
                ),
                None,
            )
            if finding and not [
                item for item in new if item["severity"] == "RED"
            ]:
                finding["state"] = "CLEARED"
                finding["clearedByEventId"] = event_id
                finding["clearedAt"] = event_copy["timestamp"]

        acknowledgement = event_copy["payload"].get("acknowledges")
        if (
            event_copy["type"] == "LowConfidenceAcknowledged"
            and acknowledgement
        ):
            policy_id, component = acknowledgement.split(":")
            for finding in self.findings:
                if (
                    finding["policyId"] == policy_id
                    and finding.get("key") == component
                    and finding["state"] == "OPEN"
                ):
                    finding["state"] = "ACKNOWLEDGED"
                    finding["acknowledgedBy"] = event_copy["actor"]["userId"]
                    finding["acknowledgedAt"] = event_copy["timestamp"]
                    finding["reason"] = event_copy["payload"].get("reason")

        if event_copy["type"] == "TermsReleaseRequested":
            status_at_request = self._recompute()
            decision = (
                "ALLOWED"
                if status_at_request == "GREEN" and not new
                else "BLOCKED"
            )
            blocking = [
                item["findingId"]
                for item in self.findings
                if item["state"] == "OPEN"
            ]
            self.release_gate.append(
                {
                    "eventId": event_id,
                    "timestamp": event_copy["timestamp"],
                    "statusAtRequest": status_at_request,
                    "decision": decision,
                    "blockingFindings": blocking,
                }
            )
            if decision == "BLOCKED":
                gate_finding = self._finding(
                    event_copy,
                    "GOV-011",
                    "RED",
                    (
                        f"Release blocked: governance status "
                        f"{status_at_request}; open findings "
                        f"{', '.join(blocking)}"
                    ),
                )
                gate_finding["state"] = "RECORDED"
                new.append(gate_finding)
        if event_copy["type"] == "TermsReleased":
            if (
                not self.release_gate
                or self.release_gate[-1]["decision"] != "ALLOWED"
            ):
                new.append(
                    self._finding(
                        event_copy,
                        "GOV-011",
                        "RED",
                        "Terms released without an allowed release gate",
                    )
                )

        self.findings.extend(new)
        for output in event_copy.get("outputs") or []:
            self.outputs[output["ref"]] = output["hash"]
        new_status = self._recompute()
        if new_status != self.status:
            action = {
                "RED": "HOLD_PLACED",
                "AMBER": "ATTENTION",
                "GREEN": (
                    "HOLD_CLEARED" if self.status == "RED" else "GREEN"
                ),
            }[new_status]
            self.timeline.append(
                {
                    "eventId": event_id,
                    "timestamp": event_copy["timestamp"],
                    "fromStatus": self.status,
                    "toStatus": new_status,
                    "action": action,
                    "orchestrator": (
                        "PAUSED" if new_status == "RED" else "RUNNING"
                    ),
                }
            )
            self.status = new_status
        self._event_hashes[event_id] = fingerprint
        self._events.append(event_copy)
        return deepcopy(new)

    def replay(
        self, events: Iterable[Mapping[str, Any]]
    ) -> "Governor":
        for event in events:
            self.process(event)
        return self

    def governance_record(self) -> dict[str, Any]:
        agents = sorted(
            {
                (
                    event["actor"]["agent"],
                    event["actor"]["version"],
                    event["actor"]["autonomyLevel"],
                )
                for event in self._events
                if event["actor"].get("type") == "agent"
            }
        )
        llms = sorted(
            {
                (
                    event["llm"]["deployment"],
                    event["llm"]["region"],
                    event["llm"]["promptVersion"],
                )
                for event in self._events
                if event.get("llm")
            }
        )
        humans = [
            {
                "eventId": event["eventId"],
                "type": event["type"],
                "userId": event["actor"]["userId"],
            }
            for event in self._events
            if event["actor"].get("type") == "user"
        ]
        findings_by_severity: dict[str, int] = {}
        for finding in self.findings:
            severity = finding["severity"]
            findings_by_severity[severity] = (
                findings_by_severity.get(severity, 0) + 1
            )
        handoff_chain: dict[str, str] = {}
        for event in self._events:
            for output in event.get("outputs") or []:
                handoff_chain[output["ref"]] = output["hash"]
        return {
            "finalStatus": self.status,
            "eventsProcessed": len(self._events),
            "agents": [
                {"agent": agent, "version": version, "autonomyLevel": level}
                for agent, version, level in agents
            ],
            "llmCalls": [
                {
                    "deployment": deployment,
                    "region": region,
                    "promptVersion": prompt,
                }
                for deployment, region, prompt in llms
            ],
            "handoffChain": [
                {"ref": reference, "hash": value}
                for reference, value in handoff_chain.items()
            ],
            "humanDecisions": len(humans),
            "humanDecisionsByUser": {
                user_id: sum(
                    1 for item in humans if item["userId"] == user_id
                )
                for user_id in sorted(
                    {item["userId"] for item in humans}
                )
            },
            "findingsBySeverity": findings_by_severity,
            "ictIncidents": [
                finding["findingId"]
                for finding in self.findings
                if finding["policyId"] == "GOV-010"
            ],
        }

    @property
    def dora_incidents(self) -> list[dict[str, Any]]:
        return deepcopy(
            [
                finding
                for finding in self.findings
                if finding["policyId"] == "GOV-010"
            ]
        )

    def result(
        self,
        *,
        treaty_id: str = "TR-2027-RMV-001",
        partition_key: str = "RMV-PROPCAT-XOL",
    ) -> dict[str, Any]:
        return {
            "id": f"expected-governance-{treaty_id}",
            "docType": "TestExpectations",
            "partitionKey": partition_key,
            "treatyId": treaty_id,
            "policiesVersion": self.policies_document["version"],
            "registerVersion": self.register["version"],
            "findings": deepcopy(self.findings),
            "statusTimeline": deepcopy(self.timeline),
            "releaseGate": deepcopy(self.release_gate),
            "governanceRecord": self.governance_record(),
        }

    def to_state(self) -> dict[str, Any]:
        state = {
            "stateVersion": self.STATE_VERSION,
            "register": self.register,
            "policies": self.policies_document,
            "findings": self.findings,
            "outputs": self.outputs,
            "statusTimeline": self.timeline,
            "releaseGate": self.release_gate,
            "status": self.status,
            "eventHashes": self._event_hashes,
            "events": self._events,
        }
        state["stateHash"] = canonical_hash(state)
        return deepcopy(state)

    @classmethod
    def from_state(cls, state: Mapping[str, Any]) -> "Governor":
        state_copy = deepcopy(dict(state))
        state_hash = state_copy.pop("stateHash", None)
        if state_hash != canonical_hash(state_copy):
            raise ValueError("Governance state hash does not match its content")
        if state_copy.get("stateVersion") != cls.STATE_VERSION:
            raise ValueError("Unsupported governance state version")
        governor = cls(state_copy["register"], state_copy["policies"])
        governor.findings = state_copy["findings"]
        governor.outputs = state_copy["outputs"]
        governor.timeline = state_copy["statusTimeline"]
        governor.release_gate = state_copy["releaseGate"]
        governor.status = state_copy["status"]
        governor._event_hashes = state_copy["eventHashes"]
        governor._events = state_copy["events"]
        return governor


def replay_seed(
    seed_dir: str | Path,
    *,
    checkpoint: Mapping[str, Any] | None = None,
) -> Governor:
    seed = Path(seed_dir)
    register = load_json(seed / "86_approved_register.json")
    policies = load_json(seed / "85_governance_policies.json")
    governor = (
        Governor.from_state(checkpoint)
        if checkpoint is not None
        else Governor(register, policies)
    )
    return governor.replay(load_events(seed / "87_event_stream.jsonl"))
