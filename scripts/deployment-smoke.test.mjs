// @vitest-environment node
import { expect, it, vi } from "vitest";
import { smokeDeployment } from "./deployment-smoke.mjs";

const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
const responses = path => path === "/api/health" ? { status: "healthy" }
  : path === "/api/health/data" ? { status: "ready" } : { registryVersion: "1.8.0" };
it("waits through the observed App Service cold-start window before checking contracts and data", async () => {
  let elapsed = 0;
  const fetcher = vi.fn(async url => elapsed < 145_000
    ? json({}, 503) : json(responses(url.pathname)));
  await smokeDeployment("https://atlas.invalid", "1.8.0", {
    fetcher, now: () => elapsed, wait: async milliseconds => { elapsed += milliseconds; }, log: () => {},
  });
  expect(elapsed).toBe(145_000);
  expect(fetcher.mock.calls.slice(-4).map(([url]) => url.pathname)).toEqual([
    "/api/health", "/api/contracts/versions", "/api/health/data", "/drive",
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
  const fetcher = vi.fn(async url => json(responses(url.pathname)));
  fetcher.mockRejectedValueOnce(new TypeError("fetch failed"));
  await smokeDeployment("https://atlas.invalid", "1.8.0", {
    fetcher, now: () => elapsed, wait: async milliseconds => { elapsed += milliseconds; }, log: () => {},
  });
  expect(elapsed).toBe(5000);
  expect(fetcher).toHaveBeenCalledTimes(5);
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

it("authenticates every same-origin check and refuses to follow login redirects", async () => {
  const fetcher = vi.fn(async url => json(responses(url.pathname)));
  await smokeDeployment("https://atlas.invalid", "1.8.0", { accessToken: "test-token", fetcher, log: () => {} });
  expect(fetcher).toHaveBeenCalledTimes(4);
  for (const [url, options] of fetcher.mock.calls) {
    expect(url.origin).toBe("https://atlas.invalid");
    expect(options).toMatchObject({ redirect: "manual", headers: { Authorization: "Bearer test-token" } });
  }
  await expect(smokeDeployment("http://atlas.invalid", "1.8.0", { accessToken: "test-token", fetcher }))
    .rejects.toThrow("require HTTPS");
  await expect(smokeDeployment("https://atlas.invalid", "1.8.0", {
    accessToken: "test-token", fetcher: async () => new Response(null, { status: 302 }), log: () => {},
  })).rejects.toThrow("HTTP 302");
});
