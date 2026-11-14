import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { handleSubmissionApi, startEmailIntakeWorker } from "./server/submission-api.mjs";
import { attachSubmissionWebSocketServer } from "./server/submission-websocket.mjs";
import { getSearchService } from "./server/search-service.mjs";

const root = fileURLToPath(new URL("./dist/", import.meta.url));
const port = Number(process.env.PORT) || 8080;
getSearchService();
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
  createReadStream(assetPath).pipe(response);
});

attachSubmissionWebSocketServer(server);
const stopEmailWorker = startEmailIntakeWorker();
server.once("close", stopEmailWorker);

server.listen(port, () => {
  console.log(`Atlas Deal Desk listening on port ${port}`);
});
