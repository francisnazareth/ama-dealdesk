import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, appendFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function hashCanonicalJson(value) {
  return `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}`;
}

export function createAuditEvent({
  treatyId,
  correlationId,
  type,
  actor,
  agent = null,
  payload = {},
  llm,
  versions,
  catModels,
  inputs,
  outputs,
  eventId = `evt-${randomUUID()}`,
  seq = 0,
  timestamp = new Date().toISOString(),
}) {
  return {
    eventId,
    seq,
    timestamp,
    treatyId,
    correlationId,
    type,
    actor,
    agent,
    payload,
    ...(llm ? { llm } : {}),
    ...(versions ? { versions } : {}),
    ...(catModels ? { catModels } : {}),
    ...(inputs ? { inputs } : {}),
    ...(outputs ? { outputs } : {}),
  };
}

export class IEventBus {
  subscribe() {
    throw new Error("IEventBus.subscribe must be implemented.");
  }

  publish() {
    throw new Error("IEventBus.publish must be implemented.");
  }
}

export class InProcessEventBus extends IEventBus {
  constructor({ runsDirectory = process.env.DATA_RUNS_DIR ?? join("data", "runs") } = {}) {
    super();
    this.runsDirectory = resolve(runsDirectory);
    this.subscribers = new Set();
    this.sequences = new Map();
    this.queues = new Map();
  }

  subscribe(handler) {
    this.subscribers.add(handler);
    return () => this.subscribers.delete(handler);
  }

  async publish(event) {
    const previous = this.queues.get(event.treatyId) ?? Promise.resolve();
    const current = previous.then(() => this.publishInOrder(event));
    this.queues.set(event.treatyId, current.catch(() => {}));
    return current;
  }

  async publishInOrder(event) {
    const seq = event.seq > 0
      ? event.seq
      : (this.sequences.get(event.treatyId) ?? 0) + 1;
    this.sequences.set(event.treatyId, Math.max(seq, this.sequences.get(event.treatyId) ?? 0));
    const canonical = { ...event, seq };
    const path = join(this.runsDirectory, "events", `${event.treatyId}.jsonl`);
    await mkdir(dirname(path), { recursive: true });
    await appendFile(path, `${JSON.stringify(canonical)}\n`, "utf8");
    for (const subscriber of this.subscribers) await subscriber(canonical);
    return canonical;
  }
}

export class ServiceBusEventBus extends IEventBus {
  constructor({
    topic = "atlas-audit",
    subscription = "governance",
  } = {}) {
    super();
    this.topic = topic;
    this.subscription = subscription;
  }

  subscribe() {
    throw new Error(
      `ServiceBusEventBus stub is not active; configure topic ${this.topic} and subscription ${this.subscription}.`,
    );
  }

  publish() {
    throw new Error("ServiceBusEventBus stub is not active.");
  }
}

function findingId(event, policyId, key) {
  return `F-${policyId}-${event.eventId}${key ? `-${key}` : ""}`;
}

export class GovernanceEngine {
  constructor(register, policies, snapshot) {
    this.register = register;
    this.policies = Object.fromEntries(
      policies.policies.map((policy) => [policy.policyId, policy]),
    );
    this.findings = snapshot?.findings ?? [];
    this.outputs = snapshot?.outputs ?? {};
    this.statusTimeline = snapshot?.statusTimeline ?? [];
    this.releaseGate = snapshot?.releaseGate ?? [];
    this.status = snapshot?.status ?? "GREEN";
    this.processedEventIds = new Set(snapshot?.processedEventIds ?? []);
    this.events = snapshot?.events ?? [];
    this.users = new Map(register.users.map((user) => [user.userId, user]));
  }

  finding(event, policyId, severity, message, key = null) {
    return {
      findingId: findingId(event, policyId, key),
      policyId,
      policyTitle: this.policies[policyId].title,
      severity,
      eventId: event.eventId,
      eventType: event.type,
      timestamp: event.timestamp,
      message,
      state: ["RED", "AMBER"].includes(severity) ? "OPEN" : "RECORDED",
      key,
    };
  }

