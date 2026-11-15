import { SESSION_STORAGE_KEY } from "../auth";
import type { DriveMail } from "./driveConfig";

export function startDriveIntakePolling() {
  let closed = false, inFlight = false;
  const controller = new AbortController();
  const stop = () => {
    closed = true;
    clearInterval(interval);
    clearTimeout(deadline);
    controller.abort();
    window.removeEventListener("offline", stop);
  };
  const poll = async () => {
    if (closed || inFlight) return;
    const session = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!session || !navigator.onLine) { stop(); return; }
    inFlight = true;
    try {
      const response = await fetch("/api/intake/poll-now", {
        method: "POST", headers: { "x-atlas-demo-session": session }, signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Mailbox poll returned ${response.status}.`);
    } catch (error) {
      if (!closed) console.warn("Drive immediate mailbox poll unavailable; normal intake remains active", error);
      stop();
    } finally { inFlight = false; }
  };
  const interval = window.setInterval(() => { void poll(); }, 8000);
  const deadline = window.setTimeout(stop, 60_000);
  window.addEventListener("offline", stop);
  void poll();
  return stop;
}

export function isDriveMail(value: unknown): value is DriveMail {
  if (!value || typeof value !== "object") return false;
  const mail = value as Record<string, unknown>;
  return typeof mail.sender === "string" && mail.sender.trim().length > 0 && mail.sender.length <= 200
    && typeof mail.subject === "string" && mail.subject.trim().length > 0 && mail.subject.length <= 500
    && typeof mail.attachmentCount === "number" && Number.isInteger(mail.attachmentCount)
    && mail.attachmentCount >= 0 && mail.attachmentCount <= 100
    && (mail.submissionId === undefined || (typeof mail.submissionId === "string" && /^[A-Za-z0-9._-]+$/.test(mail.submissionId)));
}

export function connectDriveEvents(onMail: (mail: DriveMail) => void, onStatus: (status: "ready" | "unavailable" | "signed-out") => void) {
  let controller: AbortController | undefined;
  let retry: number | undefined;
  let closed = false;
  let lastId = "";
  const connect = async () => {
    if (closed || !navigator.onLine || controller) return;
    const session = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!session) { onStatus("signed-out"); return; }
    controller = new AbortController();
    try {
      const response = await fetch("/api/demo/drive-events", {
        headers: { "x-atlas-demo-session": session, ...(lastId ? { "Last-Event-ID": lastId } : {}) },
        signal: controller.signal,
      });
      if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
        throw new Error(`Drive event feed returned ${response.status}.`);
      }
      onStatus("ready");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (!closed) {
        const result = await reader.read();
        if (result.done) throw new Error("Drive event feed disconnected.");
        buffer += decoder.decode(result.value, { stream: true }).replace(/\r\n/g, "\n");
        let boundary: number;
        while ((boundary = buffer.indexOf("\n\n")) !== -1) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const lines = block.split("\n");
          const data = lines.filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
          const id = lines.find((line) => line.startsWith("id:"))?.slice(3).trim();
          if (!data) {
            if (id !== undefined) lastId = id;
            continue;
          }
          const mail: unknown = JSON.parse(data);
          if (!isDriveMail(mail)) throw new Error("Invalid drive mail event.");
          if (id && id === lastId) continue;
          if (id) lastId = id;
          onMail(mail);
        }
      }
    } catch (error) {
      if (!closed && !controller?.signal.aborted) {
        console.warn("Drive live mail unavailable", error);
        onStatus("unavailable");
      }
    } finally {
      controller = undefined;
      if (!closed) retry = window.setTimeout(() => { void connect(); }, 5000);
    }
  };
  const online = () => { clearTimeout(retry); void connect(); };
  const offline = () => { controller?.abort(); onStatus("unavailable"); };
  window.addEventListener("online", online);
  window.addEventListener("offline", offline);
  if (!navigator.onLine) onStatus("unavailable");
  void connect();
  return () => {
    closed = true;
    clearTimeout(retry);
    controller?.abort();
    window.removeEventListener("online", online);
    window.removeEventListener("offline", offline);
  };
}
