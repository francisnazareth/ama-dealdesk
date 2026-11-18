import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Info, X } from "lucide-react";
import type { ValueProvenance } from "../../contracts/generated/typescript/v1_14_0/review_evidence";
import { reviewService, type ProvenanceTarget } from "./reviewService";
import { actorName, evidenceText, modelName, NOT_CAPTURED } from "./reviewPresentation";
import "./review.css";

function documentLink(value?: string) {
  if (!value?.startsWith("/api/") || value.includes("\\")) return undefined;
  try {
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin && url.pathname.startsWith("/api/") ? url.href : undefined;
  } catch { return undefined; }
}

type Scope = { artifactId?: string; open: (target: ProvenanceTarget) => void };
const Context = createContext<Scope | null>(null);

export function ProvenanceScope({ referenceId, artifactId, children }: {
  referenceId?: string; artifactId?: string; children: ReactNode;
}) {
  const [target, setTarget] = useState<ProvenanceTarget>();
  const trigger = useRef<HTMLElement | null>(null);
  const open = (next: ProvenanceTarget) => {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setTarget(next);
  };
  return <Context.Provider value={referenceId ? { artifactId, open } : null}>
    {children}
    {referenceId && target && <ProvenancePanel key={referenceId} referenceId={referenceId} initialTarget={target}
      onClose={() => setTarget(undefined)} returnFocus={trigger.current} />}
  </Context.Provider>;
}

export function ValueSource({ path, children, label }: { path: string; children: ReactNode; label?: string }) {
  const scope = useContext(Context);
  if (!scope?.artifactId) return <>{children}</>;
  return <button type="button" className="value-source" aria-label={label ? `Source for ${label}` : undefined}
    aria-haspopup="dialog" onClick={() => scope.open({ artifactId: scope.artifactId!, path })}>
    {children}<Info size={14} aria-hidden="true" />
  </button>;
}

export function ValueIdSource({ valueId }: { valueId: string }) {
  const scope = useContext(Context);
  return <button type="button" className="value-source" aria-haspopup="dialog"
    disabled={!scope} onClick={() => scope?.open({ valueId })}>{valueId}<Info size={14} aria-hidden="true" /></button>;
}

export function ProvenancePanel({ referenceId, initialTarget, onClose, returnFocus }: {
  referenceId: string; initialTarget: ProvenanceTarget; onClose: () => void; returnFocus?: HTMLElement | null;
}) {
  const [history, setHistory] = useState<ProvenanceTarget[]>([initialTarget]);
  const [state, setState] = useState<{ value?: ValueProvenance; error?: string }>({});
  const target = history[history.length - 1];
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current!;
    const previousOverflow = document.body.style.overflow;
    if (element.showModal) element.showModal();
    else element.setAttribute("open", "");
    closeButton.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      element.close?.();
      document.body.style.overflow = previousOverflow;
      if (returnFocus?.isConnected) returnFocus.focus();
    };
  }, [returnFocus]);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setState({});
    void reviewService.provenance(referenceId, target, controller.signal).then(value => {
      if (active) setState({ value });
    }).catch((cause: unknown) => {
      if (active) setState({ error: cause instanceof Error ? cause.message : "Provenance could not be loaded." });
    });
    return () => { active = false; controller.abort(); };
  }, [referenceId, target]);
  const browse = (next: ProvenanceTarget) => {
    setHistory(current => [...current, next]);
    heading.current?.focus();
  };
  const value = state.value;
  const row = (label: string, content: unknown) => <div><dt>{label}</dt><dd>{evidenceText(content)}</dd></div>;
  const sourceUrl = documentLink(value?.source.documentUrl);
  return createPortal(<dialog ref={dialog} className="provenance-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); return; }
      if (event.key !== "Tab") return;
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], [tabindex="0"]',
      )];
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === heading.current)) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === heading.current)) {
        event.preventDefault(); first?.focus();
      }
    }}>
    <header>
      <h2 id={titleId} ref={heading} tabIndex={-1}>Where this number comes from</h2>
      <button ref={closeButton} className="button secondary" type="button" aria-label="Close provenance" onClick={onClose}><X size={18} /></button>
    </header>
    {history.length > 1 && <button className="button secondary" type="button" onClick={() => {
      setHistory(current => current.slice(0, -1)); heading.current?.focus();
    }}><ArrowLeft size={16} /> Back</button>}
    {!value && !state.error && <p role="status">Loading provenance…</p>}
    {state.error && <p role="alert">Provenance unavailable: {state.error}</p>}
    {value && <>
      <h3>{evidenceText(value.label)}</h3>
      <dl className="evidence-fields">
        {row("Actual value", value.value)}{row("Unit", value.unit)}
        {row("Source status", value.sourceStatus === "NOT_CAPTURED" ? NOT_CAPTURED : value.sourceStatus)}
        {row("Source type", value.sourceType)}
        <div><dt>Source file</dt><dd>{sourceUrl
          ? <a href={sourceUrl} target="_blank" rel="noreferrer">{evidenceText(value.source.fileName)}</a>
          : evidenceText(value.source.fileName)}</dd></div>
        {row("Location", value.source.location)}{row("Excerpt", value.source.excerpt)}
        {row("Document ID", value.source.documentId)}{row("Content hash", value.source.contentHash)}
        {row("Prior record ID", value.source.recordId)}
        {row("Produced by", value.producedBy.name)}{row("Autonomy", value.producedBy.autonomyLevel)}
        {row("Executed model", modelName(value.model))}
        {row("Model version", value.model.kind === "MODEL" ? value.model.version : null)}
        {row("Prompt version", value.model.kind === "MODEL" ? value.model.promptVersion : null)}
        {row("Engine", value.source.engine)}{row("Engine version", value.source.engineVersion)}
        {row("Assumptions version", value.source.assumptionsVersion)}{row("Description", value.source.description)}
        <div><dt>Input values</dt><dd>{value.source.inputs?.length
          ? <ul>{value.source.inputs.map(valueId => <li key={valueId}><button className="value-source" type="button"
            onClick={() => browse({ valueId })}>{valueId}<Info size={14} aria-hidden="true" /></button></li>)}</ul> : NOT_CAPTURED}</dd></div>
        {row("Confidence", value.confidence == null ? null : `${value.confidence * 100}%`)}
        {row("Produced at", value.producedAt ? new Date(value.producedAt).toLocaleString() : null)}
        {row("Human actor", value.human ? actorName(value.human.actor) : null)}
        {row("Before", value.human?.before)}{row("After", value.human?.after)}{row("Reason", value.human?.reason)}
        {row("Approval reference", value.source.approvalRef)}{row("Approved by", value.source.approvedBy)}
        {row("Run ID", value.runId)}{row("Artifact ID", value.artifactId)}
        {row("Value ID", value.valueId)}{row("Path", value.path)}
      </dl>
    </>}
  </dialog>, document.body);
}
