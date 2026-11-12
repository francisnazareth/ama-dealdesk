import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DrivePage from "./DrivePage";
import { driveConfig, mailCaption, readDriveOptions, tripAt } from "./driveConfig";
import { isDriveMail } from "./driveEvents";

const audio = vi.hoisted(() => ({
  speak: vi.fn(),
  cancel: vi.fn(),
  play: vi.fn(),
  stop: vi.fn(),
  unlock: vi.fn(async () => {}),
  dispose: vi.fn(),
}));
vi.mock("./voiceOutput", () => ({
  BrowserVoiceOutput: class { speak = audio.speak; cancel = audio.cancel; },
  DriveChime: class { play = audio.play; stop = audio.stop; unlock = audio.unlock; dispose = audio.dispose; },
}));
vi.mock("./driveEvents", async (original) => ({
  ...await original<typeof import("./driveEvents")>(),
  connectDriveEvents: vi.fn(() => () => {}),
}));

describe("driving display", () => {
  let container: HTMLDivElement;
  let root: Root;
  let finishSpeech: () => void;
  let frame: FrameRequestCallback | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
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

  it("reads only once, dismisses after speech, opens the placeholder and fully resets", async () => {
    await render();
    await start();
    await key("m");
    await key("m");
    expect(audio.play).toHaveBeenCalledOnce();
    expect(state()).toBe("mailIncoming");
    await advance(1200);
    expect(state()).toBe("mailReading");
    expect(audio.speak).toHaveBeenCalledWith(mailCaption(driveConfig.mail), "car-assistant");
    await key("m");
    expect(audio.speak).toHaveBeenCalledOnce();
    await act(async () => finishSpeech());
    expect(state()).toBe("mailDone");
    expect(container.textContent).toContain(driveConfig.hint);
    await advance(3999);
    expect(container.querySelector(".drive-banner-visible")).not.toBeNull();
    await advance(1);
    expect(container.querySelector(".drive-banner-visible")).toBeNull();
    expect(container.querySelector(".drive-app-mail em")).not.toBeNull();
    await key(" ", "Space");
    expect(state()).toBe("atlas");
    expect(container.textContent).toContain(driveConfig.placeholder);
    expect(container.querySelector(".drive-listening")).not.toBeNull();
    await act(async () => window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" })));
    expect(container.querySelector(".drive-listening")).toBeNull();
    await key("r");
    expect(state()).toBe("idle");
    expect(container.querySelector(".drive-caption")).toBeNull();
    expect(container.querySelector(".drive-app-mail em")).toBeNull();
    expect(container.textContent).toContain("18 min · 11.0 km");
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
    expect(tripAt(1, 0)).toEqual({ minutes: 0, km: "0", arrival: new Date(0) });
    expect(tripAt(0.99999, 0)).toMatchObject({ minutes: 1, km: "0.1" });
  });
});
