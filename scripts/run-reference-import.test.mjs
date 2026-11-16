// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { runReferenceImport } from "./run-reference-import.mjs";

const image = "atlas.azurecr.io/reference-data:commit-sha";
const execution = status => JSON.stringify([{ name: "reference-run", properties: { status } }]);
const template = {
  containers: [{
    name: "reference-import", image: "previous-image",
    env: [{ name: "COSMOS_ENDPOINT", value: "https://cosmos.example" }, { name: "AZURE_CLIENT_ID", value: "job-client" }],
    resources: { cpu: 0.5, memory: "1Gi" },
  }],
};

describe("deployment reference initialization", () => {
  it("uses the release image and waits for its own execution, not a previous success", async () => {
    const run = vi.fn()
      .mockResolvedValueOnce(JSON.stringify(template))
      .mockImplementationOnce(async args => {
        const file = args[args.indexOf("--yaml") + 1];
        expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
          ...template, containers: [{ ...template.containers[0], image }],
        });
        return "reference-run\n";
      })
      .mockResolvedValueOnce(JSON.stringify([{ name: "previous-run", properties: { status: "Succeeded" } }]))
      .mockResolvedValueOnce(execution("Running"))
      .mockResolvedValueOnce(execution("Succeeded"));
    const wait = vi.fn();
    await runReferenceImport("rg-atlas", "reference-job", image, { run, wait, log: vi.fn() });
    expect(run.mock.calls[1][0]).toEqual(expect.arrayContaining([
      "start", "--resource-group", "rg-atlas", "--name", "reference-job",
      "--yaml",
    ]));
    const args = run.mock.calls[1][0];
    expect(existsSync(args[args.indexOf("--yaml") + 1])).toBe(false);
    expect(wait).toHaveBeenCalledTimes(2);
  });

  it.each(["Failed", "Stopped", "Degraded"])("blocks application deployment when the import is %s", async status => {
    const run = vi.fn().mockResolvedValueOnce(JSON.stringify(template))
      .mockResolvedValueOnce("reference-run").mockResolvedValueOnce(execution(status));
    await expect(runReferenceImport("rg-atlas", "reference-job", image, { run, log: vi.fn() }))
      .rejects.toThrow(`reference-run ${status}`);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("times out without relaunching the import or proceeding with deployment", async () => {
    let time = 0;
    const run = vi.fn().mockResolvedValueOnce(JSON.stringify(template))
      .mockResolvedValueOnce("reference-run").mockResolvedValue(execution("Running"));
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
    run.mockResolvedValueOnce(JSON.stringify(template))
      .mockResolvedValueOnce("reference-run").mockRejectedValueOnce(new Error("permission denied"));
    await expect(runReferenceImport("rg-atlas", "reference-job", image, { run, log: vi.fn() }))
      .rejects.toThrow("permission denied");
  });
});