  check(event) {
    const findings = [];
    const date = event.timestamp.slice(0, 10);
    const actor = event.actor ?? {};
    const payload = event.payload ?? {};
    if (actor.type === "agent") {
      const approved = this.register.agentVersions.find(
        (entry) =>
          entry.agent === actor.agent &&
          entry.version === actor.version,
      );
      if (!approved || approved.autonomyLevel !== actor.autonomyLevel) {
        findings.push(
          this.finding(
            event,
            "GOV-003",
            "RED",
            `Agent ${actor.agent} ${actor.version} (${actor.autonomyLevel}) not in register`,
          ),
        );
      }
    }
    if (event.llm) {
      const deployment = this.register.llmDeployments.find(
        (entry) => entry.deployment === event.llm.deployment,
      );
      const approved =
        deployment &&
        this.register.allowedRegions.includes(deployment.region) &&
        deployment.approvedFrom <= date &&
        deployment.uses.includes(event.agent);
      if (!approved) {
        findings.push(
          this.finding(
            event,
            "GOV-001",
            "RED",
            `LLM deployment ${event.llm.deployment} in region ${event.llm.region} is not approved for ${event.agent} (allowed regions: ${this.register.allowedRegions.join(", ")})`,
          ),
        );
      }
      if (
        !this.register.promptVersions.some(
          (entry) =>
            entry.agent === event.agent &&
            entry.promptVersion === event.llm.promptVersion,
        )
      ) {
        findings.push(
          this.finding(
            event,
            "GOV-002",
            "RED",
            `Prompt version ${event.llm.promptVersion} not approved for ${event.agent}`,
          ),
        );
      }
    }
    for (const [kind, version] of Object.entries(event.versions ?? {})) {
      const approved = this.register.rulesetsAndAssumptions.find(
        (entry) => entry.kind === kind && entry.version === version,
      );
      if (!approved || approved.effectiveFrom > date) {
        findings.push(
          this.finding(
            event,
            "GOV-004",
            "RED",
            `${kind} ${version} not approved or not effective on ${date}`,
            kind,
          ),
        );
      }
    }
    for (const model of event.catModels ?? payload.catModels ?? []) {
      const approved = this.register.catModels.find(
        (entry) =>
          entry.vendor === model.vendor &&
          entry.version === model.version,
      );
      if (
        !approved ||
        approved.approvedFrom > date ||
        (approved.retiredFrom && approved.retiredFrom <= date)
      ) {
        findings.push(
          this.finding(
            event,
            "GOV-005",
            "RED",
            `Cat model ${model.vendor} ${model.version} not approved on ${date}`,
            model.vendor.replaceAll(" ", ""),
          ),
        );
      }
    }
    if (event.type === "PricingCompleted" && payload.llmNumericOutput) {
      findings.push(
        this.finding(event, "GOV-006", "RED", "Pricing numbers produced by an LLM"),
      );
    }
    if (event.type === "TermsDraftCreated" && payload.llmClauseWordingChanged) {
      findings.push(
        this.finding(event, "GOV-006", "RED", "Clause wording changed by an LLM"),
      );
    }
    if (
      ["LayerDecisionRecorded", "ExposureEscalationResolved", "TermsEscalationResolved", "PricingBiAdjustmentApproved"].includes(
        event.type,
      )
    ) {
      const user = this.users.get(actor.userId);
      if (actor.type !== "user" || !user) {
        findings.push(
          this.finding(
            event,
            event.type === "LayerDecisionRecorded" ? "GOV-006" : "GOV-007",
            "RED",
            "Decision not made by a named human user",
          ),
        );
      } else {
        const reasonRequired =
          event.type !== "LayerDecisionRecorded" ||
          payload.underwriterAction === "EDIT";
        if (reasonRequired && !payload.reason) {
          findings.push(
            this.finding(event, "GOV-007", "RED", "Decision has no reason"),
          );
        }
        if (payload.requiredRole && !user.roles.includes(payload.requiredRole)) {
          findings.push(
            this.finding(
              event,
              "GOV-007",
              "RED",
              `${user.name} (${user.roles.join(", ")}) resolved an escalation that requires role ${payload.requiredRole}`,
            ),
          );
        }
      }
    }
    for (const input of event.inputs ?? []) {
      if (this.outputs[input.ref] !== input.hash) {
        findings.push(
          this.finding(
            event,
            "GOV-008",
            "RED",
            `Input ${input.ref} hash does not match the producing output`,
            input.ref,
          ),
        );
      }
    }
    for (const [component, confidence] of Object.entries(
      payload.confidence?.byComponent ?? {},
    )) {
      if (confidence < this.policies["GOV-009"].threshold) {
        findings.push(
          this.finding(
            event,
            "GOV-009",
            "AMBER",
            `${component} confidence ${confidence} below ${this.policies["GOV-009"].threshold}; human review required`,
            component,
          ),
        );
      }
    }
    if (event.type === "IctIncident") {
      const escalated =
        (payload.retries ?? 0) > 3 ||
        (payload.durationSeconds ?? 0) > 900 ||
        payload.resolved === false;
      findings.push(
        this.finding(
          event,
          "GOV-010",
          escalated ? "AMBER" : "INFO",
          `ICT incident: ${payload.component} ${payload.kind}, ${payload.retries ?? 0} retries, ${payload.durationSeconds} s; logged to DORA incident register`,
        ),
      );
    }
    return findings;
  }

