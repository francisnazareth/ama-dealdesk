import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserVoiceOutput, DriveMusic } from "./voiceOutput";
import { driveConfig } from "./driveConfig";

describe("drive background music", () => {
  let audio: HTMLAudioElement;
  let music: DriveMusic;
  const onError = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    onError.mockClear();
    audio = document.createElement("audio");
    vi.spyOn(audio, "play").mockResolvedValue();
    vi.spyOn(audio, "pause").mockImplementation(() => {});
    vi.spyOn(audio, "load").mockImplementation(() => {});
    vi.stubGlobal("Audio", vi.fn(function () { return audio; }));
    music = new DriveMusic("/assets/instrumental.mp3", onError);
  });

  afterEach(() => {
    music.stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("does not load or autoplay until started, then loops quietly without restarting", () => {
    expect(Audio).not.toHaveBeenCalled();
    music.play();
    music.play();
    expect(Audio).toHaveBeenCalledExactlyOnceWith("/assets/instrumental.mp3");
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.loop).toBe(true);
    expect(audio.volume).toBe(0.12);
  });

  it("stops and releases the track when interrupted, without scheduling a resume", () => {
    music.play();
    music.stop();
    music.stop();
    vi.advanceTimersByTime(60_000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.pause).toHaveBeenCalledOnce();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.onerror).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not report an intentional stop as a playback failure", async () => {
    let rejectPlay: ((error: Error) => void) | undefined;
    vi.mocked(audio.play).mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectPlay = reject; }));
    music.play();
    music.stop();
    rejectPlay!(new DOMException("Playback interrupted by stop", "AbortError"));
    await Promise.resolve();
    expect(onError).not.toHaveBeenCalled();
  });

  it("reports blocked playback and media failures without hiding them", async () => {
    vi.mocked(audio.play).mockRejectedValueOnce(new Error("Playback blocked"));
    music.play();
    await Promise.resolve();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "Playback blocked" }));
    audio.dispatchEvent(new Event("error"));
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("media error") }));
  });
});

describe("offline voice output", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("uses a local English female voice, forwards word boundaries, and resolves on end", async () => {
    const local = { name: "Microsoft Zira", lang: "en-US", localService: true };
    const remote = { name: "Online Jenny", lang: "en-GB", localService: false };
    let spoken: SpeechSynthesisUtterance | undefined;
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", {
      getVoices: () => [remote, local],
      cancel: vi.fn(),
      speak: (utterance: SpeechSynthesisUtterance) => { spoken = utterance; },
    });
    const output = new BrowserVoiceOutput();
    const boundary = vi.fn();
    output.onBoundary = boundary;
    let resolved = false;
    const completion = output.speak("A live message.", driveConfig.voices.carAssistant.id).then(() => { resolved = true; });
    expect(spoken?.voice).toBe(local);
    expect(spoken?.rate).toBe(0.95);
    expect(resolved).toBe(false);
    spoken!.onboundary!.call(spoken!, { name: "word", charIndex: 2, charLength: 4 } as SpeechSynthesisEvent);
    expect(boundary).toHaveBeenCalledWith(2, 4);
    spoken!.onend!.call(spoken!, {} as SpeechSynthesisEvent);
    await completion;
    expect(resolved).toBe(true);
  });

  it("never starts delayed speech after a reset while voices are loading", async () => {
    vi.useFakeTimers();
    const speak = vi.fn();
    vi.stubGlobal("speechSynthesis", {
      getVoices: () => [],
      cancel: vi.fn(),
      speak,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const output = new BrowserVoiceOutput();
    const completion = output.speak("Canceled mail", driveConfig.voices.carAssistant.id);
    output.cancel();
    await vi.advanceTimersByTimeAsync(1000);
    await completion;
    expect(speak).not.toHaveBeenCalled();
  });

  it("reports missing offline voices instead of sending speech to a network service", async () => {
    vi.stubGlobal("speechSynthesis", {
      getVoices: () => [{ name: "Online English", lang: "en-US", localService: false }],
      cancel: vi.fn(),
    });
    await expect(new BrowserVoiceOutput().speak("Mail", driveConfig.voices.carAssistant.id))
      .rejects.toThrow("Install a local English speech voice");
  });
});
