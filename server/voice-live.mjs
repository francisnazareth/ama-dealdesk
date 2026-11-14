import { DefaultAzureCredential } from "@azure/identity";
import { VoiceLiveClient } from "@azure/ai-voicelive";

export function voiceSettings(environment = process.env) {
  const required = name => {
    const value = environment[name]?.trim();
    if (!value) throw new Error(`Missing required application setting ${name}.`);
    return value;
  };
  const endpoint = new URL(required("VOICELIVE_ENDPOINT"));
  if (!["https:", "wss:"].includes(endpoint.protocol) || endpoint.username || endpoint.password
    || endpoint.search || endpoint.hash || !/^\/*$/.test(endpoint.pathname)) {
    throw new Error("VOICELIVE_ENDPOINT must be an HTTPS/WSS resource root without credentials or query parameters.");
  }
  endpoint.protocol = "https:";
  const apiVersion = required("VOICELIVE_API_VERSION");
  if (!/^\d{4}-\d{2}-\d{2}(?:-preview)?$/.test(apiVersion)) throw new Error("VOICELIVE_API_VERSION must be a dated API version.");
  const model = environment.VOICELIVE_MODEL?.trim() || "gpt-realtime-2.1";
  const profile = environment.VOICELIVE_PROFILE?.trim() || "byom-azure-openai-realtime";
  const upstream = new URL("/voice-live/realtime", endpoint);
  upstream.protocol = "wss:";
  upstream.search = new URLSearchParams({ "api-version": apiVersion, profile, model }).toString();
  const appUrl = environment.ATLAS_APP_URL || (environment.WEBSITE_HOSTNAME ? `https://${environment.WEBSITE_HOSTNAME}` : null);
  return { endpoint: endpoint.origin, apiVersion, model, profile,
    voice: environment.VOICELIVE_VOICE?.trim() || "en-GB-SoniaNeural",
    appOrigin: appUrl ? new URL(appUrl).origin : null, upstreamUrl: upstream.href };
}

export function allowedVoiceOrigin(origin, settings) {
  if (typeof origin !== "string") return false;
  try {
    const url = new URL(origin);
    return origin === url.origin && ["http:", "https:"].includes(url.protocol)
      && (url.origin === settings.appOrigin || ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  } catch { return false; }
}

function rejectedToken(error) {
  for (let cause = error; cause; cause = cause.cause) {
    if (["UNAUTHORIZED", "FORBIDDEN", "INVALID_CREDENTIALS"].includes(cause.code)
      || [401, 403].includes(cause.statusCode)
      || /Unexpected server response:\s*(401|403)\b/i.test(cause.message ?? "")) return true;
  }
  return false;
}

export async function connectVoiceLive(settings, { sessionId, signal, onEvent, onError, onClose,
  credential = new DefaultAzureCredential(), createClient = (...args) => new VoiceLiveClient(...args),
  log = console.info } = {}) {
  const scopes = ["https://ai.azure.com/.default", "https://cognitiveservices.azure.com/.default"];
  for (const [index, scope] of scopes.entries()) {
    let acquired = false, connected = false;
    const scopedCredential = { async getToken(_scopes, options) {
      const tokenSignal = AbortSignal.any([
        ...(signal ? [signal] : []), ...(options?.abortSignal ? [options.abortSignal] : []), AbortSignal.timeout(5000),
      ]);
      const token = await credential.getToken(scope, { ...options, abortSignal: tokenSignal });
      acquired = Boolean(token?.token);
      return token;
    } };
    const endpoint = new URL(settings.endpoint);
    endpoint.search = new URL(settings.upstreamUrl).search;
    const session = createClient(endpoint.href, scopedCredential, { apiVersion: settings.apiVersion })
      .createSession(settings.model, { connectionTimeoutInMs: 5000 });
    session.subscribe({
      onServerEvent: async event => { if (connected) await onEvent(event); },
      onError: async args => { if (connected) await onError(args.error); },
      onDisconnected: async () => { if (connected) await onClose(); },
    });
    try {
      await session.connect({ abortSignal: signal, timeoutInMs: 5000 });
      connected = true;
      log("Voice Live authenticated", { sessionId, scope });
      return session;
    } catch (error) {
      await session.dispose();
      if (index !== 0 || !acquired || !rejectedToken(error) || signal?.aborted) throw error;
      log("Voice Live token scope rejected; trying fallback", { sessionId, scope });
    }
  }
}