  recomputeStatus() {
    if (this.findings.some((finding) => finding.severity === "RED" && finding.state === "OPEN")) {
      return "RED";
    }
    if (this.findings.some((finding) => finding.severity === "AMBER" && finding.state === "OPEN")) {
      return "AMBER";
    }
    return "GREEN";
  }

  process(event) {
    if (this.processedEventIds.has(event.eventId)) return [];
    const created = this.check(event);
    const remediation = event.payload?.remediates;
    if (remediation) {
      const finding = this.findings.find(
        (item) => item.findingId === remediation && item.state === "OPEN",
      );
      if (finding && !created.some((item) => item.severity === "RED")) {
        finding.state = "CLEARED";
        finding.clearedByEventId = event.eventId;
        finding.clearedAt = event.timestamp;
      }
    }
    const acknowledgement = event.payload?.acknowledges;
    if (event.type === "LowConfidenceAcknowledged" && acknowledgement) {
      const [policyId, key] = acknowledgement.split(":");
      for (const finding of this.findings) {
        if (
          finding.policyId === policyId &&
          finding.key === key &&
          finding.state === "OPEN"
        ) {
          finding.state = "ACKNOWLEDGED";
          finding.acknowledgedBy = event.actor.userId;
          finding.acknowledgedAt = event.timestamp;
          finding.reason = event.payload.reason;
        }
      }
    }
    if (event.type === "GovernanceFindingAcknowledged" && acknowledgement) {
      const finding = this.findings.find(
        (item) => item.findingId === acknowledgement && item.state === "OPEN",
      );
      if (finding?.severity === "AMBER" && event.payload.reason) {
        finding.state = "ACKNOWLEDGED";
        finding.acknowledgedBy = event.actor.userId;
        finding.acknowledgedAt = event.timestamp;
        finding.reason = event.payload.reason;
      }
    }
    if (event.type === "TermsReleaseRequested") {
      const status = this.recomputeStatus();
      const open = this.findings
        .filter((finding) => finding.state === "OPEN")
        .map((finding) => finding.findingId);
      const decision = status === "GREEN" && created.length === 0 ? "ALLOWED" : "BLOCKED";
      this.releaseGate.push({
        eventId: event.eventId,
        timestamp: event.timestamp,
        statusAtRequest: status,
        decision,
        blockingFindings: open,
      });
      if (decision === "BLOCKED") {
        const gateFinding = this.finding(
          event,
          "GOV-011",
          "RED",
          `Release blocked: governance status ${status}; open findings ${open.join(", ")}`,
        );
        gateFinding.state = "RECORDED";
        created.push(gateFinding);
      }
    }
    if (
      ["TermsReleased", "QuoteReleased", "TreatyBound"].includes(event.type) &&
      (!this.releaseGate.length ||
        this.releaseGate[this.releaseGate.length - 1].decision !== "ALLOWED")
    ) {
      created.push(
        this.finding(
          event,
          "GOV-011",
          "RED",
          "Terms released without an allowed release gate",
        ),
      );
    }
    this.findings.push(...created);
    for (const output of event.outputs ?? []) this.outputs[output.ref] = output.hash;
    const nextStatus = this.recomputeStatus();
    if (nextStatus !== this.status) {
      const action =
        nextStatus === "RED"
          ? "HOLD_PLACED"
          : nextStatus === "AMBER"
            ? "ATTENTION"
            : this.status === "RED"
              ? "HOLD_CLEARED"
              : "GREEN";
      this.statusTimeline.push({
        eventId: event.eventId,
        timestamp: event.timestamp,
        fromStatus: this.status,
        toStatus: nextStatus,
        action,
        orchestrator: nextStatus === "RED" ? "PAUSED" : "RUNNING",
      });
      this.status = nextStatus;
    }
    this.processedEventIds.add(event.eventId);
    this.events.push(event);
    return created;
  }

