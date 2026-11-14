// @vitest-environment node
import { createServer } from "node:http";
import { once } from "node:events";
import WebSocket from "ws";
import { afterEach, expect, it, vi } from "vitest";
import { attachVoiceWebSocketServer, VOICE_GREETING, VOICE_FAREWELL } from "./voice-relay.mjs";
import { voiceSettings } from "./voice-live.mjs";

const cleanup = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const stop of cleanup.splice(0).reverse()) await stop();
});
async function harness(overrides = {}, authenticate = true, timeZone) {
  const server = createServer((_request, response) => response.end());
  let handlers, listener;
  const events = [], audio = [], context = { submissionId: "SUB-VOICE-TEST", searchStatus: "ready",
    metadata: { subject: "Renewal", broker: "Broker", attachmentCount: 5 },
    brief: { status: "briefReady", currency: "EUR", layers: [], totals: { limit: 195_000_000 },
      parties: {}, dates: {}, catModel: {}, lossHistory: {}, terms: {} } };
  const upstream = { updateSession: vi.fn(async () => {}), sendEvent: vi.fn(async () => {}),
    addConversationItem: vi.fn(async () => {}), sendAudio: vi.fn(async () => {}), dispose: vi.fn(async () => {}) };
  const deps = { settings: () => voiceSettings({ VOICELIVE_ENDPOINT: "https://voice.invalid", VOICELIVE_API_VERSION: "2026-01-01-preview" }),
    demoEnabled: () => true, validateSession: () => ({ userId: "usr-underwriter" }),
    loadContext: vi.fn(async () => structuredClone(context)), recordEvent: vi.fn(async () => {}), endSession: vi.fn(async () => {}),
    subscribe: (_id, callback) => { listener = callback; return vi.fn(); },
    searchSubmission: vi.fn(async () => []), connect: async (_settings, callbacks) => { handlers = callbacks; return upstream; },
    log: vi.fn(), ...overrides };
  const stop = attachVoiceWebSocketServer(server, deps);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  cleanup.push(async () => { await stop(); await new Promise(resolve => server.close(resolve)); });
  const url = `ws://127.0.0.1:${server.address().port}/api/voice/ws?submissionId=SUB-VOICE-TEST${timeZone ? `&timeZone=${encodeURIComponent(timeZone)}` : ""}`;
  const client = new WebSocket(url, { origin: "http://localhost:5173" });
  client.on("error", () => {});
  client.on("message", (value, binary) => binary ? audio.push(Buffer.from(value)) : events.push(JSON.parse(value.toString())));
  await once(client, "open");
  cleanup.push(async () => { client.terminate(); });
  if (authenticate) {
    client.send(JSON.stringify({ type: "authenticate", session: "{}" }));
    await vi.waitFor(() => expect(upstream.updateSession).toHaveBeenCalled());
  }
  return { client, upstream, deps, events, audio, context, url,
    emit: event => handlers.onEvent(event), readiness: event => listener(event) };
}
async function greet(h) {
  await h.emit({ type: "session.updated" });
  await h.emit({ type: "response.created", response: { id: "greeting" } });
}
async function farewell(h) {
  await greet(h);
  await h.emit({ type: "response.done", response: { id: "greeting", status: "completed" } });
  await h.emit({ type: "response.function_call_arguments.done", name: "end_conversation", callId: "end", arguments: "{}" });
  await vi.waitFor(() => expect(h.upstream.sendEvent).toHaveBeenCalledTimes(2));
  await h.emit({ type: "response.created", response: { id: "farewell" } });
}
it("greets once, translates PCM and stops stale playback on barge-in without forwarding raw events", async () => {
  const h = await harness();
  await greet(h);
  expect(h.upstream.sendEvent.mock.calls[0][0].response.instructions).toContain(VOICE_GREETING);
  await h.emit({ type: "session.updated", secret: "must-not-forward" });
  expect(h.upstream.sendEvent).toHaveBeenCalledOnce();
  await h.emit({ type: "response.audio.delta", responseId: "greeting", delta: Buffer.from([1, 2]).toString("base64") });
  await vi.waitFor(() => expect(h.audio).toHaveLength(1));
  h.client.send(Buffer.alloc(48_000));
  await vi.waitFor(() => expect(h.upstream.sendAudio).toHaveBeenCalled());
  await h.emit({ type: "input_audio_buffer.speech_started" });
  await h.emit({ type: "response.audio.delta", responseId: "greeting", delta: "AQI=" });
  await h.emit({ type: "response.done", response: { id: "greeting", status: "cancelled" } });
  await vi.waitFor(() => expect(h.events.some(e => e.type === "stop_playback")).toBe(true));
  expect(h.audio).toHaveLength(1);
  expect(h.upstream.sendEvent.mock.calls.at(-1)[0].type).toBe("response.cancel");
  expect(JSON.stringify(h.events)).not.toContain("must-not-forward");
  expect(h.events.at(-1).state).toBe("user_speaking");
});
it("keeps the introduction out of follow-up turns and refreshed session instructions", async () => {
  const h = await harness();
  await greet(h);
  await h.emit({ type: "response.done", response: { id: "greeting", status: "completed" } });
  for (const [index, question] of ["What is the total limit?", "And the currency?"].entries()) {
    h.client.send(JSON.stringify({ type: "conversation.item.create",
      item: { type: "message", role: "user", content: [{ type: "input_text", text: question }] } }));
    h.client.send(JSON.stringify({ type: "response.create" }));
    await vi.waitFor(() => expect(h.upstream.sendEvent).toHaveBeenCalledTimes(index + 2));
    const id = `answer-${index}`;
    await h.emit({ type: "response.created", response: { id } });
    await h.emit({ type: "response.done", response: { id, status: "completed" } });
    h.context.brief.batchId = `batch-${index}`;
    await h.readiness({ type: "submission.ready" });
    await vi.waitFor(() => expect(h.upstream.updateSession).toHaveBeenCalledTimes(index + 2));
    await h.emit({ type: "session.updated" });
  }
  const responses = h.upstream.sendEvent.mock.calls.map(([event]) => event);
  expect(responses).toHaveLength(3);
  expect(responses.filter(event => event.response.instructions?.includes(VOICE_GREETING))).toHaveLength(1);
  for (const [{ instructions }] of h.upstream.updateSession.mock.calls) {
    expect(instructions).toContain("Do not greet or reintroduce yourself on subsequent turns");
    expect(instructions).not.toContain("Disclose that you are AI at the start");
  }
  expect(h.upstream.addConversationItem.mock.calls.filter(([item]) => item.role === "user")).toHaveLength(2);
});
it("refreshes processing instructions on readiness without interrupting and closes only after the farewell response", async () => {
  const h = await harness();
  await greet(h);
  h.context.brief = { status: "processing" };
  await h.readiness({ type: "submission.ready" });
  await vi.waitFor(() => expect(h.upstream.updateSession).toHaveBeenCalledTimes(2));
  h.context.brief = { ...h.context.brief, status: "briefReady", batchId: "ready-batch", totals: {}, layers: [], parties: {}, dates: {} };
  h.readiness({ type: "submission.ready" });
  await vi.waitFor(() => expect(h.upstream.addConversationItem).toHaveBeenCalled());
  expect(h.upstream.sendEvent.mock.calls.some(([event]) => event.type === "response.cancel")).toBe(false);
  await h.emit({ type: "response.done", response: { id: "greeting", status: "completed" } });
  await h.emit({ type: "response.created", response: { id: "end-tool" } });
  await h.emit({ type: "response.function_call_arguments.done", name: "end_conversation", callId: "end-1", responseId: "end-tool", arguments: "{}" });
  await vi.waitFor(() => expect(h.upstream.addConversationItem.mock.calls.some(([item]) => item.type === "function_call_output")).toBe(true));
  expect(h.upstream.sendEvent).toHaveBeenCalledOnce();
  await h.emit({ type: "response.done", response: { id: "end-tool", status: "completed" } });
  expect(h.upstream.sendEvent.mock.calls.at(-1)[0].response.instructions).toContain(VOICE_FAREWELL);
  await h.emit({ type: "response.created", response: { id: "farewell" } });
  await h.emit({ type: "response.audio_transcript.done", responseId: "farewell", itemId: "farewell", transcript: VOICE_FAREWELL });
  await h.emit({ type: "response.done", response: { id: "farewell", status: "completed" } });
  await vi.waitFor(() => expect(h.events.some(e => e.type === "closing")).toBe(true));
  h.client.close();
  await vi.waitFor(() => expect(h.deps.endSession).toHaveBeenCalled());
  expect(h.deps.endSession.mock.calls[0][3]).toEqual([{ speaker: "assistant", text: VOICE_FAREWELL }]);
});
it("rejects foreign origins before upgrading or loading submission data", async () => {
  const h = await harness({}, false);
  const denied = new WebSocket(h.url, { origin: "https://evil.invalid" });
  denied.on("error", () => {});
  const [, response] = await once(denied, "unexpected-response");
  expect(response.statusCode).toBe(403);
  response.resume(); denied.terminate();
  expect(h.deps.loadContext).not.toHaveBeenCalled();
});
it("uses the browser time zone with an injected real-clock abstraction", async () => {
  const h = await harness({ getNow: () => new Date("2032-04-06T01:00:00Z") }, false, "America/New_York");
  h.context.brief.dates.quoteDeadline = "2032-04-06";
  h.client.send(JSON.stringify({ type: "authenticate", session: "{}" }));
  await vi.waitFor(() => expect(h.upstream.updateSession).toHaveBeenCalled());
  const { instructions } = h.upstream.updateSession.mock.calls[0][0];
  expect(instructions).toContain('"today":"2032-04-05"');
  expect(instructions).toContain('"quoteDaysUntil":1');
});
it("rejects invalid time zones before loading submission data", async () => {
  const h = await harness({}, false);
  const denied = new WebSocket(`${h.url}&timeZone=not-a-time-zone`, { origin: "http://localhost:5173" });
  denied.on("error", () => {});
  const [, response] = await once(denied, "unexpected-response");
  expect(response.statusCode).toBe(400);
  response.resume(); denied.terminate();
  expect(h.deps.loadContext).not.toHaveBeenCalled();
});
it("returns a four-second tool timeout and does not send a late tool reply", async () => {
  const h = await harness({ searchSubmission: vi.fn(() => new Promise(() => {})) });
  await greet(h);
  await h.emit({ type: "response.done", response: { id: "greeting", status: "completed" } });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  await h.emit({ type: "response.function_call_arguments.done", name: "search_submission", callId: "slow", arguments: '{"query":"hours"}' });
  await vi.advanceTimersByTimeAsync(4000);
  expect(h.upstream.addConversationItem.mock.calls.some(([item]) => item.output === '{"status":"timeout"}')).toBe(true);
  expect(h.deps.recordEvent.mock.calls.at(-1)[3]).toMatchObject({ durationMs: 4000, ok: false });
});
it("cancels a response that is created after barge-in and suppresses its audio", async () => {
  const h = await harness();
  await h.emit({ type: "session.updated" });
  await h.emit({ type: "input_audio_buffer.speech_started" });
  expect(h.upstream.sendEvent.mock.calls.at(-1)[0]).toEqual({ type: "response.cancel" });
  await h.emit({ type: "response.created", response: { id: "late-greeting" } });
  expect(h.upstream.sendEvent.mock.calls.at(-1)[0]).toEqual({ type: "response.cancel", responseId: "late-greeting" });
  await h.emit({ type: "response.audio.delta", responseId: "late-greeting", delta: "AQI=" });
  expect(h.audio).toHaveLength(0);
});
it("closes both sockets at ten minutes and counts final user turns only once", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const h = await harness();
  await greet(h);
  await h.emit({ type: "conversation.item.input_audio_transcription.completed", itemId: "user-1", transcript: "Hello Atlas" });
  await h.emit({ type: "conversation.item.input_audio_transcription.completed", itemId: "user-1", transcript: "Hello Atlas" });
  await vi.advanceTimersByTimeAsync(600_000);
  expect(h.upstream.dispose).toHaveBeenCalledOnce();
  expect(h.deps.endSession.mock.calls[0][2]).toMatchObject({ reason: "session_limit", turns: 1 });
  expect(h.deps.endSession.mock.calls[0][3]).toEqual([{ speaker: "user", text: "Hello Atlas" }]);
});
it("falls back to closing eight seconds after farewell even if the browser stays open", async () => {
  const h = await harness();
  await farewell(h);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  await h.emit({ type: "response.done", response: { id: "farewell", status: "completed" } });
  await vi.advanceTimersByTimeAsync(7999);
  expect(h.deps.endSession).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(h.upstream.dispose).toHaveBeenCalledOnce();
  expect(h.deps.endSession.mock.calls[0][2].reason).toBe("user_finished");
});
it("does not leave a cancelled farewell session stuck open", async () => {
  const h = await harness();
  await farewell(h);
  await h.emit({ type: "input_audio_buffer.speech_started" });
  expect(h.upstream.dispose).toHaveBeenCalledOnce();
  expect(h.deps.endSession.mock.calls[0][2].reason).toBe("farewell_interrupted");
});
it("audits a cancelled tool before session end and ignores its eventual result", async () => {
  let resolveSearch;
  const h = await harness({ searchSubmission: vi.fn(() => new Promise(resolve => { resolveSearch = resolve; })) });
  await greet(h);
  await h.emit({ type: "response.done", response: { id: "greeting", status: "completed" } });
  await h.emit({ type: "response.function_call_arguments.done", name: "search_submission", callId: "cancelled", arguments: '{"query":"hours"}' });
  await vi.waitFor(() => expect(resolveSearch).toBeTypeOf("function"));
  h.client.close();
  await vi.waitFor(() => expect(h.deps.endSession).toHaveBeenCalledOnce());
  expect(h.deps.recordEvent.mock.calls.at(-1)[3]).toMatchObject({ name: "search_submission", ok: false });
  expect(h.deps.recordEvent.mock.invocationCallOrder.at(-1)).toBeLessThan(h.deps.endSession.mock.invocationCallOrder[0]);
  resolveSearch([{ content: "Too late" }]);
  await new Promise(resolve => setImmediate(resolve));
  expect(h.upstream.sendEvent).toHaveBeenCalledOnce();
  expect(h.upstream.addConversationItem).not.toHaveBeenCalled();
});
it("uses valid compact IDs for text items and presenter end-intent tool calls", async () => {
  const h = await harness();
  await greet(h);
  await h.emit({ type: "response.done", response: { id: "greeting", status: "completed" } });
  h.client.send(JSON.stringify({ type: "conversation.item.create",
    item: { type: "message", role: "user", content: [{ type: "input_text", text: "What is the total limit?" }] } }));
  await vi.waitFor(() => expect(h.upstream.addConversationItem).toHaveBeenCalledOnce());
  const text = h.upstream.addConversationItem.mock.calls[0][0];
  expect(text.id).toMatch(/^[a-f0-9]{32}$/);
  h.client.send(JSON.stringify({ type: "end_conversation" }));
  await vi.waitFor(() => expect(h.upstream.addConversationItem.mock.calls.some(([item]) => item.type === "function_call")).toBe(true));
  const end = h.upstream.addConversationItem.mock.calls.find(([item]) => item.type === "function_call")[0];
  expect(end.callId).toMatch(/^[a-f0-9]{32}$/);
});
