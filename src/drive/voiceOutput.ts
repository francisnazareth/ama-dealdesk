import { driveConfig, mailCaption } from "./driveConfig";

export interface VoiceOutput {
  speak(text: string, voiceId: string): Promise<void>;
  cancel(): void;
}

export class DriveMusic {
  private audio?: HTMLAudioElement;

  constructor(private readonly source: string, private readonly onError: (error: Error) => void) {}

  play() {
    if (this.audio) return;
    const audio = new Audio(this.source);
    this.audio = audio;
    audio.loop = true;
    audio.volume = 0.12;
    audio.onerror = () => this.onError(new Error(`Drive music could not be played (media error ${audio.error?.code ?? "unknown"}).`));
    void audio.play().catch((error: unknown) => {
      if (this.audio === audio) this.onError(error instanceof Error ? error : new Error("Drive music playback failed."));
    });
  }

  stop() {
    const audio = this.audio;
    this.audio = undefined;
    if (!audio) return;
    audio.onerror = null;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }
}

const recordings = import.meta.glob<string>("/public/assets/voice/car-assistant-mail.mp3", {
  eager: true, query: "?url", import: "default",
});

export class BrowserVoiceOutput implements VoiceOutput {
  onBoundary?: (index: number, length: number) => void;
  private audio?: HTMLAudioElement;
  private settle?: () => void;
  private generation = 0;

  async speak(text: string, voiceId: string): Promise<void> {
    this.cancel();
    const generation = this.generation;
    const recording = Object.values(recordings)[0];
    if (recording && voiceId === driveConfig.voices.carAssistant.id && text === mailCaption(driveConfig.mail)) {
      await new Promise<void>((resolve, reject) => {
        const audio = new Audio(recording);
        this.audio = audio;
        this.settle = resolve;
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error("Car assistant recording could not be played."));
        void audio.play().catch(reject);
      });
      return;
    }
    if (!("speechSynthesis" in window)) throw new Error("Speech synthesis is unavailable.");
    const synthesis = window.speechSynthesis;
    const profile = Object.values(driveConfig.voices).find((voice) => voice.id === voiceId);
    if (!profile) throw new Error(`Unknown voice profile: ${voiceId}`);
    let voices = synthesis.getVoices();
    if (voices.length === 0) {
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timeout);
          synthesis.removeEventListener("voiceschanged", finish);
          resolve();
        };
        const timeout = window.setTimeout(finish, 1000);
        synthesis.addEventListener("voiceschanged", finish, { once: true });
      });
      voices = synthesis.getVoices();
    }
    if (generation !== this.generation) return;
    // Local voices keep the demo usable without a speech-service connection.
    const english = voices.filter((voice) => voice.localService && voice.lang.startsWith("en"));
    const voice = english.find((voice) => profile.preferred.test(voice.name))
      ?? english.find((voice) => voice.lang === profile.language) ?? english[0];
    if (!voice) throw new Error("Install a local English speech voice to read mail offline.");
    await new Promise<void>((resolve, reject) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = profile.language;
      utterance.rate = 0.95;
      this.settle = resolve;
      utterance.onend = () => resolve();
      utterance.onerror = (event) => {
        if (event.error === "canceled" || event.error === "interrupted") resolve();
        else reject(new Error(`Car assistant speech failed: ${event.error}`));
      };
      utterance.onboundary = (event) => {
        if (event.name === "word") this.onBoundary?.(event.charIndex, event.charLength);
      };
      synthesis.speak(utterance);
    });
  }

  cancel() {
    this.generation += 1;
    this.audio?.pause();
    this.audio = undefined;
    window.speechSynthesis?.cancel();
    this.settle?.();
    this.settle = undefined;
  }
}

export class DriveChime {
  private context?: AudioContext;
  private tones: OscillatorNode[] = [];

  async unlock() {
    this.context ??= new AudioContext();
    await this.context.resume();
  }

  play() {
    const context = this.context;
    if (!context || context.state !== "running") throw new Error("Click to start before playing audio.");
    this.stop();
    [660, 880].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime + index * 0.17;
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.08, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.38);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.4);
      this.tones.push(oscillator);
    });
  }

  stop() {
    this.tones.forEach((tone) => { tone.stop(); tone.disconnect(); });
    this.tones = [];
  }

  dispose() {
    this.stop();
    if (this.context) void this.context.close();
    this.context = undefined;
  }
}
