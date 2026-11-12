import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "../auth";
import { createRealSubmissionService } from "./submissionService";

class Socket extends EventTarget {
  static instances: Socket[] = [];
  send = vi.fn();
  constructor(readonly url: string) { super(); Socket.instances.push(this); }
  close() { this.dispatchEvent(new Event("close")); }
  message(value: unknown) { this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(value) })); }
}
beforeEach(() => {
  vi.useFakeTimers();
  Socket.instances = [];
  vi.stubGlobal("WebSocket", Socket);
  localStorage.setItem(SESSION_STORAGE_KEY, "saved-session");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

it("authenticates the live collection and refreshes on receipt, completion and reconnect without a page reload", () => {
  const changed = vi.fn(), stop = createRealSubmissionService().connectInbox!(changed);
  const socket = Socket.instances[0];
  expect(socket.url).toMatch(/\/api\/submissions\/events$/);
  socket.dispatchEvent(new Event("open"));
  expect(JSON.parse(socket.send.mock.calls[0][0])).toEqual({ type: "authenticate", session: "saved-session" });
  socket.message({ type: "submission.connected" });
  socket.message({ type: "submission.received", submissionId: "SUB-EMAIL" });
  socket.message({ type: "submission.updated", submissionId: "SUB-EMAIL" });
  socket.message({ type: "submission.activity" });
  expect(changed).toHaveBeenCalledTimes(3);
  socket.close();
  vi.advanceTimersByTime(1500);
  expect(Socket.instances).toHaveLength(2);
  Socket.instances[1].message({ type: "submission.connected" });
  expect(changed).toHaveBeenCalledTimes(4);
  stop();
  vi.advanceTimersByTime(1500);
  expect(Socket.instances).toHaveLength(2);
});
