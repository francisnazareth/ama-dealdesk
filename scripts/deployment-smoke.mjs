import { pathToFileURL } from "node:url";

const transient = new Set([408, 429, 502, 503, 504]);
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

export async function smokeDeployment(baseUrl, registryVersion, {
  timeoutMs = 300_000, intervalMs = 5000, fetcher = fetch,
  wait = sleep, now = Date.now, log = console.log, accessToken,
} = {}) {
  const root = new URL(baseUrl);
  if (!["http:", "https:"].includes(root.protocol) || root.username || root.password || !registryVersion) {
    throw new Error("A valid deployment base URL and expected registry version are required.");
  }
  if (accessToken && root.protocol !== "https:") throw new Error("Authenticated deployment checks require HTTPS.");
  const deadline = now() + timeoutMs;
  async function check(path, matches) {
    let lastFailure = "not attempted";
    while (now() < deadline) {
      let response;
      try {
        response = await fetcher(new URL(path, root), {
          signal: AbortSignal.timeout(Math.max(1, Math.min(10_000, deadline - now()))),
          redirect: "manual",
          headers: { "Cache-Control": "no-cache", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
        });
      } catch (error) {
        if (!(error instanceof TypeError) && !["AbortError", "TimeoutError"].includes(error.name)) throw error;
        lastFailure = error.message;
      }
      if (response) {
        if (!response.ok) await response.body?.cancel();
        if (!response.ok && !transient.has(response.status)) {
          throw new Error(`Deployment check ${path} failed with HTTP ${response.status}.`);
        }
        if (response.ok) {
          const value = matches ? await response.json() : null;
          if (matches && !matches(value)) throw new Error(`Deployment check ${path} returned an unexpected response.`);
          if (!matches) await response.body?.cancel();
          log(`Deployment check passed: ${path}`);
          return;
        }
        lastFailure = `HTTP ${response.status}`;
      }
      log(`Waiting for deployment readiness: ${path} (${lastFailure})`);
      await wait(Math.max(0, Math.min(intervalMs, deadline - now())));
    }
    throw new Error(`Deployment readiness timed out after ${timeoutMs / 1000}s: ${path} (${lastFailure}).`);
  }
  await check("/api/health", value => value?.status === "healthy");
  await check("/api/contracts/versions", value => value?.registryVersion === registryVersion);
  await check("/api/health/data", value => value?.status === "ready");
  await check("/drive");
}

export async function smokeSlides(baseUrl, {
  fetcher = fetch, log = console.log, authPropagationMs = 0,
  intervalMs = 5000, wait = sleep, now = Date.now,
} = {}) {
  const root = new URL("/slides/", baseUrl);
  const deadline = now() + authPropagationMs;
  async function request(url, options = {}) {
    while (true) {
      const response = await fetcher(url, { redirect: "manual", signal: AbortSignal.timeout(10_000), ...options });
      if ([200, 206].includes(response.status)) return response;
      await response.body?.cancel();
      if ([401, 403, 302].includes(response.status) && now() < deadline) {
        log(`Waiting for Easy Auth slide exclusions to propagate: ${url.pathname} (HTTP ${response.status}).`);
        await wait(Math.max(0, Math.min(intervalMs, deadline - now())));
        continue;
      }
      throw new Error(`Anonymous presentation check ${url.pathname} failed with HTTP ${response.status}.`);
    }
  }
  const deck = await request(root);
  if (deck.status !== 200 || !deck.headers.get("Content-Type")?.startsWith("text/html")) {
    throw new Error("Anonymous presentation did not return an HTML deck.");
  }
  const html = await deck.text();
  const assets = [...new Set([...html.matchAll(/\b(?:src|href|poster)="(assets\/[^"]+)"/g)].map(match => match[1]))];
  const videos = assets.filter(path => /\.(mp4|webm)$/.test(path));
  if (!html.includes('class="deck"') || !assets.length || !videos.length) {
    throw new Error("Anonymous presentation is missing its deck or video assets.");
  }
  for (const path of assets) {
    const url = new URL(path, root);
    if (url.origin !== root.origin || !url.pathname.startsWith("/slides/assets/")) {
      throw new Error("Presentation asset is outside the public slides directory.");
    }
    const asset = await request(url, { method: "HEAD" });
    if (asset.status !== 200 || Number(asset.headers.get("Content-Length")) <= 0
      || asset.headers.get("Content-Type")?.startsWith("text/html")) {
      throw new Error(`Presentation asset ${url.pathname} is missing or returned the SPA fallback.`);
    }
  }
  for (const path of videos) {
    const video = await request(new URL(path, root), { headers: { Range: "bytes=0-1023" } });
    if (video.status !== 206 || !video.headers.get("Content-Type")?.startsWith("video/")
      || !/^bytes 0-1023\/\d+$/.test(video.headers.get("Content-Range") ?? "")
      || (await video.arrayBuffer()).byteLength !== 1024) {
      throw new Error("Anonymous presentation video does not support byte-range playback.");
    }
  }
  log(`Anonymous presentation check passed: ${assets.length} assets, ${videos.length} video(s).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  smokeDeployment(process.argv[2], process.argv[3], { accessToken: process.env.ATLAS_SMOKE_ACCESS_TOKEN }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