  record() {
    const agentKeys = new Set();
    const llmKeys = new Set();
    const humans = [];
    for (const event of this.events) {
      if (event.actor?.type === "agent") {
        agentKeys.add(
          JSON.stringify([
            event.actor.agent,
            event.actor.version,
            event.actor.autonomyLevel,
          ]),
        );
      }
      if (event.llm) {
        llmKeys.add(
          JSON.stringify([
            event.llm.deployment,
            event.llm.region,
            event.llm.promptVersion,
          ]),
        );
      }
      if (event.actor?.type === "user") {
        humans.push({
          eventId: event.eventId,
          type: event.type,
          userId: event.actor.userId,
        });
      }
    }
    const counts = {};
    for (const finding of this.findings) {
      counts[finding.severity] = (counts[finding.severity] ?? 0) + 1;
    }
    const byUser = {};
    for (const human of humans) {
      byUser[human.userId] = (byUser[human.userId] ?? 0) + 1;
    }
    return {
      finalStatus: this.status,
      eventsProcessed: this.events.length,
      agents: [...agentKeys]
        .map((value) => JSON.parse(value))
        .sort()
        .map(([agent, version, autonomyLevel]) => ({
          agent,
          version,
          autonomyLevel,
        })),
      llmCalls: [...llmKeys]
        .map((value) => JSON.parse(value))
        .sort()
        .map(([deployment, region, promptVersion]) => ({
          deployment,
          region,
          promptVersion,
        })),
      handoffChain: Object.entries(this.outputs).map(([ref, hash]) => ({ ref, hash })),
      humanDecisions: humans.length,
      humanDecisionsByUser: Object.fromEntries(
        Object.entries(byUser).sort(([left], [right]) => left.localeCompare(right)),
      ),
      findingsBySeverity: counts,
      ictIncidents: this.findings
        .filter((finding) => finding.policyId === "GOV-010")
        .map((finding) => finding.findingId),
    };
  }

  state(treatyId) {
    return {
      treatyId,
      status: this.status,
      hold: this.status === "RED",
      orchestrator: this.status === "RED" ? "PAUSED" : "RUNNING",
      openFindings: this.findings.filter((finding) => finding.state === "OPEN"),
      findings: this.findings,
      statusTimeline: this.statusTimeline,
      releaseGate: this.releaseGate,
      governanceRecord: this.events.some((event) => ["TermsReleased", "QuoteReleased", "TreatyBound"].includes(event.type))
        ? this.record()
        : null,
      doraIncidents: this.findings.filter(
        (finding) => finding.policyId === "GOV-010",
      ),
      checkpoint: {
        lastSeq: Math.max(0, ...this.events.map((event) => event.seq)),
        processedEventIds: [...this.processedEventIds],
      },
    };
  }

  snapshot() {
    return {
      status: this.status,
      findings: this.findings,
      outputs: this.outputs,
      statusTimeline: this.statusTimeline,
      releaseGate: this.releaseGate,
      processedEventIds: [...this.processedEventIds],
      events: this.events,
    };
  }
}

export async function replayGovernance(events, register, policies) {
  const engine = new GovernanceEngine(register, policies);
  for (const event of events) engine.process(event);
  return engine;
}

export async function loadGovernanceSeeds(
  seedDirectory = join(process.cwd(), "model-governance-seed"),
) {
  const [policies, register, config] = await Promise.all(
    [
      "85_governance_policies.json",
      "86_approved_register.json",
      "88_governance_agent_config.json",
    ].map(async (name) =>
      JSON.parse(await readFile(join(seedDirectory, name), "utf8")),
    ),
  );
  return { policies, register, config };
}

export async function loadAuditEvents(path) {
  return (await readFile(path, "utf8"))
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export class GovernanceWorker {
  constructor({
    bus,
    register,
    policies,
    runsDirectory = process.env.DATA_RUNS_DIR ?? join("data", "runs"),
  }) {
    this.bus = bus;
    this.register = register;
    this.policies = policies;
    this.runsDirectory = resolve(runsDirectory);
    this.engines = new Map();
    this.pendingLoads = new Map();
    this.listeners = new Map();
    this.unsubscribe = bus.subscribe((event) => this.process(event));
  }

  async load(treatyId) {
    if (this.engines.has(treatyId)) return this.engines.get(treatyId);
    if (this.pendingLoads.has(treatyId)) return this.pendingLoads.get(treatyId);
    const pending = (async () => {
      const statePath = join(
        this.runsDirectory,
        "governance",
        `${treatyId}.state.json`,
      );
      let snapshot;
      try {
        snapshot = JSON.parse(await readFile(statePath, "utf8")).snapshot;
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
      const engine = new GovernanceEngine(this.register, this.policies, snapshot);
      this.engines.set(treatyId, engine);
      return engine;
    })();
    this.pendingLoads.set(treatyId, pending);
    try {
      return await pending;
    } finally {
      this.pendingLoads.delete(treatyId);
    }
  }

  async process(event) {
    const engine = await this.load(event.treatyId);
    engine.process(event);
    await this.persist(event.treatyId, engine);
    for (const listener of this.listeners.get(event.treatyId) ?? []) {
      listener(engine.state(event.treatyId));
    }
    return engine.state(event.treatyId);
  }

  async persist(treatyId, engine) {
    const state = {
      ...engine.state(treatyId),
      policiesVersion: this.policies.version,
      registerVersion: this.register.version,
      snapshot: engine.snapshot(),
    };
    const statePath = join(
      this.runsDirectory,
      "governance",
      `${treatyId}.state.json`,
    );
    await mkdir(dirname(statePath), { recursive: true });
    await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    if (state.governanceRecord) {
      await writeFile(
        join(this.runsDirectory, "governance", `${treatyId}.record.json`),
        `${JSON.stringify(state.governanceRecord, null, 2)}\n`,
        "utf8",
      );
    }
  }

  state(treatyId) {
    return (
      this.engines.get(treatyId)?.state(treatyId) ?? {
        treatyId,
        status: "GREEN",
        hold: false,
        orchestrator: "RUNNING",
        openFindings: [],
        findings: [],
        statusTimeline: [],
        releaseGate: [],
        governanceRecord: null,
        doraIncidents: [],
        checkpoint: { lastSeq: 0, processedEventIds: [] },
      }
    );
  }

  subscribe(treatyId, listener) {
    const listeners = this.listeners.get(treatyId) ?? new Set();
    listeners.add(listener);
    this.listeners.set(treatyId, listeners);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) this.listeners.delete(treatyId);
    };
  }

  close() {
    this.unsubscribe();
  }
}

