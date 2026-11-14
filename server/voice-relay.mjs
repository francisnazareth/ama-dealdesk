import { randomUUID } from "node:crypto";
import { WebSocketServer } from "ws";
import { allowedVoiceOrigin, connectVoiceLive, voiceSettings } from "./voice-live.mjs";
import { buildVoiceInstructions, createVoiceTools } from "./voice-tools.mjs";
import { getNow } from "./clock.mjs";

export const VOICE_GREETING = "Hello, I'm Atlas, your AI assistant. How can I help you?";
export const VOICE_FAREWELL = "Thank you. I'll have the submission ready in Atlas Workbench.";

export function voiceSessionConfiguration(settings, context, tools, now = getNow()) {
  return {
    modalities: ["text", "audio"], inputAudioFormat: "pcm16", inputAudioSamplingRate: 24000,
    outputAudioFormat: "pcm16", voice: { name: settings.voice, type: "azure-standard" },
    turnDetection: { type: "azure_semantic_vad", removeFillerWords: true, silenceDurationInMs: 500,
      createResponse: true, interruptResponse: true },
    inputAudioNoiseReduction: { type: "azure_deep_noise_suppression" },
    inputAudioEchoCancellation: { type: "server_echo_cancellation" },
    inputAudioTranscription: { model: "azure-speech", language: "en-GB" },
    instructions: buildVoiceInstructions(context, now), tools, toolChoice: "auto", maxResponseOutputTokens: 200,
  };
}

