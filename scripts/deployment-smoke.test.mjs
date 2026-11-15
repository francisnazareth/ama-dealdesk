// @vitest-environment node
import { expect, it, vi } from "vitest";
import { smokeDeployment } from "./deployment-smoke.mjs";

const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
const responses = path => path === "/api/health" ? { status: "healthy" }
  : path === "/api/health/data" ? { status: "ready" } : { registryVersion: "1.8.0" };
const response = path => path === "/presentation/"
  ? new Response('<section id="azureArchitecture"><a class="stream-video-link"></a></section>')
  : json(responses(path));
it("waits through the observed App Service cold-start window before checking contracts and data", async () => {
  let elapsed = 0;
  const fetcher = vi.fn(async url => elapsed < 145_000
    ? json({}, 503) : response(url.pathname));
  await smokeDeployment("https://atlas.invalid", "1.8.0", {
    fetcher, now: () => elapsed, wait: async milliseconds => { elapsed += milliseconds; }, log: () => {},
  });
  expect(elapsed).toBe(145_000);
  expect(fetcher.mock.calls.slice(-5).map(([url]) => url.pathname)).toEqual([
    "/api/health", "/api/contracts/versions", "/api/health/data", "/drive", "/presentation/",
  ]);
});
it("fails at a bounded deadline rather than hiding an unhealthy deployment", async () => {
  let elapsed = 0;
  await expect(smokeDeployment("https://atlas.invalid", "1.8.0", {
    timeoutMs: 10_000, fetcher: async () => json({}, 503), now: () => elapsed,
    wait: async milliseconds => { elapsed += milliseconds; }, log: () => {},
  })).rejects.toThrow("timed out after 10s");
  expect(elapsed).toBe(10_000);
});
it("retries a startup connection failure", async () => {
  let elapsed = 0;
  const fetcher = vi.fn(async url => response(url.pathname));
  fetcher.mockRejectedValueOnce(new TypeError("fetch failed"));
  await smokeDeployment("https://atlas.invalid", "1.8.0", {
    fetcher, now: () => elapsed, wait: async milliseconds => { elapsed += milliseconds; }, log: () => {},
  });
  expect(elapsed).toBe(5000);
  expect(fetcher).toHaveBeenCalledTimes(6);
});
it("rejects an HTTP 200 app-shell fallback instead of declaring the deck published", async () => {
  await expect(smokeDeployment("https://atlas.invalid", "1.8.0", {
    fetcher: async url => url.pathname === "/presentation/"
      ? new Response('<div id="root"></div>') : response(url.pathname),
    log: () => {},
  })).rejects.toThrow("Deployment check /presentation/ returned an unexpected response");
});
it("does not retry permanent HTTP failures or accept a wrong contract version", async () => {
  const fetcher = vi.fn(async () => json({}, 403));
  await expect(smokeDeployment("https://atlas.invalid", "1.8.0", { fetcher, log: () => {} })).rejects.toThrow("HTTP 403");
  expect(fetcher).toHaveBeenCalledOnce();
  await expect(smokeDeployment("https://atlas.invalid", "1.8.0", {
    fetcher: async url => json(url.pathname === "/api/health" ? { status: "healthy" } : { registryVersion: "old" }),
    log: () => {},
  })).rejects.toThrow("unexpected response");
});
