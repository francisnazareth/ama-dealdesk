import { useEffect, useState } from "react";
import { CalendarDays, Mail, MessagesSquare } from "lucide-react";
import { loadBrokerContext, type BrokerContext, type BrokerContextLoader, type BrokerContextSource } from "./brokerContextService";
import "./BrokerRelationshipPanel.css";

const icons = { email: Mail, teams: MessagesSquare, meeting: CalendarDays };
const types = { email: "Email", teams: "Teams", meeting: "Meeting" };
const formatDate = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function SourceLink({ source }: { source: BrokerContextSource }) {
  const Icon = icons[source.type];
  return <a href={source.url} target="_blank" rel="noopener noreferrer" title={source.date ? formatDate(source.date) : undefined}>
    <Icon size={14} aria-label={types[source.type]} /><span>{source.title}</span>
  </a>;
}

export function BrokerRelationshipPanel({ submissionId, load = loadBrokerContext }: {
  submissionId: string; load?: BrokerContextLoader;
}) {
  const [state, setState] = useState<{ id: string; context?: BrokerContext; error?: string; loading: boolean }>({ id: "", loading: true });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState(previous => ({ ...previous, loading: true, error: undefined }));
    void load(submissionId, controller.signal).then(context => {
      if (!controller.signal.aborted) setState({ id: submissionId, context, loading: false });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ id: submissionId, error: "Context unavailable", loading: false });
    });
    return () => controller.abort();
  }, [submissionId, attempt, load]);
  const context = state.id === submissionId ? state.context : undefined;
  const loading = state.loading || state.id !== submissionId;
  const sources = new Map(context?.sources.map(source => [source.id, source]));
  return <section className="panel broker-relationship" aria-label="Broker relationship" aria-busy={loading}>
    <div className="panel-heading">
      <h2>Broker relationship</h2>
      <button className="inline-link" type="button" disabled={loading} onClick={() => setAttempt(value => value + 1)}>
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
            {!context.bullets.some(bullet => bullet.label === label) && <p>No grounded items found.</p>}
          </div>)}
        </div>}
    </>}
    <footer>Read with your Microsoft 365 access via Work IQ. The agent can only see what you can see.</footer>
  </section>;
}
