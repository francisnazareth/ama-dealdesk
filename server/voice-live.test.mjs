// @vitest-environment node
import { expect, it, vi } from "vitest";
import { allowedVoiceOrigin, connectVoiceLive, voiceSettings } from "./voice-live.mjs";

const config = { VOICELIVE_ENDPOINT: "wss://test.services.ai.azure.com///",
  VOICELIVE_API_VERSION: "2026-01-01-preview", ATLAS_APP_URL: "https://atlas.invalid" };
it("normalizes the required BYOM URL without accepting credentials or arbitrary URL parameters", () => {
  const settings = voiceSettings(config);
  expect(settings.upstreamUrl).toBe("wss://test.services.ai.azure.com/voice-live/realtime?api-version=2026-01-01-preview&profile=byom-azure-openai-realtime&model=gpt-realtime-2.1");
  expect(() => voiceSettings({})).toThrow("VOICELIVE_ENDPOINT");
  expect(() => voiceSettings({ ...config, VOICELIVE_ENDPOINT: "https://test.invalid?api-key=secret" })).toThrow("without credentials");
  expect(allowedVoiceOrigin("https://atlas.invalid", settings)).toBe(true);
  expect(allowedVoiceOrigin("http://localhost:5175", settings)).toBe(true);
  for (const origin of ["https://evil.invalid", "null", undefined, "https://atlas.invalid/path"]) {
    expect(allowedVoiceOrigin(origin, settings)).toBe(false);
  }
});
it("uses the official SDK and retries exactly once with the alternative audience after token rejection", async () => {
  const credential = { getToken: vi.fn(async () => ({ token: "test-only", expiresOnTimestamp: Date.now() + 3_600_000 })) };
  const clients = [];
  const createClient = vi.fn((_endpoint, suppliedCredential) => ({
    createSession() {
      const session = { subscribe: vi.fn(), dispose: vi.fn(async () => {}),
        async connect() {
          await suppliedCredential.getToken(["ignored"]);
          if (clients.length === 1) throw new Error("Unexpected server response: 401");
        } };
      clients.push(session);
      return session;
    },
  }));
  await connectVoiceLive(voiceSettings(config), { credential, createClient, log: vi.fn() });
  expect(credential.getToken.mock.calls.map(([scope]) => scope)).toEqual([
    "https://ai.azure.com/.default", "https://cognitiveservices.azure.com/.default",
  ]);
  expect(clients[0].dispose).toHaveBeenCalledOnce();
  expect(createClient.mock.calls[0][0]).toContain("profile=byom-azure-openai-realtime");
  expect(new URL(createClient.mock.calls[0][0]).search).toBe(new URL(voiceSettings(config).upstreamUrl).search);
});
it("does not fall back for a network failure or missing local credentials", async () => {
  const createClient = vi.fn(() => ({
    createSession: () => ({ subscribe() {}, dispose: async () => {}, connect: async () => { throw new Error("ECONNREFUSED"); } }),
  }));
  await expect(connectVoiceLive(voiceSettings(config), { createClient, log: vi.fn() })).rejects.toThrow("ECONNREFUSED");
  expect(createClient).toHaveBeenCalledOnce();
});
it("does not spend the WebSocket connect timeout on local credential acquisition", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(milliseconds => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), milliseconds);
    return controller.signal;
  });
  try {
    const credential = { getToken: async () => {
      await new Promise(resolve => setTimeout(resolve, 4000));
      return { token: "test-only", expiresOnTimestamp: Date.now() + 3_600_000 };
    } };
    const createClient = (_endpoint, suppliedCredential) => ({
      createSession: () => ({ subscribe() {}, dispose: async () => {},
        connect: async options => {
          await suppliedCredential.getToken(["ignored"]);
          await new Promise(resolve => setTimeout(resolve, 4000));
          expect(options.timeoutInMs).toBe(5000);
          if (options.abortSignal?.aborted) throw new Error("Premature connection cancellation");
        },
      }),
    });
    const connected = connectVoiceLive(voiceSettings(config), { credential, createClient, log: vi.fn() });
    await vi.advanceTimersByTimeAsync(8000);
    await connected;
  } finally { timeout.mockRestore(); vi.useRealTimers(); }
});
