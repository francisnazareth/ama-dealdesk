// @vitest-environment node
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { expect, it } from "vitest";
import { VOICE_GREETING, VOICE_FAREWELL } from "../server/voice-relay.mjs";
import { containsTotalLimit, voiceSmoke } from "./voice-smoke.mjs";

it("accepts digit and spoken million totals, not a wrong number or unit", () => {
  expect(containsTotalLimit("The limit is 195 million euros.")).toBe(true);
  expect(containsTotalLimit("One hundred and ninety-five million euros.")).toBe(true);
  expect(containsTotalLimit("EUR 195,000,000")).toBe(true);
  expect(containsTotalLimit("175 million euros")).toBe(false);
  expect(containsTotalLimit("195 thousand euros")).toBe(false);
  expect(containsTotalLimit("1,195 million euros")).toBe(false);
});
it("smokes greeting, silent PCM, audio and the total-limit text round trip", async () => {
  const server = createServer();
  const sockets = new WebSocketServer({ server });
  const controls = [];
  let silentBytes = 0;
  sockets.on("connection", client => client.on("message", (data, binary) => {
    if (binary) { silentBytes += data.length; return; }
    const message = JSON.parse(data.toString());
    controls.push(message);
    if (message.type === "authenticate") {
      client.send(JSON.stringify({ type: "state", state: "greeting" }));
      client.send(Buffer.from([0, 0]));
      client.send(JSON.stringify({ type: "assistant_transcript", final: true, text: VOICE_GREETING }));
      client.send(JSON.stringify({ type: "state", state: "listening" }));
    } else if (message.type === "response.create") {
      client.send(JSON.stringify({ type: "assistant_transcript", final: true, text: "One hundred and ninety-five million euros." }));
    } else if (message.type === "end_conversation") {
      client.send(JSON.stringify({ type: "assistant_transcript", final: true, text: VOICE_FAREWELL }));
      client.send(JSON.stringify({ type: "closing" }));
    }
  }));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const result = await voiceSmoke(`http://127.0.0.1:${server.address().port}`, "SUB-SMOKE", "{}");
    expect(result).toEqual({ greeting: true, audioBytes: 2, totalLimit: 195_000_000 });
    expect(silentBytes).toBe(48_000);
    expect(controls.find(event => event.type === "conversation.item.create").item.content[0].text).toBe("What is the total limit?");
  } finally {
    for (const client of sockets.clients) client.terminate();
    await new Promise(resolve => sockets.close(resolve));
    await new Promise(resolve => server.close(resolve));
  }
});
