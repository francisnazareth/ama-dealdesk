interface RecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
declare global {
  interface Window {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  }
}

export function isAtlasWakePhrase(text: string) {
  return /\b(?:hey\s+car\s*play[, ]*)?open\s+(?:atlas|at\s+last)\b/i.test(text.normalize("NFKC").replace(/\s+/g, " "));
}

export function startWakeListener(onWake: () => void, onAvailable: (available: boolean) => void) {
  const Constructor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  if (!Constructor) { onAvailable(false); return () => {}; }
  const recognition = new Constructor();
  let stopped = false;
  let retry: number | undefined;
  const stop = () => {
    stopped = true;
    clearTimeout(retry);
    recognition.onend = recognition.onresult = recognition.onerror = null;
    recognition.abort();
  };
  const start = () => {
    if (stopped) return;
    try { recognition.start(); onAvailable(true); }
    catch (error) { console.warn("Drive wake listener unavailable", error); stop(); onAvailable(false); }
  };
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = "en-GB";
  recognition.onresult = event => {
    const text = Array.from(event.results, result => result[0]?.transcript ?? "").join(" ");
    if (isAtlasWakePhrase(text)) { stop(); onWake(); }
  };
  recognition.onerror = event => {
    if (event.error === "no-speech" || event.error === "aborted") return;
    console.warn("Drive wake listener unavailable", event.error);
    stop();
    onAvailable(false);
  };
  recognition.onend = () => { if (!stopped) retry = window.setTimeout(start, 300); };
  start();
  return stop;
}
