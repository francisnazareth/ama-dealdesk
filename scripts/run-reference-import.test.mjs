// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { runReferenceImport } from "./run-reference-import.mjs";

const image = "atlas.azurecr.io/reference-data:commit-sha";
const execution = status => JSON.stringify([{ name: "reference-run", properties: { status } }]);

describe("deployment reference initialization", () => {
  it("uses the release image and waits for its own execution, not a previous success", async () => {
    const run = vi.fn()
      .mockResolvedValueOnce("reference-run\n")
      .mockResolvedValueOnce(JSON.stringify([{ name: "previous-run", properties: { status: "Succeeded" } }]))
      .mockResolvedValueOnce(execution("Running"))
      .mockResolvedValueOnce(execution("Succeeded"));
    const wait = vi.fn();
    await runReferenceImport("rg-atlas", "reference-job", image, { run, wait, log: vi.fn() });
    expect(run.mock.calls[0][0]).toEqual(expect.arrayContaining([
      "start", "--resource-group", "rg-atlas", "--name", "reference-job",
      "--container-name", "reference-import", "--image", image,
    ]));
    expect(wait).toHaveBeenCalledTimes(2);
  });

  it.each(["Failed", "Stopped", "Degraded"])("blocks application deployment when the import is %s", async status => {
    const run = vi.fn().mockResolvedValueOnce("reference-run").mockResolvedValueOnce(execution(status));
    await expect(runReferenceImport("rg-atlas", "reference-job", image, { run, log: vi.fn() }))
      .rejects.toThrow(`reference-run ${status}`);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("times out without relaunching the import or proceeding with deployment", async () => {
    let time = 0;
    const run = vi.fn().mockResolvedValueOnce("reference-run").mockResolvedValue(execution("Running"));
    await expect(runReferenceImport("rg-atlas", "reference-job", image, {
      run, now: () => time, wait: async delay => { time += delay; },
      timeoutMs: 20, intervalMs: 10, log: vi.fn(),
    })).rejects.toThrow("application deployment is blocked");
    expect(run.mock.calls.filter(([args]) => args.includes("start"))).toHaveLength(1);
  });

  it("surfaces start and polling failures instead of reporting success", async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error("job is not provisioned"));
    await expect(runReferenceImport("rg-atlas", "reference-job", image, { run }))
      .rejects.toThrow("job is not provisioned");
    run.mockResolvedValueOnce("reference-run").mockRejectedValueOnce(new Error("permission denied"));
    await expect(runReferenceImport("rg-atlas", "reference-job", image, { run, log: vi.fn() }))
      .rejects.toThrow("permission denied");
  });
});
