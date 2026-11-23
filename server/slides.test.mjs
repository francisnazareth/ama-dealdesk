// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { handleSlidesRequest } from "./slides.mjs";

let root;
let server;
let baseUrl;
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "atlas-slide-server-"));
  mkdirSync(join(root, "slides", "assets"), { recursive: true });
  writeFileSync(join(root, "slides", "index.html"), "<h1>Atlas slides</h1>");
  writeFileSync(join(root, "slides", "assets", "video.mp4"), Buffer.from("0123456789"));
  writeFileSync(join(root, "slides", "assets", "profile.jpg"), Buffer.from([1, 2, 3]));
  writeFileSync(join(root, "index.html"), "Protected workbench");
  server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    if (!handleSlidesRequest(request, response, path, root)) {
      response.writeHead(401);
      response.end("Sign in");
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  if (root) rmSync(root, { recursive: true, force: true });
});

it("serves the public deck, canonicalizes its URL and never handles workbench/API paths", async () => {
  const redirect = await fetch(`${baseUrl}/slides?placeholders=1`, { redirect: "manual" });
  expect(redirect.status).toBe(308);
  expect(redirect.headers.get("Location")).toBe("/slides/?placeholders=1");
  const deck = await fetch(`${baseUrl}/slides/`);
  expect(await deck.text()).toBe("<h1>Atlas slides</h1>");
  expect(deck.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
  expect(deck.headers.get("Cache-Control")).toBe("no-cache");
  for (const path of ["/", "/api/health", "/slides-extra"]) {
    expect((await fetch(baseUrl + path)).status).toBe(401);
  }
  const presentation = await fetch(`${baseUrl}/presentation`, { redirect: "manual" });
  expect(presentation.status).toBe(308);
  expect(presentation.headers.get("Location")).toBe("/presentation/");
  expect(await (await fetch(`${baseUrl}/presentation/`)).text()).toBe("<h1>Atlas slides</h1>");
});

it.each([
  ["bytes=2-5", "2345", "bytes 2-5/10"],
  ["bytes=7-", "789", "bytes 7-9/10"],
  ["bytes=-3", "789", "bytes 7-9/10"],
  ["bytes=8-99", "89", "bytes 8-9/10"],
])("serves exact video bytes for bounded, open-ended and suffix ranges: %s", async (range, body, contentRange) => {
  const response = await fetch(`${baseUrl}/slides/assets/video.mp4`, { headers: { Range: range } });
  expect(response.status).toBe(206);
  expect(response.headers.get("Content-Type")).toBe("video/mp4");
  expect(response.headers.get("Content-Range")).toBe(contentRange);
  expect(response.headers.get("Content-Length")).toBe(String(body.length));
  expect(await response.text()).toBe(body);
});

it("supports full video playback and HEAD requests with accurate media metadata", async () => {
  const video = await fetch(`${baseUrl}/slides/assets/video.mp4`);
  expect(video.status).toBe(200);
  expect(await video.text()).toBe("0123456789");
  const head = await fetch(`${baseUrl}/slides/assets/profile.jpg`, { method: "HEAD" });
  expect(head.headers.get("Content-Type")).toBe("image/jpeg");
  expect(head.headers.get("Content-Length")).toBe("3");
  expect(head.headers.get("Accept-Ranges")).toBe("bytes");
  expect(await head.text()).toBe("");
});

it.each(["bytes=10-", "bytes=5-2", "bytes=-0", "bytes=0-1,4-5", "invalid"])("rejects unusable ranges: %s", async range => {
  const response = await fetch(`${baseUrl}/slides/assets/video.mp4`, { headers: { Range: range } });
  expect(response.status).toBe(416);
  expect(response.headers.get("Content-Range")).toBe("bytes */10");
});

it("returns explicit errors for missing assets, traversal and unsupported methods instead of leaking the SPA", async () => {
  for (const path of ["/slides/assets/missing.mp4", "/slides/assets/", "/slides/..%2findex.html", "/slides/..%5cindex.html"]) {
    const response = await fetch(baseUrl + path);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Protected workbench");
  }
  const response = await fetch(`${baseUrl}/slides/`, { method: "POST" });
  expect(response.status).toBe(405);
  expect(response.headers.get("Allow")).toBe("GET, HEAD");
});