export function calculatePortfolioMetrics(states, events, config, now = new Date()) {
  const decisions = events.filter((event) => event.type === "LayerDecisionRecorded");
  const overrides = decisions.filter(
    (event) => event.payload?.underwriterAction === "EDIT",
  ).length;
  const belowTechnical = decisions.filter(
    (event) =>
      typeof event.payload?.agreedRateOnLine === "number" &&
      typeof event.payload?.technicalRateOnLine === "number" &&
      event.payload.agreedRateOnLine < event.payload.technicalRateOnLine,
  ).length;
  const confidenceEvents = events.filter(
    (event) => event.payload?.confidence?.byComponent,
  );
  const lowConfidence = confidenceEvents.filter((event) =>
    Object.values(event.payload.confidence.byComponent).some(
      (value) => value < 0.9,
    ),
  ).length;
  const weekAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const ictIncidents = events.filter(
    (event) =>
      event.type === "IctIncident" &&
      new Date(event.timestamp).getTime() >= weekAgo,
  ).length;
  const values = {
    underwriter_override_rate: decisions.length ? overrides / decisions.length : 0,
    agreed_below_technical_rate: decisions.length ? belowTechnical / decisions.length : 0,
    low_confidence_rate: confidenceEvents.length ? lowConfidence / confidenceEvents.length : 0,
    ict_incidents_per_week: ictIncidents,
  };
  const thresholds = new Map(
    config.portfolioMonitoring.map((item) => [item.metric, item.alertAbove]),
  );
  return {
    generatedAt: now.toISOString(),
    treatyCount: states.length,
    holds: states.filter((state) => state.status === "RED").length,
    metrics: Object.entries(values).map(([metric, value]) => ({
      metric,
      value,
      alertAbove: thresholds.get(metric),
      status: value > thresholds.get(metric) ? "ALERT" : "OK",
    })),
  };
}

export function scheduleDailyPortfolioMonitoring({
  worker,
  config,
  runsDirectory = process.env.DATA_RUNS_DIR ?? join("data", "runs"),
  onComplete,
}) {
  let lastRunDate = "";
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Zurich",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const runIfDue = async () => {
    const now = new Date();
    const parts = Object.fromEntries(
      formatter.formatToParts(now).map((part) => [part.type, part.value]),
    );
    const date = `${parts.year}-${parts.month}-${parts.day}`;
    if (parts.hour !== "02" || parts.minute !== "00" || date === lastRunDate) {
      return;
    }
    lastRunDate = date;
    const states = [...worker.engines.keys()].map((treatyId) =>
      worker.state(treatyId),
    );
    const events = [...worker.engines.values()].flatMap((engine) => engine.events);
    const report = calculatePortfolioMetrics(states, events, config, now);
    const output = {
      ...report,
      alerts: report.metrics.filter((metric) => metric.status === "ALERT"),
    };
    const path = join(resolve(runsDirectory), "governance", "portfolio-latest.json");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(output, null, 2)}\n`, "utf8");
    onComplete?.(output);
  };
  const timer = setInterval(() => {
    void runIfDue();
  }, 60_000);
  timer.unref?.();
  return () => clearInterval(timer);
}
