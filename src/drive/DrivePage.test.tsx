import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DrivePage from "./DrivePage";
import { driveConfig, mailCaption, readDriveOptions, tripAt } from "./driveConfig";
import { connectDriveEvents, isDriveMail, startDriveIntakePolling } from "./driveEvents";

type VoiceCallbacks = ConstructorParameters<typeof import("./voiceClient").DriveVoiceClient>[1];
const atlas = vi.hoisted(() => ({
  start: vi.fn(), requestEnd: vi.fn(), close: vi.fn(), unlock: vi.fn(async () => {}), dispose: vi.fn(),
  stopWake: vi.fn(), wake: undefined as (() => void) | undefined,
  callbacks: undefined as VoiceCallbacks | undefined,
}));
vi.mock("./voiceAudio", () => ({
  DriveVoiceAudio: class { unlock = atlas.unlock; dispose = atlas.dispose; },
}));
vi.mock("./voiceClient", () => ({
  DriveVoiceClient: class {
    constructor(_audio: unknown, callbacks: VoiceCallbacks) { atlas.callbacks = callbacks; }
    start = atlas.start; requestEnd = atlas.requestEnd; close = atlas.close;
  },
}));
vi.mock("./wakeListener", () => ({
  startWakeListener: (wake: () => void, available: (value: boolean) => void) => {
    atlas.wake = wake; available(false); return atlas.stopWake;
  },
}));

const audio = vi.hoisted(() => ({
  speak: vi.fn(),
  cancel: vi.fn(),
  play: vi.fn(),
  stop: vi.fn(),
  unlock: vi.fn(async () => {}),
  dispose: vi.fn(),
  stopPolling: vi.fn(),
}));
const music = vi.hoisted(() => ({
  play: vi.fn(), stop: vi.fn(),
  error: undefined as ((error: Error) => void) | undefined,
}));
vi.mock("./voiceOutput", () => ({
  BrowserVoiceOutput: class { speak = audio.speak; cancel = audio.cancel; },
  DriveChime: class { play = audio.play; stop = audio.stop; unlock = audio.unlock; dispose = audio.dispose; },
  DriveMusic: class {
    constructor(_source: string, onError: (error: Error) => void) { music.error = onError; }
    play = music.play; stop = music.stop;
  },
}));
vi.mock("./driveEvents", async (original) => ({
  ...await original<typeof import("./driveEvents")>(),
  connectDriveEvents: vi.fn(() => () => {}),
  startDriveIntakePolling: vi.fn(() => audio.stopPolling),
}));

