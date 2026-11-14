// @vitest-environment node
import { createServer, type Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleDriveApi, publishDriveMail } from "./drive-events.mjs";

describe("demo mailbox feed", () => {
  let server: Server;
  let origin: string;
  const token = "test-mailbox-token-at-least-24-characters";
  const payload = {
    source: "broker-mailbox", messageId: "mail-1", sender: "Wharfside Re Brokers",
    subject: "A live renewal", attachmentCount: 3,
  };
  beforeEach(async () => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("DRIVE_MAILBOX_TOKEN", token);
    server = createServer((request, response) => {
      void handleDriveApi(request, response, new URL(request.url!, "http://localhost").pathname,
        (session) => session === "valid-session").then((handled) => {
        if (!handled) { response.writeHead(404); response.end(); }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address");
    origin = `http://127.0.0.1:${address.port}`;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    vi.unstubAllEnvs();
  });
  const post = (body: unknown, authorization = `Bearer ${token}`) => fetch(`${origin}/api/demo/drive-mail`, {
    method: "POST", headers: { "Content-Type": "application/json", authorization }, body: JSON.stringify(body),
  });

  it("gates both endpoints and rejects unauthenticated or malformed mailbox requests", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    expect((await post(payload)).status).toBe(404);
    expect((await fetch(`${origin}/api/demo/drive-events`)).status).toBe(404);
    vi.stubEnv("DEMO_MODE", "true");
    expect((await post(payload, "Bearer wrong")).status).toBe(401);
    expect((await fetch(`${origin}/api/demo/drive-events`)).status).toBe(401);
    expect((await post({ ...payload, source: "manual" })).status).toBe(400);
    expect((await post({ ...payload, attachmentCount: -1 })).status).toBe(400);
  });

  it("replays the first accepted email when the stream disconnects before receiving any mail", async () => {
    const response = await fetch(`${origin}/api/demo/drive-events`, {
      headers: { "x-atlas-demo-session": "valid-session" },
    });
    const reader = response.body!.getReader();
    const greeting = new TextDecoder().decode((await reader.read()).value);
    const cursor = /^id: (.+)$/m.exec(greeting)?.[1];
    expect(cursor).toBeTruthy();
    await reader.cancel();
    publishDriveMail({ submissionId: "SUB-RECONNECT", sender: { displayName: "A broker", company: "New broker" },
      subject: "Arrived while disconnected", attachmentCount: 5 });
    const replay = await fetch(`${origin}/api/demo/drive-events`, {
      headers: { "x-atlas-demo-session": "valid-session", "Last-Event-ID": cursor! },
      signal: AbortSignal.timeout(2000),
    });
    const replayReader = replay.body!.getReader();
    let text = "";
    while (!text.includes('"submissionId":"SUB-RECONNECT"')) {
      const chunk = await replayReader.read();
      if (chunk.done) throw new Error("The stream ended before replaying the accepted email.");
      text += new TextDecoder().decode(chunk.value);
    }
    expect(text).toContain('"subject":"Arrived while disconnected"');
    expect(text.match(/event: mail/g)).toHaveLength(1);
    await replayReader.cancel();
  });

  it("establishes a cursor without replaying old mail to a newly opened drive page", async () => {
    const id = publishDriveMail({ submissionId: "SUB-OLD", sender: { displayName: "A broker", company: "Old broker" },
      subject: "Received before opening the drive", attachmentCount: 2 });
    const response = await fetch(`${origin}/api/demo/drive-events`, {
      headers: { "x-atlas-demo-session": "valid-session" },
    });
    const reader = response.body!.getReader();
    const text = new TextDecoder().decode((await reader.read()).value);
    expect(text).toContain(`id: ${id}\n`);
    expect(text).not.toContain("event: mail");
    await reader.cancel();
  });

  it("streams real sender/subject, suppresses duplicates, and replays missed events", async () => {
    const controller = new AbortController();
    const response = await fetch(`${origin}/api/demo/drive-events`, {
      headers: { "x-atlas-demo-session": "valid-session" }, signal: controller.signal,
    });
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const reader = response.body!.getReader();
    await reader.read();
    const accepted = await post(payload);
    expect(accepted.status).toBe(202);
    const first = await accepted.json() as { eventId: string };
    const event = new TextDecoder().decode((await reader.read()).value);
    expect(event).toContain('"sender":"Wharfside Re Brokers"');
    expect(event).toContain('"subject":"A live renewal"');
    expect((await (await post(payload)).json()).status).toBe("duplicate");
    await reader.cancel();
    controller.abort();
    await post({ ...payload, messageId: "mail-2", subject: "Missed renewal" });
    const replay = await fetch(`${origin}/api/demo/drive-events`, {
      headers: { "x-atlas-demo-session": "valid-session", "Last-Event-ID": first.eventId },
    });
    const replayReader = replay.body!.getReader();
    let replayText = new TextDecoder().decode((await replayReader.read()).value);
    if (!replayText.includes("Missed renewal")) replayText += new TextDecoder().decode((await replayReader.read()).value);
    expect(replayText).toContain("Missed renewal");
    expect(replayText).not.toContain('"subject":"A live renewal"');
    await replayReader.cancel();
  });
  it("pushes accepted intake receipts through the existing driving-display stream", async () => {
    const response = await fetch(`${origin}/api/demo/drive-events`, { headers: { "x-atlas-demo-session": "valid-session" } });
    const reader = response.body!.getReader();
    await reader.read();
    publishDriveMail({ submissionId: "SUB-EMAIL", sender: { displayName: "Andre Lawson", company: "Wharfside Re Brokers" },
      subject: "Email intake renewal", attachmentCount: 5 });
    const text = new TextDecoder().decode((await reader.read()).value);
    expect(text).toContain('"submissionId":"SUB-EMAIL"');
    expect(text).toContain('"sender":"Wharfside Re Brokers"');
    expect(text).toContain('"subject":"Email intake renewal"');
    await reader.cancel();
  });
});
