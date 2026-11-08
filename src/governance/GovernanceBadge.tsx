import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Download,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { governanceService } from "./governanceService";
import type { GovernanceFinding, GovernanceState } from "./types";

function StatusIcon({ status }: { status: GovernanceState["status"] }) {
  if (status === "RED") return <ShieldAlert />;
  if (status === "AMBER") return <AlertTriangle />;
  return <ShieldCheck />;
}

function Finding({
  finding,
  onAcknowledge,
}: {
  finding: GovernanceFinding;
  onAcknowledge: (finding: GovernanceFinding) => void;
}) {
  return (
    <article className={`governance-finding governance-finding-${finding.severity.toLowerCase()}`}>
      <header>
        <span>{finding.policyId}</span>
        <strong>{finding.policyTitle}</strong>
        <em>{finding.state}</em>
      </header>
      <p>{finding.message}</p>
      {finding.regulatoryBasis.length > 0 && (
        <small>{finding.regulatoryBasis.join(" · ")}</small>
      )}
      <footer>
        <a href={`#${finding.eventId}`}>{finding.eventId}</a>
        {finding.severity === "AMBER" && finding.state === "OPEN" && (
          <button onClick={() => onAcknowledge(finding)}>
            Acknowledge
          </button>
        )}
        {finding.severity === "RED" && finding.state === "OPEN" && (
          <span>Remediate the source event, then publish an event referencing this finding.</span>
        )}
      </footer>
    </article>
  );
}

export function GovernanceBadge({ treatyId }: { treatyId: string }) {
  const [state, setState] = useState<GovernanceState | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setState(await governanceService.getState(treatyId));
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Governance status unavailable.");
    }
  }, [treatyId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 5_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const acknowledge = async (finding: GovernanceFinding) => {
    const reason = window.prompt("Why is this AMBER finding acceptable?");
    if (!reason?.trim()) return;
    try {
      setState(
        await governanceService.acknowledge(
          treatyId,
          finding.findingId,
          reason.trim(),
        ),
      );
    } catch (acknowledgementError) {
      setError(
        acknowledgementError instanceof Error
          ? acknowledgementError.message
          : "The acknowledgement could not be recorded.",
      );
    }
  };

  const status = state?.status ?? "GREEN";
  return (
    <>
      <button
        className={`governance-badge governance-badge-${status.toLowerCase()}`}
        onClick={() => setOpen(true)}
        aria-label={`Governance status ${status}`}
      >
        <span className="governance-status-dot" aria-hidden="true" />
        <span>{status === "RED" ? "RED HOLD" : status}</span>
        {state && <em>{state.openFindings.length}</em>}
      </button>
      {open && (
        <div className="governance-drawer-scrim" role="presentation">
          <aside className="governance-drawer" aria-label="Model governance details">
            <header>
              <div>
                <span>Continuous oversight</span>
                <h2>Model Governance</h2>
                <p>{treatyId} · {state?.orchestrator ?? "RUNNING"}</p>
              </div>
              <button onClick={() => setOpen(false)} aria-label="Close governance drawer">
                <X />
              </button>
            </header>
            {error && <div className="inline-error"><AlertTriangle /> {error}</div>}
            <section className={`governance-drawer-status status-${status.toLowerCase()}`}>
              <StatusIcon status={status} />
              <div>
                <strong>{status === "RED" ? "Treaty on HOLD" : `${status} status`}</strong>
                <p>{state?.openFindings.length ?? 0} open findings · checkpoint {state?.checkpoint.lastSeq ?? 0}</p>
              </div>
            </section>
            <section>
              <h3>Open findings</h3>
              {state?.openFindings.length ? (
                state.openFindings.map((finding) => (
                  <Finding
                    key={finding.findingId}
                    finding={finding}
                    onAcknowledge={acknowledge}
                  />
                ))
              ) : (
                <div className="governance-empty"><CheckCircle2 /> No open findings</div>
              )}
            </section>
            <section>
              <h3>Status timeline</h3>
              <div className="governance-timeline">
                {state?.statusTimeline.map((item) => (
                  <div key={item.eventId}>
                    <span>{item.fromStatus}</span><ChevronRight /><strong>{item.toStatus}</strong>
                    <small>{item.action} · {new Date(item.timestamp).toLocaleString("en-GB")}</small>
                  </div>
                ))}
              </div>
            </section>
            <section>
              <h3>Release gates</h3>
              {state?.releaseGate.map((gate) => (
                <div className={`governance-gate governance-gate-${gate.decision.toLowerCase()}`} key={gate.eventId}>
                  <strong>{gate.decision}</strong>
                  <span>{new Date(gate.timestamp).toLocaleString("en-GB")}</span>
                </div>
              ))}
            </section>
            {state?.governanceRecord && (
              <button
                className="button secondary full"
                onClick={() => void governanceService.downloadRecord(treatyId)}
              >
                <Download /> Download governance record JSON
              </button>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
