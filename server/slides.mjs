import { createReadStream, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
};

export function handleSlidesRequest(request, response, pathname, distRoot) {
  const route = ["/slides", "/presentation"].find(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`));
  if (!route) return false;
  const fail = (status, message, headers = {}) => {
    response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache", ...headers });
    response.end(request.method === "HEAD" ? undefined : message);
    return true;
  };
  if (!["GET", "HEAD"].includes(request.method)) return fail(405, "Method not allowed.", { Allow: "GET, HEAD" });
  if (pathname === route) {
    const url = new URL(request.url, "http://localhost");
    response.writeHead(308, { Location: `${route}/${url.search}`, "Cache-Control": "no-cache" });
    response.end();
    return true;
  }
  const root = resolve(distRoot, "slides");
  const asset = resolve(root, pathname.slice(`${route}/`.length) || "index.html");
  if (!asset.startsWith(root + sep)) return fail(404, "Slide asset not found.");
  let size;
  try {
    const stat = statSync(asset);
    if (!stat.isFile()) return fail(404, "Slide asset not found.");
    size = stat.size;
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(error.code)) return fail(404, "Slide asset not found.");
    throw error;
  }
  const headers = {
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
    "Content-Type": contentTypes[extname(asset).toLowerCase()] ?? "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
  };
  let start = 0;
  let end = size - 1;
  const range = request.method === "GET" ? request.headers.range : undefined;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return fail(416, "Invalid byte range.", { "Content-Range": `bytes */${size}` });
    if (match[1]) {
      start = Number(match[1]);
      end = match[2] ? Math.min(Number(match[2]), end) : end;
    } else {
      const suffix = Number(match[2]);
      if (!Number.isSafeInteger(suffix) || suffix <= 0) return fail(416, "Invalid byte range.", { "Content-Range": `bytes */${size}` });
      start = Math.max(0, size - suffix);
    }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
      return fail(416, "Invalid byte range.", { "Content-Range": `bytes */${size}` });
    }
    headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  }
  response.writeHead(range ? 206 : 200, { ...headers, "Content-Length": size === 0 ? 0 : end - start + 1 });
  if (request.method === "HEAD" || size === 0) response.end();
  else {
    const stream = createReadStream(asset, { start, end });
    stream.on("error", error => {
      console.error("Slide asset streaming failed", { path: join("slides", pathname.slice(`${route}/`.length)), code: error.code ?? error.name });
      response.destroy(error);
    });
    response.once("close", () => stream.destroy());
    stream.pipe(response);
  }
  return true;
}
