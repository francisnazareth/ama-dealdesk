import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "../auth";
import { connectDriveEvents } from "./driveEvents";

describe("drive mail reconnects", () => {
  const fetcher = vi.fn<typeof fetch>();
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  const onMail = vi.fn();
  const onStatus = vi.fn();
  const mail = { submissionId: "SUB-NEW", sender: "New broker", subject: "New submission", attachmentCount: 5 };
  let stop: (() => void) | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    streams.length = 0;
    localStorage.setItem(SESSION_STORAGE_KEY, "test-session");
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetcher.mockImplementation(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) { streams.push(controller); },
    }), { headers: { "Content-Type": "text/event-stream" } }));
    vi.stubGlobal("fetch", fetcher);
  });

  afterEach(async () => {
    stop?.();
    stop = undefined;
    for (const stream of streams) stream.error(new Error("Test complete"));
    await vi.advanceTimersByTimeAsync(0);
    localStorage.removeItem(SESSION_STORAGE_KEY);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const send = async (index: number, text: string) => {
    streams[index].enqueue(new TextEncoder().encode(text));
    await vi.advanceTimersByTimeAsync(0);
  };
  const connect = async () => {
    stop = connectDriveEvents(onMail, onStatus);
    await vi.advanceTimersByTimeAsync(0);
  };
  const disconnect = async () => {
    streams[streams.length - 1].error(new TypeError("network error"));
    await vi.advanceTimersByTimeAsync(5000);
  };
  const resumedCursor = () => new Headers(fetcher.mock.calls.at(-1)?.[1]?.headers).get("Last-Event-ID");
  const event = (id: string) => `id: ${id}\nevent: mail\ndata: ${JSON.stringify(mail)}\n\n`;

  it("resumes from the connection cursor when the first email arrives during a disconnect", async () => {
    await connect();
    await send(0, "id: 0\n: drive mail connected\n\n");
    expect(onMail).not.toHaveBeenCalled();
    await disconnect();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(resumedCursor()).toBe("0");
    await send(1, "id: 0\n: drive mail connected\n\n" + event("first-mail"));
    expect(onMail).toHaveBeenCalledExactlyOnceWith(mail);
  });

  it("keeps the delivered mail cursor and does not read replay duplicates twice", async () => {
    await connect();
    await send(0, "id: 0\n: drive mail connected\n\n" + event("first-mail"));
    await disconnect();
    expect(resumedCursor()).toBe("first-mail");
    await send(1, "id: first-mail\n: drive mail connected\n\n" + event("first-mail") + event("next-mail"));
    expect(onMail).toHaveBeenCalledTimes(2);
    expect(onMail).toHaveBeenLastCalledWith(mail);
  });

  it("does not advance the replay cursor past an invalid mail event", async () => {
    await connect();
    await send(0, "id: baseline\n: drive mail connected\n\n");
    await send(0, 'id: invalid-mail\ndata: {"sender":""}\n\n');
    expect(onStatus).toHaveBeenLastCalledWith("unavailable");
    expect(onMail).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(resumedCursor()).toBe("baseline");
  });
});
