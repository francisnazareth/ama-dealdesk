import { useCallback, useEffect, useRef, useState } from "react";
import { DriveMap } from "./DriveMap";
import { DriveGlyph, type DriveGlyphName } from "./DriveGlyph";
import { driveConfig, localTime, mailCaption, readDriveOptions, type DriveMail } from "./driveConfig";
import { connectDriveEvents, startDriveIntakePolling } from "./driveEvents";
import { BrowserVoiceOutput, DriveChime, DriveMusic } from "./voiceOutput";
import { DriveVoiceAudio } from "./voiceAudio";
import { DriveVoiceOverlay } from "./DriveVoiceOverlay";
import { startWakeListener } from "./wakeListener";
import musicUrl from "../../audio/kiravale-instrumental-music-593654.mp3";
import "./drive.css";

type DriveState = "idle" | "mailIncoming" | "mailReading" | "mailDone" | "atlas";
const DOCK: Array<{ name: DriveGlyphName | "atlas"; label: string }> = [
  { name: "navigation", label: "Navigation" }, { name: "phone", label: "Phone" },
  { name: "music", label: "Music" }, { name: "mail", label: "Mail" }, { name: "atlas", label: driveConfig.atlas },
];

export default function DrivePage() {
  const [options] = useState(() => readDriveOptions(window.location.search));
  const [state, setState] = useState<DriveState>("idle");
  const stateRef = useRef<DriveState>("idle");
  const [started, setStarted] = useState(false);
  const startedRef = useRef(false);
  const [mail, setMail] = useState<DriveMail>(driveConfig.mail);
  const pendingMail = useRef<DriveMail>();
  const [hints, setHints] = useState(options.hints);
  const [paused, setPaused] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const [progress, setProgress] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [scale, setScale] = useState(() => Math.min(innerWidth / 1920, innerHeight / 1080));
  const [held, setHeld] = useState(false);
  const [bannerVisible, setBannerVisible] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [musicError, setMusicError] = useState(false);
  const [music] = useState(() => new DriveMusic(musicUrl, error => {
    console.error("Drive music failed", error);
    setMusicError(true);
  }));
  const [feedStatus, setFeedStatus] = useState("ready");
  const [boundary, setBoundary] = useState<{ index: number; length: number }>();
  const [voice] = useState(() => new BrowserVoiceOutput());
  const [chime] = useState(() => new DriveChime());
  const [atlasAudio] = useState(() => new DriveVoiceAudio());
  const [hasMail, setHasMail] = useState(false);
  const [wakeArmed, setWakeArmed] = useState(false);
  const [wakeAvailable, setWakeAvailable] = useState(true);
  const [toast, setToast] = useState(false);
  const stopWake = useRef<() => void>();
  const autoWakePending = useRef(false);
  const stopIntakePolling = useRef<() => void>();

  const transition = useCallback((next: DriveState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const notify = useCallback((incoming: DriveMail = driveConfig.mail) => {
    if (stateRef.current !== "idle") return;
    if (!startedRef.current) { pendingMail.current = incoming; return; }
    stopWake.current?.();
    music.stop();
    setHasMail(true);
    setMail(incoming);
    setBannerVisible(true);
    setAudioError(false);
    transition("mailIncoming");
    try { chime.play(); }
    catch (error) { console.error("Drive chime failed", error); setAudioError(true); }
  }, [chime, music, transition]);

  const openAtlas = useCallback(() => {
    if (!startedRef.current || !["idle", "mailDone"].includes(stateRef.current)) return;
    stopWake.current?.();
    music.stop();
    autoWakePending.current = false;
    setWakeArmed(true);
    setToast(false);
    setBannerVisible(false);
    void atlasAudio.unlock().catch(error => console.warn("Atlas audio activation failed", error));
    transition("atlas");
  }, [atlasAudio, music, transition]);

  const closeAtlas = useCallback((farewell: boolean) => {
    transition(hasMail ? "mailDone" : "idle");
    setToast(farewell);
  }, [hasMail, transition]);

  const reset = useCallback(() => {
    stopIntakePolling.current?.();
    stopWake.current?.();
    autoWakePending.current = false;
    setWakeArmed(false);
    setHasMail(false);
    setToast(false);
    transition("idle");
    pendingMail.current = undefined;
    voice.cancel();
    chime.stop();
    setMail(driveConfig.mail);
    setBoundary(undefined);
    setBannerVisible(false);
    setAudioError(false);
    setPaused(false);
    setHeld(false);
    setProgress(0);
    setResetKey((key) => key + 1);
  }, [chime, transition, voice]);

  useEffect(() => {
    const resize = () => setScale(Math.min(innerWidth / 1920, innerHeight / 1080));
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    window.addEventListener("resize", resize);
    return () => { clearInterval(timer); window.removeEventListener("resize", resize); };
  }, []);

  useEffect(() => connectDriveEvents(incoming => {
    stopIntakePolling.current?.();
    notify(incoming);
  }, setFeedStatus), [notify]);

  useEffect(() => () => stopIntakePolling.current?.(), []);

  useEffect(() => {
    if (options.autostartMailAfter === 0) return;
    const timer = window.setTimeout(() => notify(), options.autostartMailAfter * 1000);
    return () => clearTimeout(timer);
  }, [notify, options.autostartMailAfter, resetKey]);

  useEffect(() => {
    if (state !== "mailIncoming") return;
    const timer = window.setTimeout(() => transition("mailReading"), 1200);
    return () => clearTimeout(timer);
  }, [state, transition]);

  useEffect(() => {
    if (state !== "mailReading") return;
    let active = true;
    voice.onBoundary = (index, length) => {
      if (active) setBoundary({ index, length });
    };
    void voice.speak(mailCaption(mail), driveConfig.voices.carAssistant.id)
      .catch((error: unknown) => {
        if (active && stateRef.current === "mailReading") { console.error("Drive voice failed", error); setAudioError(true); }
      })
      .finally(() => {
        if (active && stateRef.current === "mailReading") {
          autoWakePending.current = true;
          setBoundary(undefined);
          setWakeArmed(true);
          transition("mailDone");
        }
      });
    return () => { active = false; voice.onBoundary = undefined; voice.cancel(); };
  }, [mail, state, transition, voice]);

  useEffect(() => {
    if (state !== "mailDone") return;
    const timer = window.setTimeout(() => setBannerVisible(false), 4000);
    return () => clearTimeout(timer);
  }, [state]);

  useEffect(() => {
    if (!started || !wakeArmed || state === "atlas" || state === "mailReading" || state === "mailIncoming") return;
    const stop = startWakeListener(openAtlas, setWakeAvailable);
    stopWake.current = stop;
    return () => { stop(); stopWake.current = undefined; };
  }, [openAtlas, started, state, wakeArmed]);

  useEffect(() => {
    if (!options.wakeAuto || !autoWakePending.current || state !== "mailDone") return;
    const timer = window.setTimeout(openAtlas, 1500);
    return () => clearTimeout(timer);
  }, [openAtlas, options.wakeAuto, state]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(false), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName))) return;
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
      if (event.code === "Space") {
        event.preventDefault();
        if (!startedRef.current) return;
        setHeld(true);
        if (stateRef.current === "mailDone") openAtlas();
      } else {
        switch (event.key.toLowerCase()) {
          case "m": notify(); break;
          case "a": openAtlas(); break;
          case "r": reset(); break;
          case "p": setPaused((value) => !value); break;
          case "h": setHints((value) => !value); break;
        }
      }
    };
    const keyup = (event: KeyboardEvent) => { if (event.code === "Space") setHeld(false); };
    const blur = () => setHeld(false);
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", blur);
    };
  }, [notify, openAtlas, reset]);

  useEffect(() => () => { voice.cancel(); chime.dispose(); atlasAudio.dispose(); music.stop(); }, [atlasAudio, chime, music, voice]);

  const start = () => {
    if (startedRef.current) return;
    music.play();
    stopIntakePolling.current = startDriveIntakePolling();
    void atlasAudio.unlock().catch(error => console.warn("Atlas audio activation failed", error));
    // Resume in the click handler itself, before any asynchronous state updates.
    void chime.unlock().catch((error: unknown) => {
      console.error("Drive audio activation failed", error);
      setAudioError(true);
    });
    startedRef.current = true;
    setStarted(true);
    if (pendingMail.current) {
      stopIntakePolling.current?.();
      const queued = pendingMail.current;
      pendingMail.current = undefined;
      // The audio context finishes resuming before the queued chime is played.
      void chime.unlock().then(() => notify(queued)).catch((error: unknown) => {
        console.error("Drive queued mail audio failed", error);
        setAudioError(true);
        notify(queued);
      });
    }
  };

  const caption = mailCaption(mail);
  const showCaption = state === "mailReading" || state === "mailDone";
  const wordLength = boundary ? boundary.length || (caption.slice(boundary.index).match(/^\S+/)?.[0].length ?? 0) : 0;

  return (
    <main className="drive-root" aria-label="Atlas driving demonstration">
      <div className="drive-stage" style={{ transform: `translate(-50%, -50%) scale(${scale})` }} data-state={state}>
        <div className="drive-bezel" aria-hidden="true" />
        <div className="drive-vents drive-vents-left" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <i key={index} />)}</div>
        <div className="drive-vents drive-vents-right" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <i key={index} />)}</div>
        <div className="drive-controls" aria-hidden="true"><i /><i /><b /><i /><i /></div>
        <div className="drive-display">
          <aside className="drive-dock" aria-label="Display dock">
            <div className="drive-clock"><time>{localTime(new Date(now))}</time><span>5G</span></div>
            {DOCK.map((icon) => (
              <div key={icon.name} role="img" aria-label={icon.label} className={`drive-app drive-app-${icon.name}${icon.name === "atlas" && held ? " drive-listening" : ""}`}>
                {icon.name === "atlas" ? <span>A</span> : <DriveGlyph name={icon.name} />}
                {icon.name === "mail" && hasMail && <em aria-label="1 unread email">1</em>}
              </div>
            ))}
          </aside>
          <DriveMap duration={options.duration} paused={paused} resetKey={resetKey} progress={progress} now={now} onProgress={setProgress} />
          <section className="drive-right" aria-label={driveConfig.nowPlaying}>
                <div className="drive-playing">
                  <h2>{driveConfig.nowPlaying}</h2>
                  <div className="drive-album"><DriveGlyph name="music" /></div>
                  <h3>{driveConfig.track}</h3><p>{driveConfig.station}</p>
                  <div className="drive-music-progress" role="progressbar" aria-label="Track progress" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress * 100}%` }} /></div>
                  {musicError && <span className="drive-message" role="status">{driveConfig.musicError}</span>}
                </div>
                {showCaption && (
                  <div className="drive-caption" aria-live="polite">
                    <span className="drive-eyebrow">{driveConfig.assistant}</span>
                    <p>{boundary ? <>{caption.slice(0, boundary.index)}<mark>{caption.slice(boundary.index, boundary.index + wordLength)}</mark>{caption.slice(boundary.index + wordLength)}</> : caption}</p>
                    {audioError && <span className="drive-message" role="status">{driveConfig.audioError}</span>}
                    {state === "mailDone" && hints && <span className="drive-hint">{driveConfig.hint}</span>}
                  </div>
                )}
            {started && <button className="drive-voice-button" type="button" aria-label="Open Atlas voice assistant" onClick={openAtlas} disabled={state === "mailReading" || state === "mailIncoming" || state === "atlas"}><DriveGlyph name="microphone" /></button>}
            {wakeArmed && !wakeAvailable && state !== "atlas" && <span className="drive-wake-hint" role="status">{driveConfig.wakeUnavailable}</span>}
          </section>
          {state === "atlas" && <DriveVoiceOverlay audio={atlasAudio} submissionId={mail.submissionId ?? options.submissionId} onClose={closeAtlas} />}
          {toast && <div className="drive-voice-toast" role="status">{driveConfig.voiceToast}</div>}
          <section className={`drive-banner${bannerVisible ? " drive-banner-visible" : ""}`} aria-label="Incoming email" aria-hidden={!bannerVisible}>
            <div className="drive-mail-tile"><DriveGlyph name="mail" /></div>
            <div className="drive-mail-copy"><span className="drive-eyebrow">{driveConfig.mailLabel}</span><strong>{mail.sender}</strong><p>{mail.subject} · {mail.attachmentCount} {driveConfig.attachments}</p></div>
            <button type="button" tabIndex={bannerVisible ? 0 : -1} onClick={() => { if (stateRef.current === "mailIncoming") transition("mailReading"); }} disabled={state !== "mailIncoming"}>{driveConfig.readAloud}</button>
          </section>
        </div>
        {hints && feedStatus !== "ready" && <div className="drive-feed-status" role="status">{feedStatus === "signed-out" ? driveConfig.sessionHint : driveConfig.feedError}</div>}
        {!started && <div className="drive-start"><button type="button" onClick={start}>{driveConfig.start}</button></div>}
      </div>
    </main>
  );
}
