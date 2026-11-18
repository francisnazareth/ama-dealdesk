import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { BarChart3, Maximize2, X } from "lucide-react";
import { DocumentCard, type DocumentCardProps } from "../DocumentCard";
import type { SubmissionService } from "../submissionService";
import { DOCUMENT_LABELS } from "../types";
import { VisualiserTabs } from "./VisualiserTabs";
import { INPUT_VISUALISER_FOOTER, type VisualiserSource } from "./types";
import "../triangles/triangles.css";
import { ProvenanceScope } from "../../review/Provenance";

export type InputCardUploadProps = Omit<DocumentCardProps, "documentType" | "renderFiles" | "headerAction"> & {
  submissionId?: string;
  intakeResultId?: string;
  umr: string;
  service: SubmissionService;
  sourceVersion?: string;
};
type Props<T> = InputCardUploadProps & Pick<DocumentCardProps, "documentType"> & {
  views: { value: string; label: string }[];
  parse: (source: VisualiserSource) => Promise<T>;
  renderCompact: (data: T, maximise: (selection?: number) => void) => ReactNode;
  renderView: (data: T, view: string, initialSelection?: number) => ReactNode;
  findings: (data: T) => string[];
  provenance?: (data: T) => ReactNode;
  onData?: (data: T | undefined) => void;
  waitForExtraction?: boolean;
  viewFooter?: (view: string) => ReactNode;
};

export function InputCardVisualiser<T>(props: Props<T>) {
  return <InputCardContent key={props.files[0]?.localId ?? "empty"} {...props} />;
}

function InputCardContent<T>({
  submissionId, intakeResultId, umr, service, sourceVersion, views, parse, renderCompact, renderView, findings, provenance, onData, waitForExtraction, viewFooter,
  ...props
}: Props<T>) {
  const file = props.files[0];
  const blob = file?.file, fileId = file?.fileId;
  const ready = file?.state === "ready" || file?.state === "needs_review";
  const [preview, setPreview] = useState<{ data?: T; error?: string; loading?: boolean }>({});
  const [tab, setTab] = useState<"file" | "visualise">("file");
  const [maximised, setMaximised] = useState(false);
  const [selection, setSelection] = useState<number>();
  const maximiseButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    let active = true;
    if (!blob) { setPreview({}); return; }
    if ((!blob.size || waitForExtraction) && !ready) { setPreview({ loading: true }); return; }
    setPreview({ loading: true });
    const load = async () => {
      if (ready && submissionId && fileId && service.getInputVisualisationSource) {
        return parse(await service.getInputVisualisationSource(submissionId, fileId));
      }
      return parse({ file: blob });
    };
    void load().then(data => {
      if (active) setPreview({ data });
    }).catch((error: unknown) => {
      if (active) setPreview({ error: error instanceof Error ? error.message : "The preview could not be parsed." });
    });
    return () => { active = false; };
  }, [blob, fileId, ready, submissionId, service, umr, sourceVersion, parse, waitForExtraction, props.documentType]);
  const { data } = preview;
  useEffect(() => {
    onData?.(data);
    return () => onData?.(undefined);
  }, [data, onData]);
  const selectedTab = data !== undefined ? tab : "file";
  const open = (value?: number) => { setSelection(value); setMaximised(true); };
  const label = DOCUMENT_LABELS[props.documentType];
  return <ProvenanceScope referenceId={submissionId} artifactId={intakeResultId}><DocumentCard {...props}
    headerAction={selectedTab === "visualise" && <button type="button" ref={maximiseButton} className="triangle-icon-button"
      aria-label={`Maximise ${props.documentType === "loss_triangles" ? "triangle" : label.toLowerCase()} view`}
      onClick={() => open()}><Maximize2 aria-hidden="true" /></button>}
    renderFiles={summary => file && <div className="triangle-card-content">
      <VisualiserTabs id={id} panelId={`${id}-panel`} label={`${label} card`} value={selectedTab} onChange={setTab}
        options={data !== undefined ? [{ value: "file", label: "File" },
          { value: "visualise", label: "Visualise", icon: <BarChart3 size={14} aria-hidden="true" /> }] : [{ value: "file", label: "File" }]} />
      <div role="tabpanel" className="triangle-card-panel" id={`${id}-panel`} aria-labelledby={`${id}-${selectedTab}`}>
        {selectedTab === "file" ? <>{summary}
          {preview.loading && (!waitForExtraction || ready) && <div className="triangle-loading" role="status">Preparing preview...</div>}
          {preview.error && <p role="alert" className="submission-inline-error">Preview unavailable: {preview.error}</p>}
        </> : data !== undefined && <>
          <div className="input-compact-chart">{renderCompact(data, open)}</div>
          <div className="triangle-findings" aria-label={`${label} findings`}>{findings(data)
            .sort((a, b) => Number(/differ from slip/i.test(b)) - Number(/differ from slip/i.test(a)))
            .map(finding => <span className={/differ from slip/i.test(finding) ? "input-finding-error" : ""}
              role={/differ from slip/i.test(finding) ? "alert" : undefined} key={finding}>{finding}</span>)}</div>
          <footer className="input-compact-footer">{INPUT_VISUALISER_FOOTER}</footer>
        </>}
      </div>
      {maximised && data !== undefined && <InputVisualiserDialog title={label} views={views} onClose={() => setMaximised(false)}
        returnFocus={maximiseButton} provenance={provenance?.(data)} viewFooter={viewFooter}>
        {view => renderView(data, view, selection)}
      </InputVisualiserDialog>}
    </div>} /></ProvenanceScope>;
}

export function InputVisualiserDialog({ title, views, onClose, returnFocus, provenance, children, viewFooter }: {
  title: string; views: { value: string; label: string }[]; onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement>; provenance?: ReactNode; children: (view: string) => ReactNode;
  viewFooter?: (view: string) => ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState(views[0].value);
  const id = useId();
  useEffect(() => {
    const element = dialog.current!, trigger = returnFocus.current;
    const previousOverflow = document.body.style.overflow;
    element.showModal();
    closeButton.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
      if (trigger?.isConnected) trigger.focus();
    };
  }, [returnFocus]);
  return createPortal(<dialog ref={dialog} className="triangle-dialog" aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
      if (event.key !== "Tab") return;
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not([disabled]), select:not([disabled]), [tabindex="0"]',
      )].filter(element => element.tabIndex >= 0);
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement?.getAttribute("tabindex") === "-1")) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}>
    <header className="triangle-dialog-header">
      <div><h2 id={`${id}-title`}>{title}</h2>{provenance && <div className="input-provenance">{provenance}</div>}</div>
      <button type="button" ref={closeButton} className="triangle-icon-button" aria-label={`Close ${title.toLowerCase()} view`} onClick={onClose}><X aria-hidden="true" /></button>
    </header>
    <div className="triangle-toolbar"><VisualiserTabs id={`${id}-views`} label={`${title} views`} value={view} onChange={setView} panelId={`${id}-panel`} options={views} /></div>
    <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-views-${view}`} className="input-dialog-view">{children(view)}</div>
    <footer>{viewFooter?.(view)} {INPUT_VISUALISER_FOOTER}</footer>
  </dialog>, document.body);
}