describe("driving display", () => {
  let container: HTMLDivElement;
  let root: Root;
  let finishSpeech: () => void;
  let frame: FrameRequestCallback | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    atlas.wake = undefined;
    atlas.callbacks = undefined;
    music.error = undefined;
    window.history.replaceState({}, "", "/drive?duration=5&hints=1");
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frame = callback; return 1; });
    vi.stubGlobal("cancelAnimationFrame", () => { frame = undefined; });
    Object.defineProperty(SVGElement.prototype, "getTotalLength", { configurable: true, value: () => 1000 });
    Object.defineProperty(SVGElement.prototype, "getPointAtLength", { configurable: true, value: (length: number) => ({ x: length, y: 1000 - length }) });
    audio.speak.mockImplementation(() => new Promise<void>((resolve) => { finishSpeech = resolve; }));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    delete (SVGElement.prototype as SVGElement & { getTotalLength?: unknown }).getTotalLength;
    delete (SVGElement.prototype as SVGElement & { getPointAtLength?: unknown }).getPointAtLength;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const render = async () => { await act(async () => { root.render(<DrivePage />); }); };
  const key = async (value: string, code = value) => {
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: value, code, bubbles: true })));
  };
  const start = async () => {
    await act(async () => container.querySelector<HTMLButtonElement>(".drive-start button")!.click());
  };
  const advance = async (milliseconds: number) => {
    await act(async () => { vi.advanceTimersByTime(milliseconds); });
  };
  const state = () => container.querySelector(".drive-stage")?.getAttribute("data-state");

  it("starts music on Start and stops for mail without resuming after readout, Atlas or reset", async () => {
    await render();
    expect(music.play).not.toHaveBeenCalled();
    await start();
    expect(music.play).toHaveBeenCalledOnce();
    await key("m");
    expect(music.stop).toHaveBeenCalledOnce();
    await advance(1200);
    await act(async () => finishSpeech());
    expect(music.play).toHaveBeenCalledOnce();
    await key("a");
    await act(async () => atlas.callbacks!.closed(false));
    await advance(250);
    await key("r");
    expect(music.play).toHaveBeenCalledOnce();
    const stops = music.stop.mock.calls.length;
    await act(async () => root.unmount());
    expect(music.stop).toHaveBeenCalledTimes(stops + 1);
  });

  it("stops music when Atlas opens directly before any mail arrives", async () => {
    await render();
    await start();
    await key("a");
    expect(music.stop).toHaveBeenCalledOnce();
    await act(async () => atlas.callbacks!.closed(false));
    await advance(250);
    expect(music.play).toHaveBeenCalledOnce();
  });

  it("shows a music failure without blocking mail or the driving demo", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await render();
      await start();
      const error = new Error("Music file unavailable");
      await act(async () => music.error!(error));
      expect(container.querySelector(".drive-playing")?.textContent).toContain(driveConfig.musicError);
      expect(log).toHaveBeenCalledWith("Drive music failed", error);
      await key("m");
      expect(state()).toBe("mailIncoming");
      expect(audio.play).toHaveBeenCalledOnce();
    } finally { log.mockRestore(); }
  });

  it("starts mailbox polling only on Start and stops immediately on a new submission, reset and unmount", async () => {
    await render();
    expect(startDriveIntakePolling).not.toHaveBeenCalled();
    await start();
    expect(startDriveIntakePolling).toHaveBeenCalledOnce();
    expect(state()).toBe("idle");
    const onMail = vi.mocked(connectDriveEvents).mock.calls[0][0];
    await act(async () => onMail({ ...driveConfig.mail, submissionId: "SUB-NEW-MAIL" }));
    expect(audio.stopPolling).toHaveBeenCalledOnce();
    expect(state()).toBe("mailIncoming");
    await key("r");
    expect(audio.stopPolling).toHaveBeenCalledTimes(2);
    await act(async () => root.unmount());
    expect(audio.stopPolling).toHaveBeenCalledTimes(3);
  });

  it("reads only once, arms wake only after speech, opens Atlas and fully resets", async () => {
    await render();
    await start();
    await key("m");
    await key("m");
    expect(audio.play).toHaveBeenCalledOnce();
    expect(state()).toBe("mailIncoming");
    await advance(1200);
    expect(state()).toBe("mailReading");
    expect(atlas.wake).toBeUndefined();
    expect(audio.speak).toHaveBeenCalledWith(mailCaption(driveConfig.mail), "car-assistant");
    await key("m");
    expect(audio.speak).toHaveBeenCalledOnce();
    await act(async () => finishSpeech());
    expect(state()).toBe("mailDone");
    expect(atlas.wake).toBeTypeOf("function");
    expect(container.textContent).toContain(driveConfig.wakeUnavailable);
    expect(container.textContent).toContain(driveConfig.hint);
    await advance(3999);
    expect(container.querySelector(".drive-banner-visible")).not.toBeNull();
    await advance(1);
    expect(container.querySelector(".drive-banner-visible")).toBeNull();
    expect(container.querySelector(".drive-app-mail em")).not.toBeNull();
    await key(" ", "Space");
    expect(state()).toBe("atlas");
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.textContent).toContain("AI assistant");
    expect(atlas.start).toHaveBeenCalledOnce();
    expect(container.querySelector(".drive-listening")).not.toBeNull();
    await act(async () => window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" })));
    expect(container.querySelector(".drive-listening")).toBeNull();
    await key("r");
    expect(state()).toBe("idle");
    expect(container.querySelector(".drive-caption")).toBeNull();
    expect(container.querySelector(".drive-app-mail em")).toBeNull();
    expect(container.textContent).toContain("18 min · 11.0 km");
    expect(atlas.close).toHaveBeenCalled();
  });

  it("opens automatically once after read-out, shows readiness/captions and returns after farewell", async () => {
    window.history.replaceState({}, "", "/drive?wake=auto&submissionId=SUB-QUERY");
    await render();
    await start();
    const onMail = vi.mocked(connectDriveEvents).mock.calls[0][0];
    await act(async () => onMail({ ...driveConfig.mail, submissionId: "SUB-MAIL" }));
    await advance(1200);
    await key("a");
    expect(atlas.start).not.toHaveBeenCalled();
    await act(async () => finishSpeech());
    await advance(1499);
    expect(state()).toBe("mailDone");
    await advance(1);
    expect(atlas.start).toHaveBeenCalledWith("SUB-MAIL");
    expect(atlas.stopWake).toHaveBeenCalled();
    await act(async () => atlas.callbacks!.change({ state: "speaking", ready: true, user: "What is the total limit?", assistant: "195 million euros." }));
    expect(container.textContent).toContain("Files ready");
    expect(container.textContent).toContain("195 million euros.");
    await key("Escape");
    expect(atlas.requestEnd).toHaveBeenCalledOnce();
    await act(async () => atlas.callbacks!.closed(true));
    await advance(250);
    expect(state()).toBe("mailDone");
    expect(container.querySelector(".drive-voice-toast")?.textContent).toBe(driveConfig.voiceToast);
    await advance(4000);
    expect(state()).toBe("mailDone");
    expect(atlas.start).toHaveBeenCalledOnce();
    expect(container.querySelector(".drive-voice-toast")).toBeNull();
  });

  it("supports wake/A/mic fallbacks and recovers from an unavailable session", async () => {
    await render();
    await start();
    await act(async () => container.querySelector<HTMLButtonElement>(".drive-voice-button")!.click());
    expect(state()).toBe("atlas");
    await act(async () => atlas.callbacks!.error("Microphone permission denied."));
    expect(container.textContent).toContain("Atlas is unavailable right now");
    await advance(3000);
    await advance(250);
    expect(state()).toBe("idle");
    await act(async () => atlas.wake!());
    expect(state()).toBe("atlas");
    await key("r");
    await key("a");
    expect(state()).toBe("atlas");
    expect(container.querySelector(".drive-app-mail em")).toBeNull();
  });

  it("allows immediate Read aloud and ignores a canceled speech completion after reset", async () => {
    await render();
    await start();
    await key("m");
    await act(async () => container.querySelector<HTMLButtonElement>(".drive-banner button")!.click());
    expect(state()).toBe("mailReading");
    await key("r");
    await act(async () => finishSpeech());
    await advance(5000);
    expect(state()).toBe("idle");
    expect(audio.speak).toHaveBeenCalledOnce();
    expect(audio.cancel).toHaveBeenCalled();
  });

  it("queues auto-mail behind audio activation, and rearms it on reset", async () => {
    window.history.replaceState({}, "", "/drive?autostartMailAfter=2");
    await render();
    await advance(2000);
    expect(state()).toBe("idle");
    expect(audio.play).not.toHaveBeenCalled();
    await start();
    expect(state()).toBe("mailIncoming");
    await key("r");
    await advance(1999);
    expect(state()).toBe("idle");
    await advance(1);
    expect(state()).toBe("mailIncoming");
  });

  it("pauses without advancing, then parks with exactly zero distance and no new frame", async () => {
    await render();
    expect(container.querySelector(".drive-turn")?.textContent).toContain("Mythenquai");
    expect(Array.from(container.querySelectorAll("textPath")).map((label) => label.textContent))
      .toEqual(["Mythenquai", "General-Guisan-Quai", "Stockerstrasse", "Bleicherweg", "Talstrasse"]);
    await act(async () => frame!(0));
    await key("p");
    await act(async () => frame!(3000));
    expect(container.textContent).toContain("18 min · 11.0 km");
    await key("p");
    await act(async () => frame!(5500));
    expect(container.textContent).toContain("9 min · 5.5 km");
    expect(container.querySelector(".drive-turn")?.textContent).toContain("Stockerstrasse");
    await act(async () => { const callback = frame!; frame = undefined; callback(8000); });
    expect(container.textContent).toContain("0 min · 0 km");
    expect(container.textContent).toContain(driveConfig.routeComplete);
    expect(frame).toBeUndefined();
  });

  it("steps the reduced-motion camera only every two seconds and at the destination", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    await render();
    await act(async () => frame!(0));
    const marker = container.querySelector('g[filter="url(#drive-car-shadow)"]')!;
    const initial = marker.getAttribute("transform");
    await act(async () => frame!(1999));
    expect(marker.getAttribute("transform")).toBe(initial);
    await act(async () => frame!(2000));
    expect(marker.getAttribute("transform")).not.toBe(initial);
    await act(async () => frame!(5000));
    expect(container.textContent).toContain("0 min · 0 km");
  });
});

describe("drive inputs", () => {
  it("rejects malformed configuration and live-mail data", () => {
    expect(readDriveOptions("?duration=NaN&autostartMailAfter=-2")).toMatchObject({ duration: 300, autostartMailAfter: 0 });
    expect(readDriveOptions("?duration=2&hints=1")).toMatchObject({ duration: 2, hints: true });
    expect(isDriveMail(driveConfig.mail)).toBe(true);
    expect(isDriveMail({ ...driveConfig.mail, attachmentCount: -1 })).toBe(false);
    expect(isDriveMail({ ...driveConfig.mail, subject: "" })).toBe(false);
    expect(isDriveMail({ ...driveConfig.mail, submissionId: "../other" })).toBe(false);
    expect(tripAt(1, 0)).toEqual({ minutes: 0, km: "0", arrival: new Date(0) });
    expect(tripAt(0.99999, 0)).toMatchObject({ minutes: 1, km: "0.1" });
  });
});
