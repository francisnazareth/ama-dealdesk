export type GovernanceStatus = "GREEN" | "AMBER" | "RED";

export interface GovernanceFinding {
  findingId: string;
  policyId: string;
  policyTitle: string;
  severity: "INFO" | "AMBER" | "RED";
  eventId: string;
  eventType: string;
  timestamp: string;
  message: string;
  state: "OPEN" | "RECORDED" | "ACKNOWLEDGED" | "CLEARED";
  key: string | null;
  regulatoryBasis: string[];
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  reason?: string;
  clearedByEventId?: string;
  clearedAt?: string;
}

export interface GovernanceTimelineItem {
  eventId: string;
  timestamp: string;
  fromStatus: GovernanceStatus;
  toStatus: GovernanceStatus;
  action: string;
  orchestrator: "PAUSED" | "RUNNING";
}

export interface GovernanceGateDecision {
  eventId: string;
  timestamp: string;
  statusAtRequest: GovernanceStatus;
  decision: "ALLOWED" | "BLOCKED";
  blockingFindings: string[];
}

export interface GovernanceRecord {
  finalStatus: GovernanceStatus;
  eventsProcessed: number;
  agents: Array<{
    agent: string;
    version: string;
    autonomyLevel: string;
  }>;
  llmCalls: Array<{
    deployment: string;
    region: string;
    promptVersion: string;
  }>;
  handoffChain: Array<{ ref: string; hash: string }>;
  humanDecisions: number;
  humanDecisionsByUser: Record<string, number>;
  findingsBySeverity: Record<string, number>;
  ictIncidents: string[];
}

export interface GovernanceState {
  treatyId: string;
  status: GovernanceStatus;
  hold: boolean;
  orchestrator: "PAUSED" | "RUNNING";
  openFindings: GovernanceFinding[];
  findings: GovernanceFinding[];
  statusTimeline: GovernanceTimelineItem[];
  releaseGate: GovernanceGateDecision[];
  governanceRecord: GovernanceRecord | null;
  doraIncidents: GovernanceFinding[];
  checkpoint: {
    lastSeq: number;
    processedEventIds: string[];
  };
}

export interface GovernancePortfolio {
  generatedAt: string;
  treatyCount: number;
  holds: number;
  metrics: Array<{
    metric: string;
    value: number;
    alertAbove: number;
    status: "OK" | "ALERT";
  }>;
  treaties: Array<{
    treatyId: string;
    status: GovernanceStatus;
    hold: boolean;
    openFindings: number;
  }>;
  doraIncidents: GovernanceFinding[];
}
