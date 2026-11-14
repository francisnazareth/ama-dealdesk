import { SESSION_STORAGE_KEY, restoreDemoSession } from "../auth";
import type { DriveVoiceAudio } from "./voiceAudio";

export type VoiceState = "connecting" | "greeting" | "listening" | "user_speaking" | "thinking" | "speaking" | "closing" | "closed";
export interface VoiceView {
  state: VoiceState;
  ready: boolean;
  user: string;
  assistant: string;
  tool: string;
}
interface VoiceCallbacks {
  change: (update: Partial<VoiceView>) => void;
  level: (kind: "input" | "output", level: number) => void;
  closed: (farewell: boolean) => void;
  error: (message: string) => void;
}
const STATES: VoiceState[] = ["connecting", "greeting", "listening", "user_speaking", "thinking", "speaking", "closing", "closed"];

export class DriveVoiceClient {
  private socket?: WebSocket;
  private timeout?: number;
  private ready = false;
  private stopped = false;
  private ending = false;
  private closeRequested = false;
  private finalTranscript = true;
  private transcript = "";
  private state: VoiceState = "connecting";

  constructor(private audio: DriveVoiceAudio, private callbacks: VoiceCallbacks) {}

  start(submissionId?: string) {
    try {
      const session = localStorage.getItem(SESSION_STORAGE_KEY);
      if (!restoreDemoSession(session)) throw new Error("Sign in to Atlas before opening the voice assistant.");
      const url = new URL("/api/voice/ws", window.location.href);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("timeZone", Intl.DateTimeFormat().resolvedOptions().timeZone);
      if (submissionId) url.searchParams.set("submissionId", submissionId);
      const socket = new WebSocket(url);
      this.socket = socket;
      socket.binaryType = "arraybuffer";
      this.timeout = window.setTimeout(() => this.fail("Atlas connection timed out."), 5000);
      this.audio.onOutputLevel = level => this.callbacks.level("output", level);
      this.audio.onPlaybackIdle = () => {
        if (this.ending) this.close(true);
        else if (!this.stopped) this.callbacks.change({ state: this.state });
      };
      socket.onopen = () => {
        if (!this.stopped) socket.send(JSON.stringify({ type: "authenticate", session }));
      };
      socket.onmessage = event => {
        if (this.stopped) return;
        try {
          if (event.data instanceof ArrayBuffer) {
            this.audio.play(event.data);
            this.callbacks.change({ state: this.ending ? "closing" : "speaking" });
          } else if (typeof event.data === "string") this.event(JSON.parse(event.data));
          else throw new Error("Invalid Atlas voice frame.");
        } catch { this.fail("Atlas returned an invalid voice response."); }
      };
      socket.onerror = () => this.fail("Atlas connection failed.");
      socket.onclose = () => {
        if (!this.stopped && !this.ending) this.fail("Atlas connection dropped.");
      };
      void this.audio.startCapture(frame => {
        if (!this.stopped && this.ready && !this.ending && socket.readyState === WebSocket.OPEN) {
          if (socket.bufferedAmount > 192_000) { this.fail("Atlas microphone connection is too slow."); return; }
          socket.send(frame);
        }
      }, level => { if (!this.stopped) this.callbacks.level("input", level); })
        .catch((error: unknown) => this.fail(error instanceof Error ? error.message : "Atlas microphone failed."));
    } catch (error) {
      this.fail(error instanceof Error ? error.message : "Atlas could not start.");
    }
  }

  private event(event: Record<string, unknown>) {
    if (event.type === "state" && STATES.includes(event.state as VoiceState)) {
      this.state = event.state as VoiceState;
      if (this.state === "greeting") { this.ready = true; clearTimeout(this.timeout); }
      if (this.state === "closed") {
        if (!this.ending) this.fail("Atlas session ended unexpectedly.");
        return;
      }
      this.callbacks.change({ state: this.state === "listening" && this.audio.playing ? "speaking" : this.state,
        ...(this.state !== "thinking" ? { tool: "" } : {}) });
    } else if (event.type === "readiness") {
      this.callbacks.change({ ready: event.briefStatus === "briefReady" });
    } else if (event.type === "user_transcript" && typeof event.text === "string") {
      this.callbacks.change({ user: event.text });
    } else if (event.type === "assistant_transcript") {
      if (event.final === true && typeof event.text === "string") {
        this.transcript = event.text;
        this.finalTranscript = true;
      } else if (typeof event.delta === "string") {
        this.transcript = (this.finalTranscript ? "" : this.transcript) + event.delta;
        this.finalTranscript = false;
      }
      this.callbacks.change({ assistant: this.transcript });
    } else if (event.type === "tool_called" && typeof event.name === "string") {
      this.callbacks.change({ tool: event.name });
    } else if (event.type === "stop_playback") {
      this.audio.stopPlayback();
      this.finalTranscript = true;
    } else if (event.type === "closing") {
      this.ending = true;
      this.audio.stopCapture();
      this.callbacks.level("input", 0);
      this.callbacks.change({ state: "closing", tool: "" });
      if (!this.audio.playing) this.close(true);
    } else if (event.type === "error") this.fail("Atlas is unavailable right now.");
  }

  requestEnd() {
    if (this.stopped) { this.callbacks.closed(false); return; }
    if (this.closeRequested || !this.ready) { this.close(false); return; }
    this.closeRequested = true;
    this.audio.stopCapture();
    this.callbacks.level("input", 0);
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "end_conversation" }));
    this.timeout = window.setTimeout(() => this.fail("Atlas closing response timed out."), 15_000);
  }

  close(farewell = false) {
    if (this.cleanup()) this.callbacks.closed(farewell);
  }

  private cleanup() {
    if (this.stopped) return false;
    this.stopped = true;
    clearTimeout(this.timeout);
    this.audio.stopCapture();
    this.audio.stopPlayback();
    this.audio.onPlaybackIdle = undefined;
    this.audio.onOutputLevel = undefined;
    if (this.socket) {
      this.socket.onopen = null;
      this.socket.onmessage = null;
      this.socket.onerror = null;
      this.socket.onclose = null;
      this.socket.close(1000, "Drive voice session ended");
    }
    return true;
  }

  private fail(message: string) {
    if (!this.cleanup()) return;
    console.warn("Atlas drive voice unavailable", message);
    this.callbacks.error(message);
  }
}
