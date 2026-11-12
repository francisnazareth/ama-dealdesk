import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserVoiceOutput } from "./voiceOutput";
import { driveConfig } from "./driveConfig";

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
