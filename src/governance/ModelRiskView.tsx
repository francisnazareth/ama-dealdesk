import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Download, ShieldCheck } from "lucide-react";
import type { DemoUser, TreatySubmission } from "../domain";
import { governanceService } from "./governanceService";
import type { GovernancePortfolio, GovernanceState } from "./types";

export function ModelRiskView({
  treaty,
  user,
}: {
  treaty: TreatySubmission;
  user: DemoUser;
}) {
  const [state, setState] = useState<GovernanceState | null>(null);
  const [portfolio, setPortfolio] = useState<GovernancePortfolio | null>(null);
  const [error, setError] = useState("");
  const isModelRiskOfficer = user.role === "Model Risk Reviewer";

  const load = useCallback(async () => {
    try {
      const current = await governanceService.getState(treaty.id);
      setState(current);
      if (isModelRiskOfficer) setPortfolio(await governanceService.getPortfolio());
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Governance data could not be loaded.");
    }
  }, [isModelRiskOfficer, treaty.id]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 5_000);
    return () => window.clearInterval(timer);
  }, [load]);

  return (
    <>
      <div className="section-header">
        <div>
          <span className="eyebrow">Model Governance Agent · L4 · continuous</span>
          <h1>Model governance</h1>
          <p>Background policy enforcement across every agent handoff and human decision.</p>
        </div>
        {state?.governanceRecord && (
          <button className="button secondary" onClick={() => void governanceService.downloadRecord(treaty.id)}>
            <Download /> Governance record
          </button>
        )}
      </div>
      {error && <div className="inline-error"><AlertTriangle /> {error}</div>}
      {state && (
        <>
          <section className={`governance-hero governance-hero-${state.status.toLowerCase()}`}>
            <ShieldCheck />
            <div>
              <strong>{state.status === "RED" ? "RED HOLD" : state.status}</strong>
              <p>{state.orchestrator} · {state.openFindings.length} open findings · {state.checkpoint.lastSeq} events processed</p>
            </div>
          </section>
          <div className="governance-page-grid">
            <section className="panel findings-surface">
              <div className="panel-heading"><div><span className="eyebrow">Treaty controls</span><h2>Findings</h2></div></div>
              {state.findings.map((finding) => (
                <div className={`governance-page-finding readable-finding-row severity-${finding.severity === "RED" ? "critical" : finding.severity === "AMBER" ? "warning" : "info"}`} key={finding.findingId}>
                  <span className={`pill pill-${finding.severity === "RED" ? "danger" : finding.severity === "AMBER" ? "warning" : "neutral"}`}>{finding.severity}</span>
                  <div><strong>{finding.policyId} · {finding.policyTitle}</strong><p>{finding.message}</p><small>{finding.state} · {finding.eventId}</small></div>
                </div>
              ))}
            </section>
            <section className="panel">
              <div className="panel-heading"><div><span className="eyebrow">Release control</span><h2>Gate history</h2></div></div>
              {state.releaseGate.map((gate) => (
                <div className="governance-page-gate" key={gate.eventId}>
                  <strong>{gate.decision}</strong>
                  <span>{gate.statusAtRequest} at request</span>
                  <small>{new Date(gate.timestamp).toLocaleString("en-GB")}</small>
                </div>
              ))}
            </section>
          </div>
        </>
      )}
      {isModelRiskOfficer && portfolio && (
        <>
          <div className="section-header governance-portfolio-header">
            <div><span className="eyebrow">Portfolio monitoring · daily 02:00 Europe/Zurich</span><h2>Model Risk portfolio</h2></div>
          </div>
          <section className="metric-grid">
            {portfolio.metrics.map((metric) => (
              <article className={`metric-card governance-metric-${metric.status.toLowerCase()}`} key={metric.metric}>
                <div className="metric-copy"><span>{metric.metric.replaceAll("_", " ")}</span><strong>{metric.metric.endsWith("rate") ? `${(metric.value * 100).toFixed(1)}%` : metric.value}</strong><small>Alert above {metric.alertAbove}</small></div>
              </article>
            ))}
          </section>
          <div className="governance-page-grid">
            <section className="panel">
              <div className="panel-heading"><h2>All treaties and holds</h2></div>
              {portfolio.treaties.map((item) => (
                <div className="governance-portfolio-row" key={item.treatyId}><strong>{item.treatyId}</strong><span>{item.status}</span><em>{item.openFindings} open</em></div>
              ))}
            </section>
            <section className="panel">
              <div className="panel-heading"><h2>DORA incident register</h2></div>
              {portfolio.doraIncidents.map((incident) => (
                <div className="governance-page-finding" key={incident.findingId}><AlertTriangle /><div><strong>{incident.eventId}</strong><p>{incident.message}</p></div></div>
              ))}
            </section>
          </div>
        </>
      )}
    </>
  );
}
