import { useEffect, useState } from "react";
import { CalendarDays, Mail, MessagesSquare } from "lucide-react";
import { BrokerContextError, loadBrokerContext, type BrokerContext, type BrokerContextDiagnostics, type BrokerContextLoader, type BrokerContextSource } from "./brokerContextService";
import "./BrokerRelationshipPanel.css";

const icons = { email: Mail, teams: MessagesSquare, meeting: CalendarDays };
const types = { email: "Email", teams: "Teams chat / channel", meeting: "Meeting" };
const formatDate = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function SourceLink({ source }: { source: BrokerContextSource }) {
  const Icon = icons[source.type];
  return <a href={source.url} target="_blank" rel="noopener noreferrer" title={source.date ? formatDate(source.date) : undefined}>
    <Icon size={14} aria-label={types[source.type]} />
    <span><span className="broker-relationship-source-meta">{types[source.type]} · {source.sender || "Sender unavailable"}</span>{source.title}</span>
  </a>;
}

export function BrokerRelationshipPanel({ submissionId, load = loadBrokerContext }: {
  submissionId: string; load?: BrokerContextLoader;
}) {
  const [state, setState] = useState<{ id: string; context?: BrokerContext; diagnostics?: BrokerContextDiagnostics; error?: string; loading: boolean }>({ id: "", loading: true });
  const [attempt, setAttempt] = useState({ id: submissionId, count: 0, inspect: false });
  useEffect(() => {
    const controller = new AbortController();
    const inspect = attempt.id === submissionId && attempt.inspect;
    setState(previous => ({ id: submissionId, context: previous.id === submissionId ? previous.context : undefined, loading: true }));
    void load(submissionId, controller.signal, { refresh: attempt.id === submissionId && attempt.count > 0, diagnostics: inspect }).then(context => {
      if (controller.signal.aborted) return;
      if (inspect && context.diagnostics) console.info("Work IQ Internal response (requested in this browser)", context.diagnostics);
      setState({ id: submissionId, context, diagnostics: context.diagnostics, loading: false });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      const diagnostics = error instanceof BrokerContextError ? error.diagnostics : undefined;
      if (inspect && diagnostics) console.info("Work IQ Internal response (requested in this browser)", diagnostics);
      setState(previous => ({ id: submissionId, context: previous.id === submissionId ? previous.context : undefined, diagnostics,
        error: previous.id === submissionId && previous.context ? "Refresh failed. Showing the last successful context." : "Context unavailable", loading: false }));
    });
    return () => controller.abort();
  }, [submissionId, attempt, load]);
  const context = state.id === submissionId ? state.context : undefined;
  const loading = state.loading || state.id !== submissionId;
  const sources = new Map(context?.sources.map(source => [source.id, source]));
  return <section className="panel broker-relationship" aria-label="Broker relationship" aria-busy={loading}>
    <div className="panel-heading">
      <h2>Broker relationship</h2>
      <button className="inline-link" type="button" disabled={loading}
        onClick={() => setAttempt(value => ({ id: submissionId, count: value.count + 1, inspect: false }))}>
        {state.error ? "Retry" : "Refresh"}
      </button>
    </div>
    {loading && <p role="status">Reading broker context...</p>}
    {state.id === submissionId && state.error && <p role="status">{state.error}</p>}
    {context && <>
      <p className="broker-relationship-statistics">
        <strong>{context.emailCount === 100 ? "100+" : context.emailCount}</strong> emails from this broker in the last 12 months
        {" | "}Last contact: {context.lastContact ? formatDate(context.lastContact) : "None in this period"}
      </p>
      <p className="broker-relationship-statistics">Last successful fetch: <time dateTime={context.retrievedAt}>{formatDate(context.retrievedAt)}</time></p>
      {context.stale && <p className="broker-relationship-stale" role="status">
        Showing cached context as of {formatDate(context.retrievedAt)}.
      </p>}
      {!context.bullets.length ? <p>{context.emailCount > 0
        ? "Broker emails were found, but Work IQ returned no summary passages for this search."
        : "No prior correspondence or internal discussion found"}</p> :
        <div className="broker-relationship-groups">
          {(["Broker", "Internal"] as const).map(label => <div key={label}>
            <h3>{label === "Broker" ? "From the broker" : "Internal"}</h3>
            <ul>{context.bullets.filter(bullet => bullet.label === label).map((bullet, index) => <li key={index}>
              <p>{bullet.text}</p>
              <div className="broker-relationship-sources">{bullet.sourceIds.map(id => {
                const source = sources.get(id);
                return source ? <SourceLink key={id} source={source} /> : null;
              })}</div>
            </li>)}</ul>
            {!context.bullets.some(bullet => bullet.label === label) && <p>{label === "Internal" && context.retrieval
              ? context.retrieval.internal === 0 ? "Work IQ returned no internal results for this search."
                : `Work IQ returned ${context.retrieval.internal} internal results, but none contained usable, permitted source content. Inspect the Internal response for details.`
              : "No grounded items found."}</p>}
          </div>)}
        </div>}
    </>}
    <div className="broker-relationship-inspect">
      <button className="inline-link" type="button" disabled={loading}
        onClick={() => setAttempt(value => ({ id: submissionId, count: value.count + 1, inspect: true }))}>Inspect Internal response</button>
      {state.id === submissionId && state.diagnostics && <details open>
        <summary>Internal Work IQ requests and raw responses</summary>
        <p>Visible only in this signed-in browser and its console; not written to shared logs or the cache. Credentials and protected content are redacted.</p>
        <pre>{JSON.stringify(state.diagnostics, null, 2)}</pre>
      </details>}
    </div>
    <footer>Read with your Microsoft 365 access via Work IQ. The agent can only see what you can see.</footer>
  </section>;
}