export function attachVoiceWebSocketServer(server, deps) {
  const webSockets = new WebSocketServer({ noServer: true, maxPayload: 65_536 });
  const sessions = new Map();
  const log = deps.log ?? ((message, fields) => console.error(message, fields));
  const settings = deps.settings ?? (() => voiceSettings());
  const connect = deps.connect ?? connectVoiceLive;
  const clock = deps.getNow ?? getNow;
  const reject = (socket, status, message) => {
    socket.end(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  };
  const upgrade = (request, socket, head) => {
    let url;
    try { url = new URL(request.url, "http://localhost"); } catch { return reject(socket, 400, "Bad Request"); }
    if (url.pathname !== "/api/voice/ws") return;
    if ((deps.demoEnabled ?? (() => process.env.DEMO_MODE === "true"))() !== true) return reject(socket, 404, "Not Found");
    let config;
    try { config = settings(); }
    catch (error) { log("Voice configuration unavailable", { code: error.name }); return reject(socket, 503, "Service Unavailable"); }
    if (!allowedVoiceOrigin(request.headers.origin, config)) return reject(socket, 403, "Forbidden");
    const submissionId = url.searchParams.get("submissionId") ?? undefined;
    const timeZone = url.searchParams.get("timeZone") ?? "UTC";
    try { new Intl.DateTimeFormat("en-GB", { timeZone }).format(clock()); }
    catch { return reject(socket, 400, "Bad Request"); }
    if (submissionId && !/^[a-zA-Z0-9._-]+$/.test(submissionId)) return reject(socket, 400, "Bad Request");
    if (sessions.size >= 8) return reject(socket, 503, "Service Unavailable");
    webSockets.handleUpgrade(request, socket, head, client => {
      const id = randomUUID(), began = Date.now(), lifetime = new AbortController();
      let actor, context, upstream, unsubscribe, activeResponse, queuedResponse, sendingResponse = false;
      let greeting = false, ending = false, farewellId, cancelledPendingResponse = false, endedReason = "disconnected", turns = 0;
      let closed = false, finishing, startAudit, pong = true, userSpeaking = false, generation = 0, pendingTools = 0, refreshQueue = Promise.resolve();
      const seenCalls = new Set(), discardedResponses = new Set(), transcripts = new Map(), controllers = new Set(), timers = new Set(), runningTools = new Set();
      const safe = operation => Promise.resolve().then(operation).catch(error => fail(error));
      const send = value => {
        if (client.readyState !== 1) return;
        if (client.bufferedAmount > 1_000_000) throw new Error("Voice client playback is too slow.");
        client.send(typeof value === "object" && !Buffer.isBuffer(value) ? JSON.stringify(value) : value);
      };
      const state = value => send({ type: "state", state: value, sessionId: id, submissionId: context?.submissionId });
      const finish = (reason, code = 1000) => {
        if (finishing) return finishing;
        finishing = (async () => {
        closed = true; endedReason = reason; lifetime.abort();
        for (const timer of timers) { clearTimeout(timer); clearInterval(timer); }
        unsubscribe?.();
        for (const controller of controllers) controller.abort();
        if (client.readyState === 1 && client.bufferedAmount <= 1_000_000) client.send(JSON.stringify({ type: "state", state: "closed" }));
        if (client.readyState === 1) client.close(code, code === 1000 ? "Voice session ended" : "Voice session failed");
        const forceClose = setTimeout(() => { if (client.readyState !== 3) client.terminate(); }, 1000);
        forceClose.unref();
        try {
          await upstream?.dispose();
          await Promise.allSettled([...runningTools]);
          if (startAudit) {
            await startAudit;
            await deps.endSession(context.submissionId, actor, {
            sessionId: id, durationSec: (Date.now() - began) / 1000, turns, reason: endedReason,
            }, [...transcripts.values()]);
          }
        } catch (error) { log("Voice session cleanup/audit failed", { sessionId: id, code: error.code ?? error.name }); }
        finally { sessions.delete(id); }
        })();
        return finishing;
      };
      const fail = async error => {
        if (closed) return;
        log("Voice session failed", { sessionId: id, submissionId: context?.submissionId,
          code: error.code ?? error.name, param: error.param ?? error.details?.param });
        if (client.readyState === 1 && client.bufferedAmount <= 1_000_000) send({ type: "error", message: "Atlas voice is unavailable right now." });
        await finish("error", 1011);
      };
      sessions.set(id, finish);
      const later = (callback, milliseconds) => {
        const timer = setTimeout(() => { timers.delete(timer); safe(callback); }, milliseconds);
        timers.add(timer);
        return timer;
      };
      const authTimer = later(() => finish("authentication_timeout", 4401), 5000);
      later(() => finish("session_limit"), 600_000);
      const heartbeat = setInterval(() => safe(async () => {
        if (!pong) return finish("heartbeat_timeout", 1001);
        pong = false; client.ping();
        // The official SDK exposes no control-frame ping; an empty update is an acknowledged upstream heartbeat.
        if (upstream) await upstream.updateSession({});
      }), 20_000);
      timers.add(heartbeat);
      client.on("pong", () => { pong = true; });
      client.on("close", () => safe(() => finish(ending ? endedReason : "client_closed")));
      client.on("error", error => safe(() => fail(error)));

      const tools = createVoiceTools(() => context, deps.searchSubmission, { getNow: clock });
      const response = async (instructions, kind = "answer") => {
        if (closed) return;
        if (activeResponse || sendingResponse || pendingTools) {
          if (queuedResponse?.kind !== "farewell") queuedResponse = { instructions, kind };
          return;
        }
        sendingResponse = true;
        queuedResponse = null;
        if (kind === "farewell") farewellId = "pending";
        await upstream.sendEvent({ type: "response.create", response: {
          ...(instructions ? { instructions, toolChoice: "none" } : {}),
        } });
      };
      const refreshNow = async () => {
        const previous = context;
        context = { ...await deps.loadContext(context.submissionId, actor), timeZone };
        if (closed || !upstream) return;
        const changed = previous.brief?.status !== context.brief?.status || previous.brief?.batchId !== context.brief?.batchId;
        if (changed) {
          await upstream.updateSession({ instructions: buildVoiceInstructions(context, clock()) });
          if (context.brief.status === "briefReady") await upstream.addConversationItem({
            type: "message", role: "system", content: [{ type: "input_text",
              text: "The submission files are now processed; full figures are available." }],
          });
        }
        send({ type: "readiness", briefStatus: context.brief.status, searchStatus: context.searchStatus });
      };
      const refresh = () => {
        const work = refreshQueue.then(refreshNow);
        refreshQueue = work.catch(error => {
          log("Voice context refresh failed", { sessionId: id, code: error.code ?? error.name });
        });
        return work;
      };
      const invoke = async (name, args, callId, responseId) => {
        if (seenCalls.has(callId) || closed) return;
        seenCalls.add(callId);
        const epoch = generation, beganTool = Date.now(), controller = new AbortController();
        controllers.add(controller); pendingTools++;
        state("thinking"); send({ type: "tool_called", name });
        let result, ok = false;
        try {
          const timeout = new Promise(resolve => {
            const timer = later(() => { resolve({ status: "timeout" }); controller.abort(); }, 4000);
            controller.signal.addEventListener("abort", () => {
              clearTimeout(timer); timers.delete(timer); resolve({ status: "cancelled" });
            }, { once: true });
          });
          result = await Promise.race([(async () => {
            await refresh();
            if (controller.signal.aborted) return { status: "cancelled" };
            return tools.execute(name, args, { signal: controller.signal });
          })(), timeout]);
          ok = !["timeout", "cancelled", "error"].includes(result?.status);
        } catch (error) {
          log("Voice tool failed", { sessionId: id, name, code: error.code ?? error.name });
          result = { status: "error", message: "The requested facts could not be retrieved." };
        } finally { controllers.delete(controller); pendingTools--; controller.abort(); }
        await deps.recordEvent(context.submissionId, actor, "voice.tool.called",
          { sessionId: id, name, args, durationMs: Date.now() - beganTool, ok });
        if (closed) return;
        await upstream.addConversationItem({ type: "function_call_output", callId, output: JSON.stringify(result) });
        if (epoch !== generation) return;
        if (name === "end_conversation" && result?.ok) {
          ending = true; endedReason = args.reason || "user_finished";
          await response(`Say exactly: "${VOICE_FAREWELL}" and nothing else.`, "farewell");
        } else if (!ending && (!responseId || responseId === activeResponse || !activeResponse)) await response();
      };
      const runTool = (...args) => {
        const task = invoke(...args);
        runningTools.add(task);
        void task.catch(error => {
          log("Voice tool/audit failed", { sessionId: id, code: error.code ?? error.name });
          return fail(error);
        }).finally(() => runningTools.delete(task));
        return task;
      };
      const handleEvent = async event => {
        if (closed) return;
        switch (event.type) {
          case "session.updated":
            if (!greeting) {
              greeting = true; state("greeting");
              await response(`Say exactly: "${VOICE_GREETING}" and nothing else.`, "greeting");
            }
            break;
          case "response.created":
            sendingResponse = false; activeResponse = event.response.id;
            if (farewellId === "pending") farewellId = activeResponse;
            if (cancelledPendingResponse) {
              cancelledPendingResponse = false; discardedResponses.add(activeResponse);
              await upstream.sendEvent({ type: "response.cancel", responseId: activeResponse });
              state(userSpeaking ? "user_speaking" : "thinking");
              break;
            }
            state("thinking");
            break;
          case "input_audio_buffer.speech_started":
            generation++; userSpeaking = true; send({ type: "stop_playback" }); state("user_speaking");
            if (activeResponse) discardedResponses.add(activeResponse);
            for (const controller of controllers) controller.abort();
            queuedResponse = null;
            if (!activeResponse && sendingResponse) cancelledPendingResponse = true;
            if (activeResponse || sendingResponse) await upstream.sendEvent({
              type: "response.cancel", ...(activeResponse ? { responseId: activeResponse } : {}),
            });
            if (ending) await finish("farewell_interrupted");
            break;
          case "input_audio_buffer.speech_stopped": userSpeaking = false; state("thinking"); break;
          case "conversation.item.input_audio_transcription.completed":
            if (!transcripts.has(`user:${event.itemId}`)) turns++;
            transcripts.set(`user:${event.itemId}`, { speaker: "user", text: event.transcript });
            send({ type: "user_transcript", text: event.transcript, final: true });
            break;
          case "response.audio.delta":
            if (event.responseId === activeResponse && !discardedResponses.has(event.responseId)) {
              state("speaking"); send(Buffer.from(event.delta, "base64"));
            }
            break;
          case "response.text.delta":
          case "response.audio_transcript.delta":
            if (!discardedResponses.has(event.responseId)) send({ type: "assistant_transcript", delta: event.delta, final: false });
            break;
          case "response.text.done":
          case "response.audio_transcript.done":
            transcripts.set(`assistant:${event.itemId}`, { speaker: "assistant", text: event.transcript ?? event.text });
            if (!discardedResponses.has(event.responseId)) send({ type: "assistant_transcript", text: event.transcript ?? event.text, final: true });
            break;
          case "response.function_call_arguments.done": {
            let args;
            try { args = JSON.parse(event.arguments); } catch { args = null; }
            runTool(event.name, args, event.callId, event.responseId);
            break;
          }
          case "response.done": {
            if (event.response.id !== activeResponse) break;
            activeResponse = null; sendingResponse = false;
            if (event.response.status === "failed") throw new Error("Voice Live response failed.");
            if (event.response.id === farewellId) {
              state("closing"); send({ type: "closing" }); later(() => finish(endedReason), 8000);
            } else {
              if (queuedResponse && !pendingTools) await response(queuedResponse.instructions, queuedResponse.kind);
              else if (!pendingTools) state(userSpeaking ? "user_speaking" : "listening");
            }
            break;
          }
          case "error":
            if (event.error.code === "response_cancel_not_active") {
              log("Voice cancellation already applied", { sessionId: id, code: event.error.code }); break;
            }
            throw Object.assign(new Error("Voice Live returned an error."), { code: event.error.code, param: event.error.param });
        }
      };
      client.on("message", (data, binary) => safe(async () => {
        if (closed) return;
        if (!actor) {
          if (binary) return finish("invalid_authentication", 4401);
          const message = JSON.parse(data.toString());
          actor = message.type === "authenticate" && typeof message.session === "string"
            ? deps.validateSession(message.session) : null;
          if (!actor) return finish("invalid_authentication", 4401);
          clearTimeout(authTimer);
          state("connecting");
          context = { ...await deps.loadContext(submissionId, actor), timeZone };
          if (closed) return;
          unsubscribe = deps.subscribe(context.submissionId, event => {
            if (!["submission.ready", "submission.searchReady", "submission.searchFailed"].includes(event.type)) return;
            void refresh().catch(fail);
          });
          await refresh();
          if (closed) return;
          startAudit = deps.recordEvent(context.submissionId, actor, "voice.session.started",
            { sessionId: id, submissionId: context.submissionId, model: config.model, profile: config.profile });
          await startAudit;
          if (closed) return;
          const connected = await connect(config, { sessionId: id, signal: lifetime.signal,
            onEvent: event => safe(() => handleEvent(event)), onError: fail, onClose: () => { void finish("upstream_closed"); } });
          if (closed) { await connected.dispose(); return; }
          upstream = connected;
          await upstream.updateSession(voiceSessionConfiguration(config, context, tools.schemas, clock()));
          send({ type: "readiness", briefStatus: context.brief.status, searchStatus: context.searchStatus });
          return;
        }
        if (!upstream || !greeting) throw new Error("Voice session is not ready for input.");
        if (binary) {
          if (!data.length || data.length > 48_000 || data.length % 2) throw new Error("Expected up to one second of PCM16 mono audio.");
          await upstream.sendAudio(new Uint8Array(data));
          return;
        }
        const message = JSON.parse(data.toString());
        if (message.type === "conversation.item.create") {
          const item = message.item;
          if (ending || item?.type !== "message" || item.role !== "user" || item.content?.length !== 1
            || item.content[0]?.type !== "input_text" || typeof item.content[0].text !== "string"
            || !item.content[0].text.trim() || item.content[0].text.length > 2000) throw new Error("Invalid voice text item.");
          const itemId = randomUUID().replaceAll("-", "");
          turns++;
          transcripts.set(`user:${itemId}`, { speaker: "user", text: item.content[0].text });
          await upstream.addConversationItem({ id: itemId, type: "message", role: "user",
            content: [{ type: "input_text", text: item.content[0].text }] });
        } else if (message.type === "response.create" && Object.keys(message).length === 1 && !ending) await response();
        else if (message.type === "end_conversation" && !ending) {
          const callId = randomUUID().replaceAll("-", ""), args = { reason: "client_close" };
          await upstream.addConversationItem({ type: "function_call", name: "end_conversation", callId, arguments: JSON.stringify(args) });
          await runTool("end_conversation", args, callId);
        } else throw new Error("Unsupported voice client message.");
      }));
    });
  };
  server.on("upgrade", upgrade);
  return async () => {
    server.off("upgrade", upgrade);
    await Promise.all([...sessions.values()].map(finish => finish("server_shutdown")));
    webSockets.close();
  };
}
