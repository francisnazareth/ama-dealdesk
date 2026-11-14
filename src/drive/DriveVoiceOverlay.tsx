import { useEffect, useRef, useState } from "react";
import { DriveVoiceClient, type VoiceView } from "./voiceClient";
import type { DriveVoiceAudio } from "./voiceAudio";
import { DriveGlyph } from "./DriveGlyph";

const LABELS = {
  connecting: "Connecting", greeting: "Atlas is joining", listening: "Listening",
  user_speaking: "Listening to you", thinking: "Thinking", speaking: "Atlas is speaking",
  closing: "Finishing up", closed: "Session ended",
};
const TOOLS: Record<string, string> = {
  get_programme_overview: "Checking the programme",
  get_layer: "Checking layer details",
  compare_to_expiring: "Comparing with expiring",
  get_cat_model: "Checking the catastrophe model",
  get_loss_history: "Checking loss history",
  get_terms: "Checking treaty terms",
  search_submission: "Searching the submission",
  end_conversation: "Preparing for your desk",
};

export function DriveVoiceOverlay({ audio, submissionId, onClose }: {
  audio: DriveVoiceAudio; submissionId?: string; onClose: (farewell: boolean) => void;
}) {
  const [view, setView] = useState<VoiceView>({ state: "connecting", ready: false, user: "", assistant: "", tool: "" });
  const [unavailable, setUnavailable] = useState(false);
  const [errorDetail, setErrorDetail] = useState("");
  const [exiting, setExiting] = useState(false);
  const [closing, setClosing] = useState(false);
  const orb = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const session = useRef<DriveVoiceClient>();

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    const previousFocus = document.activeElement;
    closeButton.current?.focus();
    const finish = (farewell: boolean) => {
      if (!active) return;
      clearTimeout(timer);
      setExiting(true);
      timer = window.setTimeout(() => onClose(farewell), 250);
    };
    const client = new DriveVoiceClient(audio, {
      change: update => { if (active) setView(value => ({ ...value, ...update })); },
      level: (kind, level) => orb.current?.style.setProperty(`--voice-${kind}`, String(level)),
      closed: finish,
      error: message => {
        if (!active) return;
        setUnavailable(true);
        setErrorDetail(message);
        timer = window.setTimeout(() => finish(false), 3000);
      },
    });
    session.current = client;
    client.start(submissionId);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.repeat) { event.preventDefault(); setClosing(true); client.requestEnd(); }
      if (event.key === "Tab") { event.preventDefault(); closeButton.current?.focus(); }
    };
    window.addEventListener("keydown", keydown);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("keydown", keydown);
      client.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [audio, onClose, submissionId]);

  const label = unavailable ? "Atlas is unavailable right now"
    : view.tool ? TOOLS[view.tool] ?? "Checking the submission" : LABELS[view.state];
  return (
    <div className={`drive-voice-scrim${exiting ? " drive-voice-exiting" : ""}`}>
      <section className="drive-voice-card" role="dialog" aria-modal="true" aria-labelledby="drive-voice-title" data-voice-state={unavailable ? "error" : view.state}>
        <header className="drive-voice-header">
          <div className="drive-voice-brand"><span className="drive-voice-logo" aria-hidden="true">A</span><h1 id="drive-voice-title">Atlas</h1><span className="drive-ai-badge">AI assistant</span></div>
          <button ref={closeButton} className="drive-voice-close" type="button" aria-label={closing ? "Close Atlas immediately" : "End Atlas conversation"} onClick={() => { setClosing(true); session.current?.requestEnd(); }}><span aria-hidden="true">×</span></button>
        </header>
        <span className={`drive-files-chip${view.ready ? " drive-files-ready" : ""}`} role="status"><i />{view.ready ? "Files ready" : "Files processing…"}</span>
        <div ref={orb} className={`drive-voice-orb drive-orb-${unavailable ? "error" : view.state}`} aria-hidden="true">
          <i /><i /><i /><div><DriveGlyph name="microphone" /></div>
        </div>
        <p className="drive-voice-status" role="status">{label}{view.state === "thinking" && !unavailable ? "…" : ""}</p>
        {unavailable && errorDetail !== "Atlas is unavailable right now." && <p className="drive-voice-error">{errorDetail}</p>}
        <div className="drive-voice-captions" aria-live="polite" aria-atomic="true">
          <p className="drive-voice-user">{view.user || "\u00a0"}</p>
          <p className="drive-voice-assistant">{view.assistant || (view.state === "listening" ? "Ask me about the submission." : "\u00a0")}</p>
        </div>
        <p className="drive-voice-footer">{closing ? "Press Escape again to close immediately" : "Say “that’s all” when you’re done · Esc to end"}</p>
      </section>
    </div>
  );
}
