import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import WebSocket from "ws";
import underwriters from "../src/underwriters.json" with { type: "json" };
import { VOICE_GREETING, VOICE_FAREWELL } from "../server/voice-relay.mjs";

export function containsTotalLimit(text) {
  return /(?<![\d,.])\b195\s*(?:million\b|m\b|[,.]000[,.]000\b)/i.test(text)
    || /\bone hundred(?: and)? ninety[- ]five million\b/i.test(text);
}

export async function voiceSmoke(baseUrl, submissionId, session, { timeoutMs = 30_000 } = {}) {
  const root = new URL(baseUrl);
  const url = new URL("/api/voice/ws", root);
  url.protocol = root.protocol === "https:" ? "wss:" : "ws:";
  if (submissionId) url.searchParams.set("submissionId", submissionId);
  return new Promise((resolve, reject) => {
    let phase = "greeting", greeting = false, farewell = false, audioBytes = 0, settled = false;
    const client = new WebSocket(url, { origin: root.origin });
    const timer = setTimeout(() => finish(new Error(`Voice smoke timed out during ${phase}.`)), timeoutMs);
    const finish = error => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      if (client.readyState === WebSocket.CONNECTING) client.terminate(); else client.close();
      if (error) reject(error); else resolve({ greeting, audioBytes, totalLimit: 195_000_000 });
    };
    client.on("error", error => finish(error));
    client.on("close", () => { if (!settled) finish(new Error("Voice relay closed before the smoke checks completed.")); });
    client.on("open", () => client.send(JSON.stringify({ type: "authenticate", session })));
    client.on("message", (bytes, binary) => {
      if (binary) { audioBytes += bytes.length; return; }
      let event;
      try { event = JSON.parse(bytes.toString()); } catch { finish(new Error("Voice relay returned invalid JSON.")); return; }
      if (event.type === "error") { finish(new Error(`Voice smoke failed during ${phase}: ${event.message}`)); return; }
      if (event.type === "state" && event.state === "greeting") client.send(Buffer.alloc(48_000));
      if (event.type === "assistant_transcript" && event.final) {
        if (phase === "greeting") {
          greeting = event.text?.trim() === VOICE_GREETING;
          if (!greeting) finish(new Error("Greeting transcript did not match the required greeting."));
        } else if (phase === "farewell") {
          farewell = event.text?.trim() === VOICE_FAREWELL;
          if (!farewell) finish(new Error("Farewell transcript did not match the required farewell."));
        } else if (containsTotalLimit(event.text ?? "")) {
          phase = "farewell";
          client.send(JSON.stringify({ type: "end_conversation" }));
        } else finish(new Error("Total-limit transcript did not contain 195 million."));
      }
      if (event.type === "closing" && farewell) finish();
      if (phase === "greeting" && greeting && audioBytes > 0 && event.type === "state" && event.state === "listening") {
        phase = "total limit";
        client.send(JSON.stringify({ type: "conversation.item.create",
          item: { type: "message", role: "user", content: [{ type: "input_text", text: "What is the total limit?" }] } }));
        client.send(JSON.stringify({ type: "response.create" }));
      }
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { "base-url": { type: "string" }, "submission-id": { type: "string" } } });
  const charlotte = underwriters.find(user => user.name === "Charlotte Waltson");
  voiceSmoke(values["base-url"] ?? "http://localhost:8080", values["submission-id"],
    process.env.ATLAS_DEMO_SESSION ?? JSON.stringify({ userId: charlotte.id, email: charlotte.email }))
    .then(result => console.log(JSON.stringify(result))).catch(error => { console.error(error.message); process.exitCode = 1; });
}
