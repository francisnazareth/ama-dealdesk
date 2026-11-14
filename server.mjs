import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { handleSubmissionApi, startEmailIntakeWorker } from "./server/submission-api.mjs";
import { attachSubmissionWebSocketServer } from "./server/submission-websocket.mjs";
import { getSearchService } from "./server/search-service.mjs";
import { attachAtlasVoiceWebSocketServer } from "./server/voice-websocket.mjs";
import { voiceSettings } from "./server/voice-live.mjs";
import { applyDemoToday, validateDemoToday } from "./server/demo-clock.mjs";

const root = fileURLToPath(new URL("./dist/", import.meta.url));
const port = Number(process.env.PORT) || 8080;
const demoDate = validateDemoToday(process.env.ATLAS_DEMO_TODAY);
const indexHtml = applyDemoToday(readFileSync(join(root, "index.html"), "utf8"), demoDate);
getSearchService();
if (process.env.VOICELIVE_ENDPOINT || process.env.VOICELIVE_API_VERSION) {
  const voice = voiceSettings();
  if (process.env.NODE_ENV !== "production" && !process.env.WEBSITE_INSTANCE_ID) console.info(`Voice Live upstream: ${voice.upstreamUrl}`);
}
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

const server = createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
  if (pathname === "/drive" && process.env.DEMO_MODE !== "true") {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Page not found.");
    return;
  }
  if (pathname.startsWith("/api/")) {
    if (await handleSubmissionApi(request, response, pathname)) return;
    response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ error: "API route not found." }));
    return;
  }
  const requestedPath = normalize(join(root, pathname));
  const assetPath = requestedPath.startsWith(root) && existsSync(requestedPath) && statSync(requestedPath).isFile()
    ? requestedPath
    : join(root, "index.html");

  response.writeHead(200, {
    "Cache-Control": assetPath.endsWith("index.html") ? "no-cache" : "public, max-age=31536000, immutable",
    "Content-Type": contentTypes[extname(assetPath)] ?? "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
  });
  if (assetPath.endsWith("index.html")) response.end(indexHtml);
  else createReadStream(assetPath).pipe(response);
});

attachSubmissionWebSocketServer(server);
const stopVoice = attachAtlasVoiceWebSocketServer(server);
server.once("close", () => { void stopVoice().catch(error => console.error("Voice shutdown failed", { code: error.code ?? error.name })); });
const stopEmailWorker = startEmailIntakeWorker();
server.once("close", stopEmailWorker);

server.listen(port, () => {
  console.log(`Atlas Deal Desk listening on port ${port}`);
});
